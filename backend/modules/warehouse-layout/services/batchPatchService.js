/**
 * Batch Patch Service for Atomic Layout Mutations
 * Enforces compare-and-swap optimistic locking, all-or-nothing rollback, and collision validation.
 */

const LayoutValidationService = require('./layoutValidationService');
const LocationGeneratorService = require('./locationGeneratorService');
const { autoLinkNearestAisle } = require('./aisleAutoLink');
const {
  normalizeCode,
  isValidCode,
  ALLOWED_ROTATIONS,
} = require('../../../../shared/layout-core/src/index');

async function hasActiveRackInventory(conn, rackId) {
  try {
    const [balRows] = await conn.query(
      `SELECT ib.id
       FROM inventory_balances ib
       JOIN storage_locations sl ON sl.id = ib.location_id
       WHERE sl.rack_id = ? AND ib.quantity > 0
       LIMIT 1`,
      [rackId]
    );
    if (balRows.length > 0) return true;
  } catch (_) {
    // Abaikan jika tabel inventory_balances belum tersedia
  }
  try {
    const [prodRows] = await conn.query(
      `SELECT p.id
       FROM storage_locations sl
       JOIN products p ON p.location_id = sl.id
       WHERE sl.rack_id = ?
       LIMIT 1`,
      [rackId]
    );
    if (prodRows.length > 0) return true;
  } catch (_) {
    // Abaikan jika kolom/tabel products belum tersedia
  }
  return false;
}

async function deleteRackWithRegistry(conn, warehouseId, rackId, { includeLocations = false } = {}) {
  if (includeLocations) {
    try {
      await conn.query(
        `DELETE ib FROM inventory_balances ib
         JOIN storage_locations sl ON sl.id = ib.location_id
         WHERE sl.rack_id = ? AND COALESCE(ib.quantity, 0) <= 0`,
        [rackId]
      );
    } catch (_) {
      // Abaikan jika tabel inventory_balances belum tersedia
    }
    await conn.query(
      `DELETE cr FROM code_registry cr
       JOIN storage_locations sl ON sl.warehouse_id = cr.warehouse_id
         AND UPPER(TRIM(sl.location_code)) = cr.normalized_code
       WHERE cr.warehouse_id = ? AND cr.code_type = 'LOCATION' AND sl.rack_id = ?`,
      [warehouseId, rackId]
    );
    await conn.query('DELETE FROM storage_locations WHERE rack_id = ?', [rackId]);
  }
  await conn.query('DELETE FROM rack_aisle_access WHERE rack_id = ?', [rackId]);
  await conn.query('DELETE FROM rack_bay_level_configs WHERE rack_id = ?', [rackId]);
  await conn.query('DELETE FROM rack_levels WHERE rack_id = ?', [rackId]);
  await conn.query('DELETE FROM rack_bays WHERE rack_id = ?', [rackId]);
  await conn.query('DELETE FROM racks WHERE id = ? AND warehouse_id = ?', [rackId, warehouseId]);
  await conn.query(
    `DELETE FROM code_registry WHERE warehouse_id = ? AND code_type = 'RACK' AND entity_id = ?`,
    [warehouseId, rackId]
  );
}

async function releaseRetiredRackCodeIfUnused(conn, warehouseId, normalizedCode) {
  const [reg] = await conn.query(
    `SELECT cr.id, cr.entity_id, r.retired_at
     FROM code_registry cr
     LEFT JOIN racks r ON cr.entity_id = r.id
     WHERE cr.warehouse_id = ? AND cr.code_type = 'RACK' AND cr.normalized_code = ?`,
    [warehouseId, normalizedCode]
  );
  if (reg.length > 0) {
    const regRow = reg[0];
    if (regRow.retired_at) {
      if (regRow.entity_id && (await hasActiveRackInventory(conn, regRow.entity_id))) {
        const err = new Error(
          `Kode rak '${normalizedCode}' tidak dapat dipakai ulang karena rak lama yang pensiun masih memiliki stok atau produk aktif.`
        );
        err.code = 'DUPLICATE_CODE';
        err.status = 409;
        throw err;
      }
      if (regRow.entity_id) {
        await deleteRackWithRegistry(conn, warehouseId, regRow.entity_id, { includeLocations: true });
      }
      await conn.query('DELETE FROM code_registry WHERE id = ?', [regRow.id]);
    } else {
      const err = new Error(`Kode rak '${normalizedCode}' sudah pernah diterbitkan.`);
      err.code = 'DUPLICATE_CODE';
      err.status = 409;
      throw err;
    }
  }

  const [retiredDup] = await conn.query(
    'SELECT id FROM racks WHERE warehouse_id = ? AND rack_code = ? AND retired_at IS NOT NULL',
    [warehouseId, normalizedCode]
  );
  for (const rr of retiredDup) {
    if (await hasActiveRackInventory(conn, rr.id)) {
      const err = new Error(
        `Kode rak '${normalizedCode}' tidak dapat dipakai ulang karena rak lama yang pensiun masih memiliki stok atau produk aktif.`
      );
      err.code = 'DUPLICATE_CODE';
      err.status = 409;
      throw err;
    }
    await deleteRackWithRegistry(conn, warehouseId, rr.id, { includeLocations: true });
  }
}

class BatchPatchService {
  /**
   * Applies a batch of operations atomically with Compare-And-Swap (CAS) locking.
   *
   * @param {Object} conn - MySQL Connection (must be inside a transaction)
   * @param {number} warehouseId
   * @param {number} expectedLayoutVersion
   * @param {Array<Object>} operations
   * @param {string} requestId
   * @returns {Promise<{ newLayoutVersion: number, updatedEntities: Array<Object> }>}
   */
  static async executeBatchPatch(conn, warehouseId, expectedLayoutVersion, operations, requestId) {
    if (!Number.isInteger(expectedLayoutVersion) || expectedLayoutVersion < 1) {
      const err = new Error('expectedLayoutVersion harus berupa integer positif.');
      err.code = 'VALIDATION_ERROR';
      err.status = 400;
      throw err;
    }

    if (!Array.isArray(operations) || operations.length === 0) {
      const err = new Error('Daftar operations tidak boleh kosong.');
      err.code = 'VALIDATION_ERROR';
      err.status = 400;
      throw err;
    }

    // 1. Kunci baris warehouse untuk mencegah race condition (CAS)
    const [whRows] = await conn.query(
      'SELECT id, code, width_mm, length_mm, height_mm, layout_version FROM warehouses WHERE id = ? FOR UPDATE',
      [warehouseId]
    );

    if (whRows.length === 0) {
      const err = new Error('Warehouse tidak ditemukan.');
      err.code = 'RESOURCE_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const warehouse = whRows[0];

    // 2. Cek konflik versi layout (AC-15)
    if (warehouse.layout_version !== expectedLayoutVersion) {
      const err = new Error(
        `Konflik versi layout (AC-15). Versi server saat ini adalah v${warehouse.layout_version}, versi yang dikirim v${expectedLayoutVersion}. Muat ulang layout sebelum menyimpan.`
      );
      err.code = 'VERSION_CONFLICT';
      err.status = 409;
      err.details = {
        currentLayoutVersion: warehouse.layout_version,
        expectedLayoutVersion,
      };
      throw err;
    }

    const updatedEntities = [];

    // 3. Eksekusi setiap operasi sekuensial dalam transaksi yang sama
    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];
      const { op: action, entity, id, version, data } = op;

      if (!action || !entity) {
        const err = new Error(`Operasi ke-${i}: atribut 'op' dan 'entity' wajib diisi.`);
        err.code = 'VALIDATION_ERROR';
        err.status = 400;
        throw err;
      }

      if (entity === 'rack') {
        if (action === 'move' || action === 'rotate' || action === 'update') {
          // Kunci baris rak
          const [rackRows] = await conn.query(
            'SELECT * FROM racks WHERE id = ? AND warehouse_id = ? AND retired_at IS NULL FOR UPDATE',
            [id, warehouseId]
          );

          if (rackRows.length === 0) {
            const err = new Error(`Rak ID ${id} tidak ditemukan atau telah dinonaktifkan.`);
            err.code = 'RESOURCE_NOT_FOUND';
            err.status = 404;
            throw err;
          }

          const currentRack = rackRows[0];

          // Optimistic locking per entitas
          if (version !== undefined && currentRack.version !== version) {
            const err = new Error(
              `Konflik versi entitas rak '${currentRack.rack_code}' (server: v${currentRack.version}, klien: v${version}).`
            );
            err.code = 'VERSION_CONFLICT';
            err.status = 409;
            err.details = {
              entity: 'rack',
              id,
              currentVersion: currentRack.version,
              expectedVersion: version,
            };
            throw err;
          }

          const newX = Math.round(data?.x_mm !== undefined ? Number(data.x_mm) : op.x_mm !== undefined ? Number(op.x_mm) : currentRack.x_mm);
          const newY = Math.round(data?.y_mm !== undefined ? Number(data.y_mm) : op.y_mm !== undefined ? Number(op.y_mm) : currentRack.y_mm);
          const newLength = Math.round(data?.length_mm !== undefined ? Number(data.length_mm) : currentRack.length_mm);
          const newDepth = Math.round(data?.depth_mm !== undefined ? Number(data.depth_mm) : currentRack.depth_mm);
          const newRotation = data?.rotation !== undefined ? Number(data.rotation) : op.rotation !== undefined ? Number(op.rotation) : currentRack.rotation;

          if (!ALLOWED_ROTATIONS.includes(newRotation)) {
            const err = new Error(`Rotasi ${newRotation} tidak valid. Harus salah satu dari 0, 90, 180, 270.`);
            err.code = 'VALIDATION_ERROR';
            err.status = 400;
            throw err;
          }

          const candidate = {
            x_mm: newX,
            y_mm: newY,
            length_mm: newLength,
            depth_mm: newDepth,
            rotation: newRotation,
          };

          // Validasi batas gudang
          const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
          if (!boundCheck.valid) {
            const err = new Error(boundCheck.conflict.message);
            err.code = boundCheck.conflict.code;
            err.conflictType = boundCheck.conflict.conflictType;
            err.status = 422;
            throw err;
          }

          // Validasi collision fisik (exclude self)
          const colCheck = await LayoutValidationService.validatePhysicalCollisions(
            conn,
            warehouseId,
            'rack',
            candidate,
            Number(id)
          );
          if (!colCheck.valid) {
            const err = new Error(colCheck.conflict.message);
            err.code = colCheck.conflict.code;
            err.conflictType = colCheck.conflict.conflictType;
            err.details = colCheck.conflict;
            err.status = 409;
            throw err;
          }

          const newColorHex = data?.color_hex !== undefined ? data.color_hex : currentRack.color_hex || '#5c732b';
          const newRackCode = data?.rack_code !== undefined ? normalizeCode(data.rack_code) : currentRack.rack_code;
          const newHeight = data?.height_mm !== undefined ? Number(data.height_mm) : currentRack.height_mm;
          const newSlotDepth = data?.slot_depth_mm !== undefined
            ? (Number(data.slot_depth_mm) > 0 ? Math.floor(Number(data.slot_depth_mm)) : null)
            : (currentRack.slot_depth_mm ?? null);
          const newMergeSlots = data?.merge_slots !== undefined
            ? (data.merge_slots ? 1 : 0)
            : (currentRack.merge_slots ? 1 : 0);

          let targetRackId = Number(id);
          let nextVersion = currentRack.version + 1;

          if (newRackCode !== currentRack.rack_code) {
            if (!isValidCode(newRackCode)) {
              const err = new Error(`Format kode rak '${newRackCode}' tidak valid.`);
              err.code = 'VALIDATION_ERROR';
              err.status = 400;
              throw err;
            }
            const [usedLocs] = await conn.query(
              'SELECT id FROM storage_locations WHERE rack_id = ? LIMIT 1',
              [id]
            );
            if (usedLocs.length > 0) {
              const err = new Error(
                `Kode rak '${currentRack.rack_code}' tidak dapat diubah karena sudah memiliki lokasi penyimpanan terdaftar (AC-10).`
              );
              err.code = 'IMMUTABLE_CODE';
              err.status = 422;
              throw err;
            }

            await releaseRetiredRackCodeIfUnused(conn, warehouseId, newRackCode);

            const [oldBays] = await conn.query(
              'SELECT bay_number, width_mm FROM rack_bays WHERE rack_id = ? AND retired_at IS NULL ORDER BY bay_number ASC',
              [id]
            );
            const [oldLvls] = await conn.query(
              'SELECT level_number, height_from_floor_mm FROM rack_levels WHERE rack_id = ? AND retired_at IS NULL ORDER BY level_number ASC',
              [id]
            );

            await deleteRackWithRegistry(conn, warehouseId, id);

            const [reIns] = await conn.query(
              `INSERT INTO racks (warehouse_id, zone_id, rack_code, x_mm, y_mm, length_mm, depth_mm, height_mm, rotation, color_hex, slot_depth_mm, merge_slots, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                warehouseId,
                data?.zone_id !== undefined ? data.zone_id : (currentRack.zone_id || null),
                newRackCode,
                newX,
                newY,
                newLength,
                newDepth,
                newHeight,
                newRotation,
                newColorHex,
                newSlotDepth,
                newMergeSlots,
                nextVersion,
              ]
            );
            targetRackId = reIns.insertId;
            await conn.query(
              `INSERT INTO code_registry (warehouse_id, code_type, normalized_code, entity_id)
               VALUES (?, 'RACK', ?, ?)`,
              [warehouseId, newRackCode, targetRackId]
            );

            if (data?.bay_count === undefined) {
              for (const b of oldBays) {
                await conn.query('INSERT INTO rack_bays (rack_id, bay_number, width_mm) VALUES (?, ?, ?)', [
                  targetRackId,
                  b.bay_number,
                  b.width_mm,
                ]);
              }
            }
            if (data?.level_count === undefined) {
              for (const l of oldLvls) {
                await conn.query('INSERT INTO rack_levels (rack_id, level_number, height_from_floor_mm) VALUES (?, ?, ?)', [
                  targetRackId,
                  l.level_number,
                  l.height_from_floor_mm,
                ]);
              }
            }
          } else {
            // Update tanpa mengubah rack_code agar menghormati Trigger immutability AC-10
            await conn.query(
              `UPDATE racks
               SET x_mm = ?, y_mm = ?, length_mm = ?, depth_mm = ?, height_mm = ?, rotation = ?, color_hex = ?, slot_depth_mm = ?, merge_slots = ?, version = version + 1
               WHERE id = ? AND version = ?`,
              [newX, newY, newLength, newDepth, newHeight, newRotation, newColorHex, newSlotDepth, newMergeSlots, targetRackId, currentRack.version]
            );
          }

          // Sinkronkan jumlah bay/level di rack_bays & rack_levels bila diperbarui
          if (data?.bay_count !== undefined && Number(data.bay_count) > 0) {
            const targetBays = Math.floor(Number(data.bay_count));
            const bayW = Math.max(100, Math.round((data?.slot_width_mm || (newLength / targetBays))));
            const [existingBays] = await conn.query(
              'SELECT id, bay_number, retired_at FROM rack_bays WHERE rack_id = ? ORDER BY bay_number ASC',
              [targetRackId]
            );
            for (let b = 1; b <= targetBays; b++) {
              const found = existingBays.find((row) => Number(row.bay_number) === b);
              if (found) {
                await conn.query('UPDATE rack_bays SET width_mm = ?, retired_at = NULL WHERE id = ?', [bayW, found.id]);
              } else {
                await conn.query('INSERT INTO rack_bays (rack_id, bay_number, width_mm) VALUES (?, ?, ?)', [targetRackId, b, bayW]);
              }
            }
            for (const row of existingBays) {
              if (Number(row.bay_number) > targetBays && !row.retired_at) {
                const [usedLocs] = await conn.query(
                  'SELECT id FROM storage_locations WHERE rack_id = ? AND bay_id = ? AND retired_at IS NULL LIMIT 1',
                  [targetRackId, row.id]
                );
                if (usedLocs.length === 0) {
                  await conn.query('UPDATE rack_bays SET retired_at = NOW() WHERE id = ?', [row.id]);
                }
              }
            }
          }

          if (data?.level_count !== undefined && Number(data.level_count) > 0) {
            const targetLvls = Math.floor(Number(data.level_count));
            const lvlStep = Math.max(100, Math.round(newHeight / targetLvls));
            const [existingLvls] = await conn.query(
              'SELECT id, level_number, retired_at FROM rack_levels WHERE rack_id = ? ORDER BY level_number ASC',
              [targetRackId]
            );
            for (let l = 1; l <= targetLvls; l++) {
              const found = existingLvls.find((row) => Number(row.level_number) === l);
              const heightMm = l === 1 ? 40 : (l - 1) * lvlStep;
              if (found) {
                await conn.query('UPDATE rack_levels SET height_from_floor_mm = ?, retired_at = NULL WHERE id = ?', [heightMm, found.id]);
              } else {
                await conn.query('INSERT INTO rack_levels (rack_id, level_number, height_from_floor_mm) VALUES (?, ?, ?)', [targetRackId, l, heightMm]);
              }
            }
            for (const row of existingLvls) {
              if (Number(row.level_number) > targetLvls && !row.retired_at) {
                const [usedLocs] = await conn.query(
                  'SELECT id FROM storage_locations WHERE rack_id = ? AND level_id = ? AND retired_at IS NULL LIMIT 1',
                  [targetRackId, row.id]
                );
                if (usedLocs.length === 0) {
                  await conn.query('UPDATE rack_levels SET retired_at = NOW() WHERE id = ?', [row.id]);
                }
              }
            }
          }

          await autoLinkNearestAisle(conn, warehouseId, {
            id: targetRackId,
            x_mm: newX,
            y_mm: newY,
            length_mm: newLength,
            depth_mm: newDepth,
            rotation: newRotation,
          });

          if (Number(data?.bay_count ?? op?.bay_count) > 0 || Number(data?.level_count ?? op?.level_count) > 0) {
            await LocationGeneratorService.generate(conn, targetRackId, {}, { id: 1 });
          }

          updatedEntities.push({
            type: 'rack',
            id: targetRackId,
            rack_code: newRackCode,
            color_hex: newColorHex,
            x_mm: newX,
            y_mm: newY,
            rotation: newRotation,
            version: nextVersion,
            action,
          });
        } else if (action === 'create') {
          const rackData = data || op;
          const normalizedCode = normalizeCode(rackData.rack_code);
          if (!isValidCode(normalizedCode)) {
            const err = new Error(`Format kode rak '${rackData.rack_code}' tidak valid.`);
            err.code = 'VALIDATION_ERROR';
            err.status = 400;
            throw err;
          }

          await releaseRetiredRackCodeIfUnused(conn, warehouseId, normalizedCode);

          const candidate = {
            x_mm: Math.round(Number(rackData.x_mm || 0)),
            y_mm: Math.round(Number(rackData.y_mm || 0)),
            length_mm: Math.round(Number(rackData.length_mm)),
            depth_mm: Math.round(Number(rackData.depth_mm)),
            height_mm: Math.round(Number(rackData.height_mm)),
            rotation: Number(rackData.rotation || 0),
          };

          const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
          if (!boundCheck.valid) {
            const err = new Error(boundCheck.conflict.message);
            err.code = boundCheck.conflict.code;
            err.status = 422;
            throw err;
          }

          const colCheck = await LayoutValidationService.validatePhysicalCollisions(
            conn,
            warehouseId,
            'rack',
            candidate
          );
          if (!colCheck.valid) {
            const err = new Error(colCheck.conflict.message);
            err.code = colCheck.conflict.code;
            err.status = 409;
            throw err;
          }

          const [ins] = await conn.query(
            `INSERT INTO racks (warehouse_id, zone_id, rack_code, x_mm, y_mm, length_mm, depth_mm, height_mm, rotation, color_hex, slot_depth_mm, merge_slots, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
              warehouseId,
              rackData.zone_id || null,
              normalizedCode,
              candidate.x_mm,
              candidate.y_mm,
              candidate.length_mm,
              candidate.depth_mm,
              candidate.height_mm,
              candidate.rotation,
              rackData.color_hex || '#5c732b',
              Number(rackData.slot_depth_mm) > 0 ? Math.floor(Number(rackData.slot_depth_mm)) : null,
              rackData.merge_slots ? 1 : 0,
            ]
          );

          await conn.query(
            `INSERT INTO code_registry (warehouse_id, code_type, normalized_code, entity_id)
             VALUES (?, 'RACK', ?, ?)`,
            [warehouseId, normalizedCode, ins.insertId]
          );

          if (Number(rackData.bay_count) > 0) {
            const targetBays = Math.floor(Number(rackData.bay_count));
            const bayW = Math.max(100, Math.round(rackData.slot_width_mm || (candidate.length_mm / targetBays)));
            for (let b = 1; b <= targetBays; b++) {
              await conn.query('INSERT INTO rack_bays (rack_id, bay_number, width_mm) VALUES (?, ?, ?)', [ins.insertId, b, bayW]);
            }
          }
          if (Number(rackData.level_count) > 0) {
            const targetLvls = Math.floor(Number(rackData.level_count));
            const lvlStep = Math.max(100, Math.round(candidate.height_mm / targetLvls));
            for (let l = 1; l <= targetLvls; l++) {
              const heightMm = l === 1 ? 40 : (l - 1) * lvlStep;
              await conn.query('INSERT INTO rack_levels (rack_id, level_number, height_from_floor_mm) VALUES (?, ?, ?)', [ins.insertId, l, heightMm]);
            }
          }

          await autoLinkNearestAisle(conn, warehouseId, {
            id: ins.insertId,
            ...candidate,
          });

          await LocationGeneratorService.generate(
            conn,
            ins.insertId,
            { slotMaxWeightKg: rackData.slot_max_weight_kg ?? null },
            { id: 1 }
          );

          updatedEntities.push({
            type: 'rack',
            id: ins.insertId,
            rack_code: normalizedCode,
            color_hex: rackData.color_hex || '#5c732b',
            version: 1,
            action: 'create',
          });
        } else if (action === 'retire' || action === 'delete') {
          const [locs] = await conn.query(
            'SELECT id FROM storage_locations WHERE rack_id = ? LIMIT 1',
            [id]
          );
          if (locs.length === 0) {
            await deleteRackWithRegistry(conn, warehouseId, id);
          } else {
            await conn.query(
              'UPDATE racks SET retired_at = NOW(), version = version + 1 WHERE id = ? AND warehouse_id = ?',
              [id, warehouseId]
            );
          }
          updatedEntities.push({
            type: 'rack',
            id,
            action: 'retire',
          });
        }
      } else if (entity === 'aisle') {
        if (action === 'create') {
          const aisleData = data || op;
          let normalizedCode = (aisleData.aisle_code || `A-${Date.now()}`).trim().toUpperCase();

          // Hindari konflik UNIQUE uq_aisles_code jika kode sudah pernah dipakai di gudang ini
          const [existing] = await conn.query(
            'SELECT id FROM aisles WHERE warehouse_id = ? AND aisle_code = ?',
            [warehouseId, normalizedCode]
          );
          if (existing.length > 0) {
            const prefix = normalizedCode.includes('-') ? normalizedCode.split('-')[0] : 'A';
            const [similar] = await conn.query(
              'SELECT aisle_code FROM aisles WHERE warehouse_id = ? AND aisle_code LIKE ?',
              [warehouseId, `${prefix}-%`]
            );
            const usedNumbers = similar.map((s) => {
              const m = s.aisle_code.match(/-(\d+)$/);
              return m ? parseInt(m[1], 10) : 0;
            });
            const nextIdx = (usedNumbers.length > 0 ? Math.max(...usedNumbers) : 0) + 1;
            normalizedCode = `${prefix}-${String(nextIdx).padStart(2, '0')}`;
          }

          const candidate = {
            x_mm: Number(aisleData.x_mm || 0),
            y_mm: Number(aisleData.y_mm || 0),
            length_mm: Number(aisleData.width_mm || 1500),
            depth_mm: Number(aisleData.length_mm || 5000),
            rotation: 0,
          };
          const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
          if (!boundCheck.valid) {
            const err = new Error(boundCheck.conflict.message);
            err.code = boundCheck.conflict.code;
            err.status = 422;
            throw err;
          }

          const [ins] = await conn.query(
            `INSERT INTO aisles (warehouse_id, aisle_code, name, x_mm, y_mm, width_mm, length_mm, direction)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              warehouseId,
              normalizedCode,
              (aisleData.name || normalizedCode).trim(),
              candidate.x_mm,
              candidate.y_mm,
              candidate.length_mm,
              candidate.depth_mm,
              aisleData.direction || 'two_way',
            ]
          );
          updatedEntities.push({
            type: 'aisle',
            id: ins.insertId,
            aisle_code: normalizedCode,
            action: 'create',
          });
        } else if (action === 'move' || action === 'update') {
          const newX = data?.x_mm !== undefined ? Number(data.x_mm) : op.x_mm !== undefined ? Number(op.x_mm) : undefined;
          const newY = data?.y_mm !== undefined ? Number(data.y_mm) : op.y_mm !== undefined ? Number(op.y_mm) : undefined;
          const newWidth = data?.width_mm !== undefined ? Number(data.width_mm) : undefined;
          const newLength = data?.length_mm !== undefined ? Number(data.length_mm) : undefined;
          const newName = data?.name !== undefined ? String(data.name).trim() : undefined;
          const newAisleCode = data?.aisle_code !== undefined ? String(data.aisle_code).trim().toUpperCase() : undefined;
          const newDirection = data?.direction !== undefined ? String(data.direction).trim() : undefined;

          const [aisleRows] = await conn.query(
            'SELECT * FROM aisles WHERE id = ? AND warehouse_id = ? AND retired_at IS NULL',
            [id, warehouseId]
          );
          if (aisleRows.length > 0) {
            const currentAisle = aisleRows[0];
            const candidate = {
              x_mm: newX !== undefined ? newX : currentAisle.x_mm,
              y_mm: newY !== undefined ? newY : currentAisle.y_mm,
              length_mm: newWidth !== undefined ? newWidth : currentAisle.width_mm,
              depth_mm: newLength !== undefined ? newLength : currentAisle.length_mm,
              rotation: 0,
            };
            const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
            if (!boundCheck.valid) {
              const err = new Error(boundCheck.conflict.message);
              err.code = boundCheck.conflict.code;
              err.status = 422;
              throw err;
            }
          }

          await conn.query(
            `UPDATE aisles
             SET x_mm = COALESCE(?, x_mm),
                 y_mm = COALESCE(?, y_mm),
                 width_mm = COALESCE(?, width_mm),
                 length_mm = COALESCE(?, length_mm),
                 name = COALESCE(?, name),
                 aisle_code = COALESCE(?, aisle_code),
                 direction = COALESCE(?, direction)
             WHERE id = ? AND warehouse_id = ? AND retired_at IS NULL`,
            [newX ?? null, newY ?? null, newWidth ?? null, newLength ?? null, newName ?? null, newAisleCode ?? null, newDirection ?? null, id, warehouseId]
          );
          updatedEntities.push({
            type: 'aisle',
            id,
            action,
          });
        } else if (action === 'retire' || action === 'delete') {
          await conn.query(
            'UPDATE aisles SET retired_at = NOW() WHERE id = ? AND warehouse_id = ?',
            [id, warehouseId]
          );
          updatedEntities.push({
            type: 'aisle',
            id,
            action: 'retire',
          });
        }
      } else if (entity === 'layout_object') {
        if (action === 'create') {
          const objData = data || op;
          const candidate = {
            x_mm: Number(objData.x_mm || 0),
            y_mm: Number(objData.y_mm || 0),
            length_mm: Number(objData.width_mm || 3000),
            depth_mm: Number(objData.length_mm || 500),
            rotation: Number(objData.rotation || 0),
          };
          const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
          if (!boundCheck.valid) {
            const err = new Error(boundCheck.conflict.message);
            err.code = boundCheck.conflict.code;
            err.status = 422;
            throw err;
          }

          const objCode = objData.code ? String(objData.code).trim().toUpperCase() : null;
          const [ins] = await conn.query(
            `INSERT INTO layout_objects (warehouse_id, object_type, code, name, x_mm, y_mm, width_mm, length_mm, height_mm, rotation, clearance_mm)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              warehouseId,
              objData.object_type || 'door_entry',
              objCode,
              (objData.name || 'Aset Gudang').trim(),
              candidate.x_mm,
              candidate.y_mm,
              candidate.length_mm,
              candidate.depth_mm,
              objData.height_mm ? Number(objData.height_mm) : 2500,
              candidate.rotation,
              Number(objData.clearance_mm || 500),
            ]
          );
          updatedEntities.push({
            type: 'layout_object',
            id: ins.insertId,
            name: objData.name,
            object_type: objData.object_type,
            action: 'create',
          });
        } else if (action === 'move' || action === 'update') {
          const newX = data?.x_mm !== undefined ? Number(data.x_mm) : op.x_mm !== undefined ? Number(op.x_mm) : undefined;
          const newY = data?.y_mm !== undefined ? Number(data.y_mm) : op.y_mm !== undefined ? Number(op.y_mm) : undefined;
          const newWidth = data?.width_mm !== undefined ? Number(data.width_mm) : undefined;
          const newLength = data?.length_mm !== undefined ? Number(data.length_mm) : undefined;
          const newHeight = data?.height_mm !== undefined ? Number(data.height_mm) : undefined;
          const newRotation = data?.rotation !== undefined ? Number(data.rotation) : undefined;
          const newName = data?.name !== undefined ? String(data.name).trim() : undefined;
          const newCode = data?.code !== undefined ? (String(data.code).trim().toUpperCase() || null) : undefined;
          const newObjectType = data?.object_type !== undefined ? String(data.object_type).trim() : undefined;

          const [objRows] = await conn.query(
            'SELECT * FROM layout_objects WHERE id = ? AND warehouse_id = ?',
            [id, warehouseId]
          );
          if (objRows.length > 0) {
            const currentObj = objRows[0];
            const candidate = {
              x_mm: newX !== undefined ? newX : currentObj.x_mm,
              y_mm: newY !== undefined ? newY : currentObj.y_mm,
              length_mm: newWidth !== undefined ? newWidth : currentObj.width_mm,
              depth_mm: newLength !== undefined ? newLength : currentObj.length_mm,
              rotation: newRotation !== undefined ? newRotation : currentObj.rotation,
            };
            const boundCheck = LayoutValidationService.validateWarehouseBoundary(candidate, warehouse);
            if (!boundCheck.valid) {
              const err = new Error(boundCheck.conflict.message);
              err.code = boundCheck.conflict.code;
              err.status = 422;
              throw err;
            }
          }

          await conn.query(
            `UPDATE layout_objects
             SET x_mm = COALESCE(?, x_mm),
                 y_mm = COALESCE(?, y_mm),
                 width_mm = COALESCE(?, width_mm),
                 length_mm = COALESCE(?, length_mm),
                 height_mm = COALESCE(?, height_mm),
                 rotation = COALESCE(?, rotation),
                 name = COALESCE(?, name),
                 code = COALESCE(?, code),
                 object_type = COALESCE(?, object_type)
             WHERE id = ? AND warehouse_id = ?`,
            [newX ?? null, newY ?? null, newWidth ?? null, newLength ?? null, newHeight ?? null, newRotation ?? null, newName ?? null, newCode ?? null, newObjectType ?? null, id, warehouseId]
          );
          updatedEntities.push({
            type: 'layout_object',
            id,
            action,
          });
        } else if (action === 'retire' || action === 'delete') {
          await conn.query(
            'DELETE FROM layout_objects WHERE id = ? AND warehouse_id = ?',
            [id, warehouseId]
          );
          updatedEntities.push({
            type: 'layout_object',
            id,
            action: 'delete',
          });
        }
      } else if (entity === 'zone') {
        if (action === 'create') {
          const zData = data || op;
          const zoneCode = normalizeCode(zData.zone_code || `Z-${Date.now()}`);
          const [ins] = await conn.query(
            `INSERT INTO zones (warehouse_id, zone_code, name, color_hex, x_mm, y_mm, width_mm, length_mm)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              warehouseId,
              zoneCode,
              (zData.name || zoneCode).trim(),
              zData.color_hex || '#5c732b',
              Number(zData.x_mm || 0),
              Number(zData.y_mm || 0),
              Number(zData.width_mm || 5000),
              Number(zData.length_mm || 5000),
            ]
          );
          updatedEntities.push({ type: 'zone', id: ins.insertId, zone_code: zoneCode, action: 'create' });
        } else if (action === 'move' || action === 'update') {
          const zData = data || op;
          await conn.query(
            `UPDATE zones
             SET name = COALESCE(?, name),
                 color_hex = COALESCE(?, color_hex),
                 x_mm = COALESCE(?, x_mm),
                 y_mm = COALESCE(?, y_mm),
                 width_mm = COALESCE(?, width_mm),
                 length_mm = COALESCE(?, length_mm)
             WHERE id = ? AND warehouse_id = ?`,
            [
              zData.name !== undefined ? String(zData.name).trim() : null,
              zData.color_hex ?? null,
              zData.x_mm !== undefined ? Number(zData.x_mm) : null,
              zData.y_mm !== undefined ? Number(zData.y_mm) : null,
              zData.width_mm !== undefined ? Number(zData.width_mm) : null,
              zData.length_mm !== undefined ? Number(zData.length_mm) : null,
              id,
              warehouseId,
            ]
          );
          updatedEntities.push({ type: 'zone', id, action });
        } else if (action === 'retire' || action === 'delete') {
          await conn.query('UPDATE racks SET zone_id = NULL WHERE zone_id = ? AND warehouse_id = ?', [id, warehouseId]);
          await conn.query('DELETE FROM zones WHERE id = ? AND warehouse_id = ?', [id, warehouseId]);
          updatedEntities.push({ type: 'zone', id, action: 'delete' });
        }
      }
    }

    // 4. Naikkan versi layout gudang secara atomik
    const newLayoutVersion = warehouse.layout_version + 1;
    await conn.query('UPDATE warehouses SET layout_version = ?, layout_configured = 1 WHERE id = ?', [
      newLayoutVersion,
      warehouseId,
    ]);

    return {
      newLayoutVersion,
      updatedEntities,
    };
  }
}

module.exports = BatchPatchService;

/**
 * Layout Snapshot & Batch Patch Controller
 * ETag caching (304 Not Modified), optimistic locking, and atomic batch mutations.
 */

const db = require('../../../config/db');
const logAudit = require('../../../utils/audit');
const BatchPatchService = require('../services/batchPatchService');
const { createLayoutSnapshot } = require('../../../../shared/layout-core/src/index');

let rackMetadataColumnsEnsured = false;
async function ensureRackSlotMetadataColumns() {
  if (rackMetadataColumnsEnsured) return;
  try {
    const [cols] = await db.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'racks' AND COLUMN_NAME IN ('slot_depth_mm', 'merge_slots')`
    );
    const existing = new Set((cols || []).map((c) => c.COLUMN_NAME));
    if (!existing.has('slot_depth_mm')) {
      await db.query('ALTER TABLE racks ADD COLUMN slot_depth_mm INT(11) NULL DEFAULT NULL AFTER color_hex');
    }
    if (!existing.has('merge_slots')) {
      await db.query('ALTER TABLE racks ADD COLUMN merge_slots TINYINT(1) NOT NULL DEFAULT 0 AFTER slot_depth_mm');
    }
    const [whCols] = await db.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'warehouses' AND COLUMN_NAME = 'layout_configured'`
    );
    if (!whCols || whCols.length === 0) {
      await db.query('ALTER TABLE warehouses ADD COLUMN layout_configured TINYINT(1) NOT NULL DEFAULT 0 AFTER layout_version');
    }
    rackMetadataColumnsEnsured = true;
  } catch (err) {
    console.warn('[LAYOUT SCHEMA] Gagal memastikan kolom slot_depth_mm/merge_slots:', err.message);
  }
}

const layoutSnapshotController = {
  getSnapshot: async (req, res) => {
    try {
      await ensureRackSlotMetadataColumns();
      const { id } = req.params;

      // 1. Ambil data gudang sesuai tenant_id
      const tenantId = req.user?.tenant_id || 1;
      let [whRows] = await db.query('SELECT * FROM warehouses WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      if (whRows.length === 0) {
        const [anyWh] = await db.query('SELECT * FROM warehouses WHERE tenant_id = ? ORDER BY id ASC LIMIT 1', [tenantId]);
        if (anyWh.length > 0) {
          whRows = anyWh;
        } else if (req.user?.id) {
          const [uRows] = await db.query('SELECT warehouse FROM users WHERE id = ? LIMIT 1', [req.user.id]);
          const userWh = uRows[0]?.warehouse ? String(uRows[0].warehouse).trim() : 'Main Warehouse';
          const [ins] = await db.query(
            `INSERT INTO warehouses (tenant_id, code, name, width_mm, length_mm, height_mm, layout_version)
             VALUES (?, 'WH-01', ?, 40000, 30000, 8000, 1)`,
            [tenantId, userWh]
          );
          [whRows] = await db.query('SELECT * FROM warehouses WHERE id = ?', [ins.insertId]);
        }
      }
      if (whRows.length === 0) {
        return res.status(404).json({
          error: 'RESOURCE_NOT_FOUND',
          code: 'RESOURCE_NOT_FOUND',
          message: 'Warehouse tidak ditemukan.',
          requestId: req.requestId,
        });
      }
      const warehouse = whRows[0];

      // 2. Evaluasi ETag berbasis layout_version
      const etag = `W/"wh-${warehouse.id}-v${warehouse.layout_version}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');

      const clientEtag = req.headers['if-none-match'];
      if (clientEtag && clientEtag === etag) {
        // HTTP 304 Not Modified - klien menggunakan cache lokal tanpa transfer payload
        return res.status(304).end();
      }

      const whId = warehouse.id;

      // 3. Ambil data zona
      const [zones] = await db.query(
        'SELECT * FROM zones WHERE warehouse_id = ? ORDER BY id ASC',
        [whId]
      );

      // 4. Ambil data lorong aktif
      const [aisles] = await db.query(
        'SELECT * FROM aisles WHERE warehouse_id = ? AND retired_at IS NULL ORDER BY id ASC',
        [whId]
      );

      // 5. Ambil data rak aktif beserta relasi lorongnya (TANPA storage_locations)
      const [racks] = await db.query(
        'SELECT * FROM racks WHERE warehouse_id = ? AND retired_at IS NULL ORDER BY id ASC',
        [whId]
      );

      // Ambil seluruh relasi aisle_access untuk rak di gudang ini
      const [accessRows] = await db.query(
        `SELECT raa.rack_id, raa.aisle_id, raa.access_side, raa.is_primary, a.aisle_code
         FROM rack_aisle_access raa
         JOIN racks r ON raa.rack_id = r.id
         JOIN aisles a ON raa.aisle_id = a.id
         WHERE r.warehouse_id = ? AND r.retired_at IS NULL`,
        [whId]
      );

      const accessMap = new Map();
      for (const row of accessRows) {
        if (!accessMap.has(row.rack_id)) {
          accessMap.set(row.rack_id, []);
        }
        accessMap.get(row.rack_id).push({
          aisle_id: row.aisle_id,
          aisle_code: row.aisle_code,
          access_side: row.access_side,
          is_primary: Boolean(row.is_primary),
        });
      }

      // Ambil metadata struktur bay & level per rak agar ukuran kolom/tingkat persisten saat reload
      const bayMap = new Map();
      const levelMap = new Map();
      if (racks.length > 0) {
        const rackIds = racks.map((r) => r.id);
        const [bayStats] = await db.query(
          `SELECT rack_id, COUNT(*) AS bay_count, MAX(width_mm) AS slot_width_mm
           FROM rack_bays
           WHERE rack_id IN (?) AND retired_at IS NULL
           GROUP BY rack_id`,
          [rackIds]
        );
        for (const row of bayStats) {
          bayMap.set(row.rack_id, row);
        }

        const [levelStats] = await db.query(
          `SELECT rack_id, COUNT(*) AS level_count
           FROM rack_levels
           WHERE rack_id IN (?) AND retired_at IS NULL
           GROUP BY rack_id`,
          [rackIds]
        );
        for (const row of levelStats) {
          levelMap.set(row.rack_id, row);
        }
      }

      const racksWithAccess = racks.map((r) => {
        const bayInfo = bayMap.get(r.id);
        const levelInfo = levelMap.get(r.id);
        return {
          ...r,
          bay_count: bayInfo ? Number(bayInfo.bay_count) : undefined,
          level_count: levelInfo ? Number(levelInfo.level_count) : undefined,
          slot_width_mm: bayInfo?.slot_width_mm ? Number(bayInfo.slot_width_mm) : undefined,
          slot_depth_mm: r.slot_depth_mm ? Number(r.slot_depth_mm) : undefined,
          merge_slots: Boolean(r.merge_slots),
          slot_rotated: Number(r.rotation) === 90 || Number(r.rotation) === 270,
          aisle_access: accessMap.get(r.id) || [],
        };
      });

      // 6. Ambil rintangan layout
      const [layoutObjects] = await db.query(
        'SELECT * FROM layout_objects WHERE warehouse_id = ? ORDER BY id ASC',
        [id]
      );

      // Format snapshot terstandarisasi (D4: tidak memuat lokasi)
      const snapshot = createLayoutSnapshot({
        warehouse,
        zones,
        aisles,
        racks: racksWithAccess,
        layoutObjects,
      });
      if (snapshot?.warehouse) {
        snapshot.warehouse.isUnconfigured = !warehouse.layout_configured;
      }

      // 7. Ambil daftar slot yang terisi barang (untuk pewarnaan slot lebih gelap di 2D/3D)
      const occupiedSlots = [];
      try {
        const [occRows] = await db.query(
          `SELECT DISTINCT sl.rack_id, rb.bay_number, rl.level_number, sl.position_number, sl.location_code
           FROM inventory_balances ib
           JOIN storage_locations sl ON sl.id = ib.location_id
           JOIN rack_bays rb ON rb.id = sl.bay_id
           JOIN rack_levels rl ON rl.id = sl.level_id
           WHERE sl.warehouse_id = ? AND sl.retired_at IS NULL AND ib.quantity > 0`,
          [id]
        );
        if (Array.isArray(occRows)) occupiedSlots.push(...occRows);
      } catch (_) {
        // Abaikan jika tabel inventory_balances belum tersedia
      }

      try {
        const storageLocMap = new Map();
        try {
          const [slRows] = await db.query(
            `SELECT sl.rack_id, rb.bay_number, rl.level_number, sl.position_number, UPPER(TRIM(sl.location_code)) AS location_code
             FROM storage_locations sl
             JOIN rack_bays rb ON rb.id = sl.bay_id
             JOIN rack_levels rl ON rl.id = sl.level_id
             WHERE sl.warehouse_id = ? AND sl.retired_at IS NULL`,
            [id]
          );
          if (Array.isArray(slRows)) {
            for (const sl of slRows) {
              if (sl.location_code) storageLocMap.set(sl.location_code, sl);
            }
          }
        } catch (_) {}

        const [prodOccRows] = await db.query(
          `SELECT DISTINCT
             UPPER(TRIM(p.zone_location)) AS zone_location,
             UPPER(TRIM(l.location_code)) AS master_location_code
           FROM products p
           LEFT JOIN locations l ON l.id = p.location_id
           WHERE p.stock_quantity > 0
             AND (
               (p.zone_location IS NOT NULL AND TRIM(p.zone_location) <> '')
               OR (l.location_code IS NOT NULL AND TRIM(l.location_code) <> '')
             )`
        );
        if (Array.isArray(prodOccRows)) {
          const seenCodes = new Set(
            occupiedSlots
              .map((s) => String(s.location_code || '').trim().toUpperCase())
              .filter(Boolean)
          );
          for (const row of prodOccRows) {
            const rawCodes = [row.zone_location, row.master_location_code]
              .filter(Boolean)
              .join(',');
            const tokens = rawCodes
              .split(',')
              .map((t) => t.trim().toUpperCase())
              .filter((t) => t && t !== 'UNASSIGNED');
            for (const token of tokens) {
              if (!seenCodes.has(token)) {
                seenCodes.add(token);
                const matchedSl = storageLocMap.get(token);
                if (matchedSl) {
                  occupiedSlots.push({
                    rack_id: matchedSl.rack_id,
                    bay_number: matchedSl.bay_number,
                    level_number: matchedSl.level_number,
                    position_number: matchedSl.position_number,
                    location_code: matchedSl.location_code,
                  });
                } else {
                  occupiedSlots.push({ location_code: token });
                }
              }
            }
          }
        }
      } catch (_) {
        // Abaikan jika kolom/tabel relasi produk belum tersedia
      }

      snapshot.occupied_slots = occupiedSlots;

      res.status(200).json({
        data: snapshot,
        layoutVersion: warehouse.layout_version,
        requestId: req.requestId,
      });
    } catch (err) {
      res.status(500).json({ error: 'INTERNAL_ERROR', code: 'INTERNAL_ERROR', message: err.message, requestId: req.requestId });
    }
  },

  patchLayout: async (req, res) => {
    await ensureRackSlotMetadataColumns();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      const { id } = req.params;
      const expectedLayoutVersion = req.body.expectedLayoutVersion ?? req.body.base_version;
      const { operations } = req.body;

      const result = await BatchPatchService.executeBatchPatch(
        conn,
        Number(id),
        Number(expectedLayoutVersion),
        operations,
        req.requestId
      );

      // Catat satu audit log untuk seluruh batch
      await logAudit({
        user_id: req.user?.id || 1,
        action: 'LAYOUT_BATCH_PATCHED',
        table_affected: 'warehouses',
        record_id: Number(id),
      });

      await conn.commit();

      // Respons hanya berisi entitas yang berubah beserta layoutVersion baru (bukan snapshot penuh)
      res.status(200).json({
        message: 'Batch patch berhasil diterapkan',
        layoutVersion: result.newLayoutVersion,
        updatedEntities: result.updatedEntities,
        requestId: req.requestId,
      });
    } catch (err) {
      await conn.rollback();
      const statusCode = err.status || 500;
      res.status(statusCode).json({
        code: err.code || 'INTERNAL_ERROR',
        error: err.code || 'INTERNAL_ERROR',
        conflictType: err.conflictType || undefined,
        message: err.message,
        details: err.details || undefined,
        requestId: req.requestId,
      });
    } finally {
      conn.release();
    }
  },
};

module.exports = layoutSnapshotController;

const db = require('../config/db');
const { ensureWorkTimeColumns, parseTimestamp } = require('../utils/ensureWorkTimeColumns');
const { releaseExpiredShiftAssignments } = require('../utils/shiftAssignmentRelease');

const ALL_STAFF = 'Semua Staf Lapangan';

const isOpenToAllStaff = (name) => {
  const v = String(name || '').trim().toLowerCase();
  return !v || v.startsWith('semua') || v === 'staf dok' || v === 'staf lapangan';
};

const findStaffId = async (conn, name) => {
  if (isOpenToAllStaff(name)) return null;
  const [rows] = await conn.query(
    'SELECT id FROM users WHERE role = "staf" AND (name = ? OR email = ?) LIMIT 1',
    [String(name).trim(), String(name).trim()]
  );
  return rows.length > 0 ? rows[0].id : null;
};

const pickingTaskTitle = (outboundNumber) => `[TUGAS DOK] Picking & Scan Barcode Outbound ${outboundNumber}`;

let _outboundSplitChecked = false;
async function ensureOutboundSplitColumns() {
  if (_outboundSplitChecked) return;
  try {
    const [splitCols] = await db.query("SHOW COLUMNS FROM outbound_shipments LIKE 'split_tasks'");
    if (splitCols.length === 0) {
      await db.query('ALTER TABLE outbound_shipments ADD COLUMN split_tasks TINYINT(1) NOT NULL DEFAULT 0');
    }
    const [itemStaffCols] = await db.query("SHOW COLUMNS FROM outbound_shipment_items LIKE 'assigned_staff'");
    if (itemStaffCols.length === 0) {
      await db.query('ALTER TABLE outbound_shipment_items ADD COLUMN assigned_staff VARCHAR(120) NULL');
    }
    _outboundSplitChecked = true;
  } catch (err) {
    console.warn('ensureOutboundSplitColumns warning:', err.message);
  }
}

const outboundModel = {
  isOpenToAllStaff,

  getItemsByOutboundId: async (outboundId) => {
    await ensureOutboundSplitColumns();
    const sql = `
      SELECT osi.*,
             osi.assigned_staff AS assigned_staff,
             COALESCE(osi.ordered_qty, osi.quantity) AS requested_qty,
             COALESCE(osi.ordered_qty, osi.quantity) AS ordered_qty,
             COALESCE(osi.ordered_qty, osi.quantity) AS expected_quantity,
             COALESCE(osi.ordered_qty, osi.quantity) AS quantity,
             COALESCE(osi.fulfilled_qty, osi.shipped_qty) AS picked_qty,
             COALESCE(osi.fulfilled_qty, osi.shipped_qty) AS fulfilled_qty,
             COALESCE(osi.fulfilled_qty, osi.shipped_qty) AS accepted_qty,
             COALESCE(osi.fulfilled_qty, osi.shipped_qty) AS shipped_qty,
             osi.damaged_qty AS damaged_qty,
             p.name AS product_name,
             p.name AS name,
             p.sku AS product_sku,
             p.sku AS sku,
             p.unit AS unit,
             p.stock_quantity AS current_stock,
             p.price AS price,
             p.image_url AS image_url,
             l.location_code AS rack
      FROM outbound_shipment_items osi
      JOIN products p ON osi.product_id = p.id
      LEFT JOIN locations l ON p.location_id = l.id
      WHERE osi.outbound_shipment_id = ?
    `;
    const [rows] = await db.query(sql, [outboundId]);
    if (rows && rows.length > 0) {
      return rows.map((r) => {
        let parsedBarcodes = [];
        if (r.barcodes) {
          try {
            parsedBarcodes = JSON.parse(r.barcodes);
          } catch (_) {
            parsedBarcodes = String(r.barcodes).split(',').map((s) => s.trim()).filter(Boolean);
          }
        }
        return {
          ...r,
          barcodes: Array.isArray(parsedBarcodes) ? parsedBarcodes : [],
        };
      });
    }
    return rows;
  },

  getAll: async (tenantId = 1) => {
    await ensureWorkTimeColumns();
    await ensureOutboundSplitColumns();
    await releaseExpiredShiftAssignments();
    const sql = `
      SELECT o.*, u.name AS creator_name
      FROM outbound_shipments o
      LEFT JOIN users u ON o.created_by = u.id
      WHERE o.tenant_id = ?
      ORDER BY o.scheduled_date ASC, o.scheduled_time ASC, o.id DESC
    `;
    const [rows] = await db.query(sql, [tenantId]);

    for (const out of rows) {
      const items = await outboundModel.getItemsByOutboundId(out.id);
      out.items = items || [];
      out.items_count = items.length;
      out.units = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      out.dock = out.dock || '1';
    }

    return rows;
  },

  getById: async (id) => {
    await ensureWorkTimeColumns();
    const isNum = !isNaN(Number(id));
    const sql = isNum
      ? 'SELECT * FROM outbound_shipments WHERE id = ? OR outbound_number = ?'
      : 'SELECT * FROM outbound_shipments WHERE outbound_number = ?';
    const params = isNum ? [Number(id), String(id)] : [String(id)];
    const [rows] = await db.query(sql, params);

    if (rows.length > 0) {
      const items = await outboundModel.getItemsByOutboundId(rows[0].id);
      rows[0].items = items || [];
      rows[0].items_count = items.length;
      rows[0].units = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      rows[0].dock = rows[0].dock || '1';
    }

    return rows;
  },

  create: async (data) => {
    await ensureOutboundSplitColumns();
    const {
      outbound_number,
      outbound_type = 'Customer order',
      destination,
      reference,
      scheduled_date,
      scheduled_time,
      assigned_staff,
      split_tasks = 0,
      dock = '1',
      status = 'Scheduled',
      units = 0,
      items_count = 1,
      priority = 'Normal',
      notes,
      carrier,
      tracking_number,
      created_by,
      items = [],
    } = data;

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const wantedByProduct = new Map();
      for (const it of items) {
        const qty = Number(it.quantity) || Number(it.ordered_qty) || 0;
        if (!it.product_id || qty <= 0) continue;
        wantedByProduct.set(it.product_id, (wantedByProduct.get(it.product_id) || 0) + qty);
      }
      for (const [productId, qty] of wantedByProduct) {
        const [stockRows] = await connection.query(
          'SELECT name, stock_quantity FROM products WHERE id = ?',
          [productId]
        );
        const stock = Number(stockRows[0]?.stock_quantity) || 0;
        if (stockRows.length === 0 || qty > stock) {
          throw new Error(`Stok tidak mencukupi untuk ${stockRows[0]?.name || `produk #${productId}`} (diminta ${qty}, tersedia ${stock})`);
        }
      }
      if (!['Normal', 'High', 'Urgent'].includes(priority)) {
        throw new Error('Prioritas harus Normal, High, atau Urgent');
      }
      const staffName = isOpenToAllStaff(assigned_staff) ? ALL_STAFF : String(assigned_staff).trim();

      const insertSql = `
        INSERT INTO outbound_shipments
        (outbound_number, outbound_type, destination, reference, scheduled_date, scheduled_time, assigned_staff, split_tasks, dock, status, units, items_count, priority, notes, carrier, tracking_number, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      const [result] = await connection.query(insertSql, [
        outbound_number,
        outbound_type,
        destination || 'Main Customer',
        reference || null,
        scheduled_date || new Date().toISOString().slice(0, 10),
        scheduled_time || '09:00:00',
        staffName,
        split_tasks ? 1 : 0,
        dock || '1',
        status,
        units || 0,
        items_count || 1,
        priority,
        notes || null,
        carrier || null,
        tracking_number || null,
        created_by || null,
      ]);

      const shipmentId = result.insertId;

      if (Array.isArray(items) && items.length > 0) {
        const itemValues = items.map((it) => {
          const qty = Number(it.quantity) || Number(it.ordered_qty) || 0;
          const itemStaff = isOpenToAllStaff(it.assigned_staff) ? staffName : String(it.assigned_staff).trim();
          return [
            shipmentId,
            it.product_id,
            qty,
            qty,
            0,
            0,
            0,
            null,
            null,
            itemStaff,
          ];
        });
        const itemSql = `
          INSERT INTO outbound_shipment_items
          (outbound_shipment_id, product_id, quantity, ordered_qty, shipped_qty, fulfilled_qty, damaged_qty, notes, barcodes, assigned_staff)
          VALUES ?
        `;
        await connection.query(itemSql, [itemValues]);
      }

      const staffId = await findStaffId(connection, staffName);
      await connection.query(
        `INSERT INTO tasks (title, description, current_assignee_id, created_by, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', NOW())`,
        [
          pickingTaskTitle(outbound_number),
          `Ambil barang Outbound ${outbound_number} dari rak, pindai barcode unit, lalu serahkan ke Dok ${dock || '1'}.`,
          staffId,
          created_by || null,
        ]
      );

      await connection.commit();
      return { shipmentId };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  inspect: async (id, data = {}) => {
    await ensureWorkTimeColumns();
    const { inspector, notes, evidence_url, items = [], status, started_at, completed_at } = data;
    const startedAtDate = parseTimestamp(started_at);
    const completedAtDate = parseTimestamp(completed_at) || new Date();
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const isNum = !isNaN(Number(id));
      const whereClause = isNum ? 'WHERE id = ? OR outbound_number = ?' : 'WHERE outbound_number = ?';
      const findParams = isNum ? [Number(id), String(id)] : [String(id)];

      const [shipments] = await connection.query(
        `SELECT * FROM outbound_shipments ${whereClause}`,
        findParams
      );

      if (shipments.length === 0) {
        throw new Error('Outbound shipment tidak ditemukan');
      }

      const shipment = shipments[0];
      const targetStatus = status || 'Inspected';
      const setClauses = ['status = ?'];
      const updateParams = [targetStatus];

      if (notes !== undefined && notes !== null) {
        setClauses.push('notes = ?');
        updateParams.push(notes);
      }
      if (evidence_url !== undefined && evidence_url !== null) {
        setClauses.push('evidence_url = ?');
        updateParams.push(evidence_url);
      }
      if (inspector) {
        setClauses.push('inspector = ?');
        updateParams.push(inspector);
      }
      if (startedAtDate) {
        setClauses.push('started_at = COALESCE(started_at, ?)');
        updateParams.push(startedAtDate);
      } else {
        setClauses.push('started_at = COALESCE(started_at, arrived_at, NOW())');
      }
      setClauses.push('inspection_completed_at = ?');
      updateParams.push(completedAtDate);

      // Kumpulkan seluruh barcode hasil scan staf jika ada
      const allBarcodes = Array.isArray(items)
        ? items.flatMap((it) => (Array.isArray(it.barcodes) ? it.barcodes : []))
        : [];
      if (allBarcodes.length > 0) {
        setClauses.push('scanned_barcodes = ?');
        updateParams.push(JSON.stringify(allBarcodes));
      }

      let totalFulfilled = 0;
      if (Array.isArray(items) && items.length > 0) {
        for (const it of items) {
          const fulfilled = Number(it.fulfilled_qty ?? it.accepted_qty ?? it.quantity ?? 0);
          const damaged = Number(it.damaged_qty ?? 0);
          const barcodeJson = it.barcodes ? JSON.stringify(it.barcodes) : null;
          const itemNotes = it.notes !== undefined ? it.notes : null;
          totalFulfilled += fulfilled;

          if (it.id) {
            await connection.query(
              `UPDATE outbound_shipment_items 
               SET fulfilled_qty = ?, shipped_qty = ?, damaged_qty = ?, notes = COALESCE(?, notes), barcodes = COALESCE(?, barcodes)
               WHERE id = ? AND outbound_shipment_id = ?`,
              [fulfilled, fulfilled, damaged, itemNotes, barcodeJson, it.id, shipment.id]
            );
          } else if (it.product_id) {
            await connection.query(
              `UPDATE outbound_shipment_items 
               SET fulfilled_qty = ?, shipped_qty = ?, damaged_qty = ?, notes = COALESCE(?, notes), barcodes = COALESCE(?, barcodes)
               WHERE outbound_shipment_id = ? AND product_id = ?`,
              [fulfilled, fulfilled, damaged, itemNotes, barcodeJson, shipment.id, it.product_id]
            );
          }
        }
      }

      if (totalFulfilled > 0) {
        setClauses.push('fulfilled_units = ?');
        updateParams.push(totalFulfilled);
      }

      if (isNum) {
        updateParams.push(Number(id), String(id));
      } else {
        updateParams.push(String(id));
      }

      await connection.query(
        `UPDATE outbound_shipments SET ${setClauses.join(', ')} ${whereClause}`,
        updateParams
      );

      try {
        await connection.query(
          `UPDATE tasks SET status = 'done', started_at = COALESCE(started_at, ?), completed_at = ? WHERE title LIKE ? AND status IN ('pending', 'in_progress')`,
          [startedAtDate || completedAtDate, completedAtDate, `%${shipment.outbound_number}%`]
        );
      } catch (_) {}

      await connection.commit();
      return { success: true, shipmentId: shipment.id, status: targetStatus, totalFulfilled };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  dispatchShipment: async (id, { carrier, tracking_number, items = [], notes = '', user_id = null } = {}) => {
    const stockTransactionModel = require('./stockTransactionModel');
    await stockTransactionModel.ensureColumns().catch(() => {});

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const isNum = !isNaN(Number(id));
      const whereClause = isNum ? 'WHERE id = ? OR outbound_number = ?' : 'WHERE outbound_number = ?';
      const findParams = isNum ? [Number(id), String(id)] : [String(id)];

      const [shipments] = await connection.query(`SELECT * FROM outbound_shipments ${whereClause} FOR UPDATE`, findParams);
      if (shipments.length === 0) {
        throw new Error('Outbound shipment tidak ditemukan');
      }

      const shipment = shipments[0];
      if (shipment.status === 'Shipped') {
        await connection.commit();
        return { success: true, alreadyShipped: true, shipmentId: shipment.id, shippedUnits: Number(shipment.fulfilled_units || shipment.units) || 0 };
      }

      const shipmentId = shipment.id;
      const actorId = user_id || shipment.created_by || null;

      // Ambil items yang sudah terdaftar di outbound
      const [existingItems] = await connection.query(
        `SELECT osi.*, p.sku FROM outbound_shipment_items osi 
         JOIN products p ON osi.product_id = p.id 
         WHERE osi.outbound_shipment_id = ?`,
        [shipmentId]
      );

      const parseSlotAllocations = (rawNotes, fallbackQty) => {
        const text = String(rawNotes || '').trim();
        if (!text) return [];
        const match = text.match(/(?:Picking|Putaway):\s*([^\n•|]+)/i);
        if (!match) return [];
        return match[1]
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => {
            const [r, q] = part.split('=').map((s) => s.trim());
            return { rack: String(r || '').toUpperCase(), qty: Number(q) || fallbackQty };
          })
          .filter((x) => x.rack);
      };

      const shipmentPickAllocs = parseSlotAllocations(notes || shipment.notes, 0);

      let totalShippedUnits = 0;

      for (const existItem of existingItems) {
        // Cari kuantitas yang disetujui / di-ACC dari input items atau dari database
        const matchInput = Array.isArray(items)
          ? items.find((i) => i.id === existItem.id || i.product_id === existItem.product_id)
          : null;

        const qty = matchInput
          ? Number(matchInput.fulfilled_qty ?? matchInput.accepted_qty ?? matchInput.quantity ?? existItem.fulfilled_qty ?? existItem.quantity)
          : Number(existItem.fulfilled_qty || existItem.quantity || 0);

        const productId = existItem.product_id;

        if (productId && qty > 0) {
          totalShippedUnits += qty;

          // 1. Potong stok produk di master products (lock FOR UPDATE)
          const [prodLock] = await connection.query(
            'SELECT stock_quantity, zone_location FROM products WHERE id = ? FOR UPDATE',
            [productId]
          );
          const currentStock = Number(prodLock[0]?.stock_quantity) || 0;
          if (qty > currentStock) {
            throw new Error(`Stok master tidak mencukupi untuk produk #${productId} (dikirim ${qty}, tersedia ${currentStock})`);
          }
          const nextStock = currentStock - qty;

          const itemPickAllocs = parseSlotAllocations(existItem.notes, qty);
          const effectiveAllocs = itemPickAllocs.length > 0 ? itemPickAllocs : shipmentPickAllocs;
          const emptiedSlots = new Set();

          for (const alloc of effectiveAllocs) {
            if (!alloc.rack || alloc.qty <= 0) continue;
            try {
              const [slRows] = await connection.query(
                `SELECT sl.id, UPPER(TRIM(sl.location_code)) AS location_code
                 FROM storage_locations sl
                 LEFT JOIN racks r ON sl.rack_id = r.id
                 WHERE sl.retired_at IS NULL
                   AND (UPPER(TRIM(sl.location_code)) = ? OR UPPER(TRIM(r.rack_code)) = ?)
                 LIMIT 1`,
                [alloc.rack, alloc.rack]
              );
              if (slRows.length > 0) {
                const slId = slRows[0].id;
                const [ibRows] = await connection.query(
                  'SELECT id, quantity FROM inventory_balances WHERE product_id = ? AND location_id = ? LIMIT 1',
                  [productId, slId]
                );
                if (ibRows.length > 0) {
                  const nextSlotQty = Math.max(0, (Number(ibRows[0].quantity) || 0) - alloc.qty);
                  await connection.query(
                    'UPDATE inventory_balances SET quantity = ? WHERE id = ?',
                    [nextSlotQty, ibRows[0].id]
                  );
                  if (nextSlotQty <= 0) {
                    emptiedSlots.add(alloc.rack);
                    if (slRows[0].location_code) emptiedSlots.add(slRows[0].location_code);
                  }
                }
              }
            } catch (slotErr) {
              console.error(`Gagal memotong stok slot ${alloc.rack} (produk ${productId}):`, slotErr.message);
            }
          }

          let nextZoneLocation = prodLock[0]?.zone_location || null;
          if (nextStock <= 0) {
            nextZoneLocation = null;
          } else if (emptiedSlots.size > 0 && nextZoneLocation) {
            const remainingTokens = String(nextZoneLocation)
              .split(',')
              .map((t) => t.trim())
              .filter((t) => t && !emptiedSlots.has(t.toUpperCase()));
            nextZoneLocation = remainingTokens.length > 0 ? remainingTokens.join(', ') : null;
          }

          await connection.query(
            'UPDATE products SET stock_quantity = ?, zone_location = ? WHERE id = ?',
            [nextStock, nextZoneLocation, productId]
          );

          // 2. Catat ke stock_transactions (tipe 'out') beserta reference & stock_after
          await connection.query(
            'INSERT INTO stock_transactions (product_id, type, quantity, stock_after, notes, reference, user_id) VALUES (?, "out", ?, ?, ?, ?, ?)',
            [
              productId,
              qty,
              nextStock,
              notes || `Pengeluaran barang selesai untuk Outbound ${shipment.outbound_number || shipmentId}`,
              shipment.outbound_number || `OUT-${shipmentId}`,
              actorId,
            ]
          );

          // 3. Update shipped_qty dan fulfilled_qty di outbound_shipment_items
          await connection.query(
            `UPDATE outbound_shipment_items 
             SET shipped_qty = ?, fulfilled_qty = ? 
             WHERE id = ?`,
            [qty, qty, existItem.id]
          );
        }
      }

      // 4. Update status shipment menjadi 'Shipped'
      const finalUnits = totalShippedUnits > 0 ? totalShippedUnits : shipment.units;
      await connection.query(
        `UPDATE outbound_shipments 
         SET status = 'Shipped', 
             shipped_at = NOW(), 
             completed_at = NOW(),
             carrier = COALESCE(?, carrier), 
             tracking_number = COALESCE(?, tracking_number),
             fulfilled_units = ?,
             units = ?
         WHERE id = ?`,
        [carrier || null, tracking_number || null, finalUnits, finalUnits, shipmentId]
      );

      // Selesaikan tugas terkait di tabel tasks jika ada
      try {
        const taskTitle = `[TUGAS DOK] Picking & Scan Barcode Outbound ${shipment.outbound_number}`;
        await connection.query(
          'UPDATE tasks SET status = "done", completed_at = NOW() WHERE title = ?',
          [taskTitle]
        );
      } catch (_) {}

      await connection.commit();
      return { success: true, shipmentId, shippedUnits: finalUnits };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  updateStatus: async (id, status, extra = {}) => {
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR outbound_number = ?' : 'WHERE outbound_number = ?';
    const params = [status];

    let extraSet = '';
    if (status === 'Arrived') {
      extraSet = ', arrived_at = NOW()';
    } else if (status === 'Shipped') {
      extraSet = ', shipped_at = NOW(), completed_at = NOW()';
      if (extra.carrier) {
        extraSet += ', carrier = ?';
        params.push(extra.carrier);
      }
      if (extra.tracking) {
        extraSet += ', tracking_number = ?';
        params.push(extra.tracking);
      }
    }

    if (isNum) {
      params.push(Number(id), String(id));
    } else {
      params.push(String(id));
    }

    const sql = `UPDATE outbound_shipments SET status = ? ${extraSet} ${whereClause}`;
    const [result] = await db.query(sql, params);


    return result;
  },

  updateAssignedStaff: async (id, assignedStaff) => {
    const staffName = isOpenToAllStaff(assignedStaff) ? ALL_STAFF : String(assignedStaff).trim();
    const [result] = await db.query(
      `UPDATE outbound_shipments SET assigned_staff = ? WHERE id = ? OR outbound_number = ?`,
      [staffName, id, id]
    );
    if (result.affectedRows === 0) return false;

    const [rows] = await db.query(
      'SELECT outbound_number FROM outbound_shipments WHERE id = ? OR outbound_number = ? LIMIT 1',
      [id, id]
    );
    if (rows.length > 0) {
      const staffId = await findStaffId(db, staffName);
      await db.query(
        'UPDATE tasks SET current_assignee_id = ? WHERE title = ? AND status IN ("pending", "in_progress")',
        [staffId, pickingTaskTitle(rows[0].outbound_number)]
      );
    }
    return true;
  },

  delete: async (id) => {
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR outbound_number = ?' : 'WHERE outbound_number = ?';
    const params = isNum ? [Number(id), String(id)] : [String(id)];
    const [result] = await db.query(`DELETE FROM outbound_shipments ${whereClause}`, params);
    return result;
  },
};

module.exports = outboundModel;

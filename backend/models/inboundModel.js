const db = require('../config/db');
const { ensureWorkTimeColumns, parseTimestamp } = require('../utils/ensureWorkTimeColumns');
const { releaseExpiredShiftAssignments } = require('../utils/shiftAssignmentRelease');

let _splitTasksChecked = false;
async function ensureSplitTasksColumn() {
  if (_splitTasksChecked) return;
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM inbound_shipments LIKE 'split_tasks'");
    if (cols.length === 0) {
      await db.query('ALTER TABLE inbound_shipments ADD COLUMN split_tasks TINYINT(1) NOT NULL DEFAULT 1');
    }
    _splitTasksChecked = true;
  } catch (err) {
    console.warn('ensureSplitTasksColumn warning:', err.message);
  }
}

const inboundModel = {
  getAll: async (tenantId = 1) => {
    await ensureSplitTasksColumn();
    await ensureWorkTimeColumns();
    await releaseExpiredShiftAssignments();
    const sql = `
      SELECT i.*, 
             s.name AS supplier_name_from_db,
             s.address AS supplier_address,
             s.phone AS supplier_phone,
             s.contact_person AS supplier_contact,
             po.po_number AS po_number_from_db,
             po.expected_date AS po_expected_date
      FROM inbound_shipments i
      LEFT JOIN suppliers s ON i.supplier_id = s.id
      LEFT JOIN purchase_orders po ON i.purchase_order_id = po.id
      WHERE i.tenant_id = ?
      ORDER BY i.scheduled_date ASC, i.scheduled_time ASC, i.id ASC
    `;
    const [rows] = await db.query(sql, [tenantId]);

    // Ambil semua item produk untuk setiap inbound shipment
    for (const inb of rows) {
      let items = await inboundModel.getItemsByInboundId(inb.id);
      if ((!items || items.length === 0) && inb.purchase_order_id) {
        // Fallback dari purchase_order_items jika inbound_shipment_items belum diisi
        const [poItems] = await db.query(
          `SELECT poi.*, 
                  poi.quantity AS ordered_qty, 
                  poi.quantity AS expected_quantity,
                  poi.quantity AS quantity,
                  poi.received_quantity AS accepted_qty,
                  poi.received_quantity AS received_quantity,
                  poi.assigned_staff AS assigned_staff,
                  p.name AS product_name, 
                  p.name AS name,
                  p.sku AS product_sku, 
                  p.sku AS sku, 
                  p.unit AS unit,
                  p.image_url AS image_url
           FROM purchase_order_items poi
           LEFT JOIN products p ON poi.product_id = p.id
           WHERE poi.purchase_order_id = ?`,
          [inb.purchase_order_id]
        );
        items = poItems;
      }
      inb.items = items || [];
    }

    return rows;
  },

  getById: async (id, tenantId = null) => {
    await ensureSplitTasksColumn();
    await ensureWorkTimeColumns();
    const isNum = !isNaN(Number(id));
    const tenantClause = tenantId ? ' AND i.tenant_id = ?' : '';
    const sql = isNum
      ? `SELECT i.*, s.address AS supplier_address, s.phone AS supplier_phone, s.contact_person AS supplier_contact
         FROM inbound_shipments i
         LEFT JOIN suppliers s ON i.supplier_id = s.id
         WHERE (i.id = ? OR i.inbound_number = ?)${tenantClause}`
      : `SELECT i.*, s.address AS supplier_address, s.phone AS supplier_phone, s.contact_person AS supplier_contact
         FROM inbound_shipments i
         LEFT JOIN suppliers s ON i.supplier_id = s.id
         WHERE i.inbound_number = ?${tenantClause}`;
    const params = isNum ? [Number(id), String(id)] : [String(id)];
    if (tenantId) params.push(tenantId);
    const [rows] = await db.query(sql, params);
    return rows;
  },

  getItemsByInboundId: async (inboundId) => {
    const sql = `
      SELECT isi.*, 
             isi.ordered_qty AS expected_quantity,
             isi.ordered_qty AS quantity,
             isi.accepted_qty AS received_quantity,
             isi.assigned_staff AS assigned_staff,
             p.name AS product_name, 
             p.name AS name,
             p.sku AS product_sku, 
             p.sku AS sku, 
             p.unit AS unit,
             p.image_url AS image_url,
             l.location_code AS rack
      FROM inbound_shipment_items isi
      LEFT JOIN products p ON isi.product_id = p.id
      LEFT JOIN locations l ON p.location_id = l.id
      WHERE isi.inbound_shipment_id = ?
    `;
    const [rows] = await db.query(sql, [inboundId]);
    if (rows && rows.length > 0) {
      return rows.map((r) => {
        let parsedBarcodes = [];
        if (r.barcodes) {
          try {
            parsedBarcodes = typeof r.barcodes === 'string' ? JSON.parse(r.barcodes) : r.barcodes;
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

    // Fallback dari purchase_order_items jika shipment terhubung ke PO
    try {
      const [inbRows] = await db.query(
        'SELECT purchase_order_id FROM inbound_shipments WHERE id = ?',
        [inboundId]
      );
      if (inbRows.length > 0 && inbRows[0].purchase_order_id) {
        const [poItems] = await db.query(
          `SELECT poi.*, 
                  poi.quantity AS ordered_qty, 
                  poi.quantity AS expected_quantity,
                  poi.quantity AS quantity,
                  poi.received_quantity AS accepted_qty,
                  poi.received_quantity AS received_quantity,
                  poi.assigned_staff AS assigned_staff,
                  p.name AS product_name, 
                  p.name AS name,
                  p.sku AS product_sku, 
                  p.sku AS sku, 
                  p.unit AS unit,
                  p.image_url AS image_url
           FROM purchase_order_items poi
           LEFT JOIN products p ON poi.product_id = p.id
           WHERE poi.purchase_order_id = ?`,
          [inbRows[0].purchase_order_id]
        );
        return poItems || [];
      }
    } catch (_) {}

    return [];
  },

  create: async (data) => {
    const {
      inbound_number,
      purchase_order_id,
      po_number,
      supplier_id,
      supplier_name,
      scheduled_date,
      scheduled_time,
      dock,
      assigned_staff,
      carrier,
      reference,
      units,
      items_count,
      status = 'Order',
      notes,
      scheduled_by,
      items = [],
    } = data;

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      let resolvedDock = dock ? String(dock).trim().toUpperCase() : '';
      if (!resolvedDock) {
        const [dockRows] = await connection.query(
          "SELECT code FROM layout_objects WHERE object_type LIKE '%dock%' AND code IS NOT NULL AND TRIM(code) != '' ORDER BY id ASC LIMIT 1"
        );
        resolvedDock = dockRows[0]?.code ? String(dockRows[0].code).trim().toUpperCase() : 'DOK-01';
      }

      const insertSql = `
        INSERT INTO inbound_shipments 
        (inbound_number, purchase_order_id, po_number, supplier_id, supplier_name, scheduled_date, scheduled_time, dock, assigned_staff, carrier, reference, units, items_count, status, notes, scheduled_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      const [result] = await connection.query(insertSql, [
        inbound_number,
        purchase_order_id || null,
        po_number || null,
        supplier_id || null,
        supplier_name || null,
        scheduled_date || new Date().toISOString().slice(0, 10),
        scheduled_time || '08:00:00',
        resolvedDock,
        assigned_staff || 'Semua Staf Lapangan',
        carrier || null,
        reference || null,
        units || 0,
        items_count || (items.length || 1),
        status,
        notes || null,
        scheduled_by || null,
      ]);

      const shipmentId = result.insertId;

      if (Array.isArray(items) && items.length > 0) {
        const itemValues = items.map((it) => [
          shipmentId,
          it.product_id,
          it.ordered_qty || it.quantity || 0,
          it.accepted_qty || 0,
          it.damaged_qty || 0,
          it.notes || null,
        ]);
        const itemSql = `
          INSERT INTO inbound_shipment_items 
          (inbound_shipment_id, product_id, ordered_qty, accepted_qty, damaged_qty, notes)
          VALUES ?
        `;
        await connection.query(itemSql, [itemValues]);
      }

      await connection.commit();
      return { shipmentId };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  update: async (id, data) => {
    await ensureSplitTasksColumn();
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR inbound_number = ?' : 'WHERE inbound_number = ?';
    const params = [];

    const allowed = [
      'scheduled_date',
      'scheduled_time',
      'dock',
      'assigned_staff',
      'carrier',
      'reference',
      'units',
      'items_count',
      'notes',
      'evidence_url',
      'split_tasks',
    ];
    const setClauses = [];

    for (const key of allowed) {
      if (data[key] !== undefined) {
        setClauses.push(`${key} = ?`);
        params.push(data[key]);
      }
    }

    if (setClauses.length === 0) return { affectedRows: 0 };

    if (isNum) {
      params.push(Number(id), String(id));
    } else {
      params.push(String(id));
    }

    const sql = `UPDATE inbound_shipments SET ${setClauses.join(', ')} ${whereClause}`;
    const [result] = await db.query(sql, params);

    // Sinkronisasi otomatis ke tabel tasks bila assigned_staff diupdate oleh Manager
    if (data.assigned_staff !== undefined) {
      try {
        const [inbRows] = await db.query(
          `SELECT id, inbound_number, dock, carrier, status, assigned_staff FROM inbound_shipments ${whereClause}`,
          isNum ? [Number(id), String(id)] : [String(id)]
        );
        if (inbRows.length > 0) {
          const shipment = inbRows[0];
          let staffId = null;
          let assignedName = (data.assigned_staff || '').trim();
          const isAllStaff = !assignedName || assignedName.toLowerCase().includes('semua');

          if (!isAllStaff && assignedName) {
            const [userRows] = await db.query(
              'SELECT id, name FROM users WHERE name = ? OR email = ? OR username = ? LIMIT 1',
              [assignedName, assignedName, assignedName]
            );
            if (userRows.length > 0) {
              staffId = userRows[0].id;
              assignedName = userRows[0].name;
            }
          }

          const taskTitle = `[TUGAS DOK] Inspeksi Fisik & Scan Barcode ${shipment.inbound_number}`;
          const [existTasks] = await db.query(
            'SELECT id, current_assignee_id FROM tasks WHERE title LIKE ? AND status IN ("pending", "in_progress") ORDER BY id ASC',
            [`%${shipment.inbound_number}%`]
          );

          const taskDesc = staffId
            ? `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Ditugaskan kepada ${assignedName} untuk pemeriksaan fisik barang dan pemindaian barcode satuan unit.`
            : `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Silakan lakukan pemeriksaan fisik barang dan pemindaian barcode satuan unit.`;

          if (existTasks.length > 0) {
            const currentTaskId = existTasks[0].id;
            const previousAssigneeId = existTasks[0].current_assignee_id;

            if (previousAssigneeId !== staffId) {
              // Catat riwayat pelepasan dan pengalihan tugas di task_assignments
              await db.query(
                'UPDATE task_assignments SET released_at = NOW() WHERE task_id = ? AND released_at IS NULL',
                [currentTaskId]
              );
              if (staffId) {
                await db.query(
                  'INSERT INTO task_assignments (task_id, user_id, reason) VALUES (?, ?, "reassigned_by_manager")',
                  [currentTaskId, staffId]
                );
              }
            }

            // Update in-place tugas utama (tidak membuat record baru)
            await db.query(
              'UPDATE tasks SET current_assignee_id = ?, description = ? WHERE id = ?',
              [staffId, taskDesc, currentTaskId]
            );

            // Bersihkan tugas duplikat jika ada lebih dari 1 tugas untuk inbound ini
            if (existTasks.length > 1) {
              const dupIds = existTasks.slice(1).map((t) => t.id);
              await db.query('DELETE FROM tasks WHERE id IN (?)', [dupIds]);
            }
          } else if (shipment.status === 'Arrived' || shipment.status === 'Inspect' || shipment.status === 'Inspecting') {
            const [insRes] = await db.query(
              `INSERT INTO tasks (title, description, current_assignee_id, created_by, status, created_at)
               VALUES (?, ?, ?, 1, 'pending', NOW())`,
              [taskTitle, taskDesc, staffId]
            );
            if (staffId && insRes.insertId) {
              await db.query(
                'INSERT INTO task_assignments (task_id, user_id, reason) VALUES (?, ?, "initial")',
                [insRes.insertId, staffId]
              );
            }
          }
        }
      } catch (assignErr) {
        console.error('Error syncing task on assigned_staff update:', assignErr);
      }
    }

    return result;
  },

  updateItemStaff: async (id, sku, assignedStaff) => {
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR inbound_number = ?' : 'WHERE inbound_number = ?';
    const [inbRows] = await db.query(
      `SELECT id, inbound_number, dock, carrier, status FROM inbound_shipments ${whereClause}`,
      isNum ? [Number(id), String(id)] : [String(id)]
    );
    if (inbRows.length === 0) {
      throw new Error('Inbound shipment tidak ditemukan');
    }
    const shipment = inbRows[0];
    const staffName = (assignedStaff || '').trim() || 'Semua Staf Lapangan';

    // Cari product_id berdasarkan SKU
    const [prodRows] = await db.query('SELECT id, name FROM products WHERE sku = ?', [sku]);
    const productId = prodRows.length > 0 ? prodRows[0].id : null;
    const productName = prodRows.length > 0 ? prodRows[0].name : sku;

    if (productId) {
      const [existItem] = await db.query(
        'SELECT id FROM inbound_shipment_items WHERE inbound_shipment_id = ? AND product_id = ?',
        [shipment.id, productId]
      );
      if (existItem.length > 0) {
        await db.query(
          'UPDATE inbound_shipment_items SET assigned_staff = ? WHERE id = ?',
          [staffName, existItem[0].id]
        );
      } else {
        await db.query(
          'INSERT INTO inbound_shipment_items (inbound_shipment_id, product_id, ordered_qty, assigned_staff) VALUES (?, ?, 1, ?)',
          [shipment.id, productId, staffName]
        );
      }
    }

    // Cari user id staf jika bukan 'Semua Staf Lapangan'
    let staffId = null;
    if (staffName && staffName !== 'Semua Staf Lapangan') {
      const [userRows] = await db.query(
        'SELECT id FROM users WHERE (name = ? OR name LIKE ?) AND role = "staf" LIMIT 1',
        [staffName, `%${staffName}%`]
      );
      if (userRows.length > 0) staffId = userRows[0].id;
    }

    // Sinkronisasi penugasan ke tugas utama di tabel tasks (in-place update, anti-duplikasi)
    try {
      const [existTasks] = await db.query(
        'SELECT id, current_assignee_id FROM tasks WHERE title LIKE ? AND status IN ("pending", "in_progress") ORDER BY id ASC',
        [`%${shipment.inbound_number}%`]
      );

      const taskDesc = staffId
        ? `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Ditugaskan kepada ${staffName} untuk pemeriksaan fisik barang dan pemindaian barcode satuan unit.`
        : `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Silakan lakukan pemeriksaan fisik barang dan pemindaian barcode satuan unit.`;

      if (existTasks.length > 0) {
        const primaryTask = existTasks[0];
        await db.query(
          'UPDATE tasks SET current_assignee_id = ?, description = ? WHERE id = ?',
          [staffId, taskDesc, primaryTask.id]
        );
        // Hapus task duplikat jika sebelumnya ada lebih dari 1 task untuk inbound ini
        if (existTasks.length > 1) {
          const dupIds = existTasks.slice(1).map((t) => t.id);
          await db.query('DELETE FROM tasks WHERE id IN (?)', [dupIds]);
        }
      } else if (shipment.status === 'Arrived' || shipment.status === 'Inspect' || shipment.status === 'Inspecting') {
        const taskTitle = `[TUGAS DOK] Inspeksi Fisik & Scan Barcode ${shipment.inbound_number}`;
        await db.query(
          `INSERT INTO tasks (title, description, current_assignee_id, created_by, status, created_at)
           VALUES (?, ?, ?, 1, 'pending', NOW())`,
          [taskTitle, taskDesc, staffId]
        );
      }
    } catch (tErr) {
      console.error('Error syncing task on updateItemStaff:', tErr);
    }

    return { success: true, shipmentId: shipment.id, sku, assigned_staff: staffName };
  },

  updateStatus: async (id, status, notes = null, userId = null) => {
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR inbound_number = ?' : 'WHERE inbound_number = ?';
    const params = [status];

    let extraSet = '';
    if (status === 'Arrived') {
      extraSet = ', arrived_at = NOW()';
    } else if (status === 'Complete' || status === 'Received') {
      extraSet = ', completed_at = NOW()';
    }

    if (notes !== null && notes !== undefined) {
      extraSet += ', notes = ?';
      params.push(notes);
    }

    if (isNum) {
      params.push(Number(id), String(id));
    } else {
      params.push(String(id));
    }

    const sql = `UPDATE inbound_shipments SET status = ? ${extraSet} ${whereClause}`;
    const [result] = await db.query(sql, params);

    // Otomasi Tugas saat status Arrived (Armada Tiba di Dok):
    if (status === 'Arrived') {
      try {
        const findParams = isNum ? [Number(id), String(id)] : [String(id)];
        const [inbRows] = await db.query(`SELECT * FROM inbound_shipments ${whereClause}`, findParams);
        if (inbRows.length > 0) {
          const shipment = inbRows[0];
          let staffId = null;
          let assignedName = (shipment.assigned_staff || '').trim();
          const isAllStaff = !assignedName || assignedName.toLowerCase().includes('semua');

          if (!isAllStaff && assignedName) {
            const [userRows] = await db.query(
              'SELECT id, name FROM users WHERE name = ? OR email = ? OR username = ? LIMIT 1',
              [assignedName, assignedName, assignedName]
            );
            if (userRows.length > 0) {
              staffId = userRows[0].id;
              assignedName = userRows[0].name;
            }
          }

          const taskTitle = `[TUGAS DOK] Inspeksi Fisik & Scan Barcode ${shipment.inbound_number}`;
          const [existTasks] = await db.query(
            'SELECT id FROM tasks WHERE title LIKE ? AND status IN ("pending", "in_progress") ORDER BY id ASC',
            [`%${shipment.inbound_number}%`]
          );

          const taskDesc = staffId
            ? `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Ditugaskan kepada ${assignedName} untuk pemeriksaan fisik barang dan pemindaian barcode satuan unit.`
            : `Armada pengiriman ${shipment.inbound_number} (${shipment.carrier || 'Logistik'}) telah tiba di Dok ${shipment.dock || 'D-01'}. Silakan lakukan pemeriksaan fisik barang dan pemindaian barcode satuan unit.`;

          if (existTasks.length === 0) {
            const [insRes] = await db.query(
              `INSERT INTO tasks (title, description, current_assignee_id, created_by, status, created_at)
               VALUES (?, ?, ?, ?, 'pending', NOW())`,
              [taskTitle, taskDesc, staffId, userId || 1]
            );

            if (staffId && insRes.insertId) {
              await db.query(
                `INSERT INTO task_assignments (task_id, user_id, reason) VALUES (?, ?, 'initial')`,
                [insRes.insertId, staffId]
              );
            }
          } else {
            // Update penugasan terkini secara in-place
            await db.query(
              'UPDATE tasks SET current_assignee_id = ?, description = ? WHERE id = ?',
              [staffId, taskDesc, existTasks[0].id]
            );

            // Bersihkan jika ada tugas duplikat untuk inbound ini
            if (existTasks.length > 1) {
              const dupIds = existTasks.slice(1).map((t) => t.id);
              await db.query('DELETE FROM tasks WHERE id IN (?)', [dupIds]);
            }
          }
        }
      } catch (taskErr) {
        console.error('Error creating auto-task on Inbound Arrived:', taskErr);
      }
    }

    return result;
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
      const whereClause = isNum ? 'WHERE id = ? OR inbound_number = ?' : 'WHERE inbound_number = ?';
      const findParams = isNum ? [Number(id), String(id)] : [String(id)];

      const [shipments] = await connection.query(
        `SELECT * FROM inbound_shipments ${whereClause}`,
        findParams
      );

      if (shipments.length === 0) {
        throw new Error('Inbound shipment tidak ditemukan');
      }

      const shipment = shipments[0];

      // 1. Update item-item yang dikirimkan oleh staf inspeksi
      if (Array.isArray(items) && items.length > 0) {
        for (const it of items) {
          if (it.product_id || it.id || it.sku) {
            const barcodeVal = Array.isArray(it.barcodes) && it.barcodes.length > 0
              ? JSON.stringify(it.barcodes)
              : (typeof it.barcodes === 'string' ? it.barcodes : null);

            let updateSql = `UPDATE inbound_shipment_items 
               SET accepted_qty = COALESCE(?, accepted_qty),
                   damaged_qty = COALESCE(?, damaged_qty),
                   notes = COALESCE(?, notes)`;
            const itemParams = [
              it.accepted_qty !== undefined ? it.accepted_qty : null,
              it.damaged_qty !== undefined ? it.damaged_qty : null,
              it.notes !== undefined ? it.notes : null,
            ];

            if (barcodeVal !== null) {
              updateSql += `, barcodes = ?`;
              itemParams.push(barcodeVal);
            }
            updateSql += ` WHERE inbound_shipment_id = ? AND (product_id = ? OR id = ? OR product_id IN (SELECT id FROM products WHERE sku = ?))`;
            itemParams.push(
              shipment.id,
              it.product_id || 0,
              it.id || 0,
              it.sku || '',
            );

            const [updateRes] = await connection.query(updateSql, itemParams);

            if (updateRes.affectedRows === 0 && (it.product_id || it.sku)) {
              await connection.query(
                `INSERT INTO inbound_shipment_items 
                 (inbound_shipment_id, product_id, ordered_qty, accepted_qty, damaged_qty, notes, barcodes)
                 VALUES (
                   ?, 
                   COALESCE(?, (SELECT id FROM products WHERE sku = ? LIMIT 1)),
                   ?, ?, ?, ?, ?
                 )`,
                [
                  shipment.id,
                  it.product_id || null,
                  it.sku || '',
                  it.ordered_qty || it.expected_quantity || it.quantity || 0,
                  it.accepted_qty || 0,
                  it.damaged_qty || 0,
                  it.notes || null,
                  barcodeVal,
                ]
              );
            }
          }
        }
      }

      // 2. Periksa apakah SELURUH item dalam pengiriman ini sudah selesai diperiksa
      const [allItems] = await connection.query(
        'SELECT id, ordered_qty, accepted_qty, damaged_qty, barcodes FROM inbound_shipment_items WHERE inbound_shipment_id = ?',
        [shipment.id]
      );

      const allInspected = allItems.length > 0 && allItems.every((it) => {
        const acc = Number(it.accepted_qty) || 0;
        const dam = Number(it.damaged_qty) || 0;
        const ord = Number(it.ordered_qty) || 0;
        const hasBarcode = it.barcodes && it.barcodes !== '[]' && it.barcodes !== '';
        return (acc + dam) >= ord || acc > 0 || hasBarcode;
      });

      // Jika status 'Inspect' diminta secara eksplisit (Simpan Progres Docking sebelum Putaway),
      // tetap pertahankan status 'Inspect' agar tugas tetap aktif di Mobile.
      // Hanya jika seluruh item selesai diajukan (non-draft), status beralih ke 'Review'.
      const isDraftInspect = String(status || '').toLowerCase() === 'inspect';
      const targetStatus = isDraftInspect ? 'Inspect' : (allInspected ? 'Review' : 'Inspect');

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
        setClauses.push('assigned_staff = ?');
        updateParams.push(inspector);
        setClauses.push('inspector = COALESCE(inspector, ?)');
        updateParams.push(inspector);
      }
      if (startedAtDate) {
        setClauses.push('started_at = COALESCE(started_at, ?)');
        updateParams.push(startedAtDate);
      } else {
        setClauses.push('started_at = COALESCE(started_at, arrived_at, NOW())');
      }
      if (!isDraftInspect) {
        setClauses.push('inspection_completed_at = ?');
        updateParams.push(completedAtDate);
      }

      // Gabungkan barcode tanpa menimpa barcode dari staf lain
      let currentBarcodes = [];
      if (shipment.scanned_barcodes) {
        try {
          currentBarcodes = typeof shipment.scanned_barcodes === 'string'
            ? JSON.parse(shipment.scanned_barcodes)
            : shipment.scanned_barcodes;
        } catch (_) {}
      }
      if (!Array.isArray(currentBarcodes)) currentBarcodes = [];

      const newBarcodes = Array.isArray(items)
        ? items.flatMap((it) => (Array.isArray(it.barcodes) ? it.barcodes : []))
        : [];
      const mergedBarcodes = Array.from(new Set([...currentBarcodes, ...newBarcodes]));

      if (mergedBarcodes.length > 0) {
        setClauses.push('scanned_barcodes = ?');
        updateParams.push(JSON.stringify(mergedBarcodes));
      }

      updateParams.push(shipment.id);
      await connection.query(
        `UPDATE inbound_shipments SET ${setClauses.join(', ')} WHERE id = ?`,
        updateParams
      );

      // 3. Kelola status tugas staf & notifikasi Manager
      try {
        if (isDraftInspect) {
          await connection.query(
            `UPDATE tasks 
             SET status = 'in_progress', started_at = COALESCE(started_at, ?)
             WHERE title LIKE ? AND status IN ('pending', 'in_progress')`,
            [startedAtDate || new Date(), `%${shipment.inbound_number}%`]
          );
        } else if (allInspected) {
          // Seluruh item telah tuntas: tandai seluruh task dok pengiriman ini selesai
          await connection.query(
            `UPDATE tasks 
             SET status = 'done', started_at = COALESCE(started_at, ?), completed_at = ? 
             WHERE title LIKE ? AND status IN ('pending', 'in_progress')`,
            [startedAtDate || completedAtDate, completedAtDate, `%${shipment.inbound_number}%`]
          );

          // Terbitkan notifikasi / tugas review untuk Manager
          let managerId = 1;
          const [mgrRows] = await connection.query('SELECT id FROM users WHERE role = "manager" LIMIT 1');
          if (mgrRows.length > 0) managerId = mgrRows[0].id;

          let staffCreatorId = 6;
          if (inspector) {
            const [stfRows] = await connection.query('SELECT id FROM users WHERE name = ? OR email = ? LIMIT 1', [inspector, inspector]);
            if (stfRows.length > 0) staffCreatorId = stfRows[0].id;
          }

          const reviewTitle = `[REVIEW & ACC] Pengiriman ${shipment.inbound_number} Siap Di-ACC`;
          const [existReview] = await connection.query(
            'SELECT id FROM tasks WHERE title = ? AND status = "pending"',
            [reviewTitle]
          );
          if (existReview.length === 0) {
            const reviewDesc = `Pemeriksaan fisik dan pemindaian barcode seluruh item ${shipment.inbound_number} telah selesai dilaporkan oleh tim dok. Silakan periksa hasil aktual dan berikan ACC di Web.`;
            await connection.query(
              `INSERT INTO tasks (title, description, current_assignee_id, created_by, status, created_at)
               VALUES (?, ?, ?, ?, 'pending', NOW())`,
              [reviewTitle, reviewDesc, managerId, staffCreatorId]
            );
          }
        } else {
          // Belum seluruh item selesai: hanya selesaikan tugas spesifik item yang dikerjakan jika ada
          if (Array.isArray(items) && items.length > 0) {
            for (const it of items) {
              const sku = it.sku || '';
              if (sku) {
                await connection.query(
                  `UPDATE tasks 
                   SET status = 'done', started_at = COALESCE(started_at, ?), completed_at = ? 
                   WHERE title LIKE ? AND (title LIKE ? OR description LIKE ?) AND status IN ('pending', 'in_progress')`,
                  [startedAtDate || completedAtDate, completedAtDate, `%${shipment.inbound_number}%`, `%${sku}%`, `%${sku}%`]
                );
              }
            }
          }
        }
      } catch (tErr) {
        console.error('Error auto-managing tasks on Inbound inspect:', tErr);
      }

      await connection.commit();
      return { success: true, shipmentId: shipment.id, status: targetStatus, allInspected };

      await connection.commit();
      return { success: true, shipmentId: shipment.id };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  completeReceiving: async (id, itemsToReceive, notes = '', userId = null) => {
    const stockTransactionModel = require('./stockTransactionModel');
    await stockTransactionModel.ensureColumns().catch(() => {});
    try {
      const [poCols] = await db.query("SHOW COLUMNS FROM purchase_order_items LIKE 'received_quantity'");
      if (poCols.length === 0) {
        await db.query('ALTER TABLE purchase_order_items ADD COLUMN received_quantity INT(11) NOT NULL DEFAULT 0 AFTER quantity');
      }
    } catch (_) {}

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const isNum = !isNaN(Number(id));
      const [shipments] = await connection.query(
        isNum
          ? 'SELECT * FROM inbound_shipments WHERE id = ? OR inbound_number = ? FOR UPDATE'
          : 'SELECT * FROM inbound_shipments WHERE inbound_number = ? FOR UPDATE',
        isNum ? [Number(id), String(id)] : [String(id)]
      );

      if (shipments.length === 0) {
        throw new Error('Inbound shipment tidak ditemukan');
      }

      const shipment = shipments[0];

      // Strict validation guard: Wajib Review / Inspected terlebih dahulu oleh staf dok
      if (shipment.status !== 'Review' && shipment.status !== 'Inspected') {
        throw new Error('Inbound shipment belum diinspeksi oleh staf dok. Staf dok wajib menginput kuantitas aktual dan memindai barcode fisik terlebih dahulu sebelum Manager memberikan ACC.');
      }

      const parsePutawayAllocations = (rawNotes, fallbackQty) => {
        const text = String(rawNotes || '').trim();
        if (!text) return [];
        const putawayMatch = text.match(/Putaway:\s*([^\n•|]+)/i);
        if (putawayMatch) {
          return putawayMatch[1]
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
              const [r, q] = part.split('=').map((s) => s.trim());
              return { rack: r.toUpperCase(), qty: Number(q) || fallbackQty };
            })
            .filter((x) => x.rack);
        }
        const rakMatch = text.match(/Rak:\s*([^\n•|]+)/i);
        if (rakMatch) {
          const racks = rakMatch[1]
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean);
          if (racks.length > 0) {
            return racks.map((r, idx) => ({
              rack: r,
              qty: idx === 0 ? fallbackQty : 0,
            }));
          }
        }
        return [];
      };

      const shipmentAllocations = parsePutawayAllocations(
        `${shipment.notes || ''}\n${notes || ''}`,
        0
      );

      let totalAccepted = 0;

      for (const item of itemsToReceive) {
        const qty = Number(item.accepted_qty) || 0;
        const damaged = Number(item.damaged_qty) || 0;
        let prodId = item.product_id;
        if ((!prodId || isNaN(Number(prodId))) && item.sku) {
          const [pRows] = await connection.query('SELECT id FROM products WHERE sku = ? LIMIT 1', [item.sku]);
          if (pRows.length > 0) {
            prodId = pRows[0].id;
          }
        }
        if (prodId) {
          if (qty > 0) {
            totalAccepted += qty;

            // 1. Tambah stok produk & perbarui lokasi rak jika ada alokasi Putaway
            const [prodLock] = await connection.query(
              'SELECT stock_quantity, zone_location, location_id FROM products WHERE id = ? FOR UPDATE',
              [prodId]
            );
            const currentStock = Number(prodLock[0]?.stock_quantity) || 0;
            const nextStock = currentStock + qty;

            const perItemAllocs = parsePutawayAllocations(item.notes, qty);
            const itemAllocations = item.rack
              ? [{ rack: String(item.rack).trim().toUpperCase(), qty }]
              : perItemAllocs.length > 0
              ? perItemAllocs
              : itemsToReceive.length === 1
              ? shipmentAllocations.map((a) => ({
                  rack: a.rack,
                  qty: a.qty > 0 ? a.qty : qty,
                }))
              : [];

            let nextZoneLocation = prodLock[0]?.zone_location || null;
            let nextLocationId = prodLock[0]?.location_id || null;

            if (itemAllocations.length > 0) {
              const existingRacks = String(prodLock[0]?.zone_location || '')
                .split(',')
                .map((s) => s.trim().toUpperCase())
                .filter((s) => s && s !== 'UNASSIGNED');
              const rackNames = [...new Set(itemAllocations.map((a) => a.rack))];
              nextZoneLocation = [...new Set([...existingRacks, ...rackNames])].join(', ');

              try {
                const firstRack = rackNames[0];
                const [locRows] = await connection.query(
                  'SELECT id FROM locations WHERE UPPER(TRIM(location_code)) = ? LIMIT 1',
                  [firstRack]
                );
                if (locRows.length > 0) {
                  nextLocationId = locRows[0].id;
                } else {
                  const zoneName = firstRack.startsWith('B')
                    ? 'Zone B'
                    : firstRack.startsWith('C')
                    ? 'Zone C'
                    : 'Zone A';
                  const [insLoc] = await connection.query(
                    'INSERT INTO locations (location_code, zone) VALUES (?, ?)',
                    [firstRack, zoneName]
                  );
                  nextLocationId = insLoc.insertId;
                }
              } catch (_) {}

              // Sinkronkan ke storage_locations -> inventory_balances untuk tampilan 3D
              for (const alloc of itemAllocations) {
                if (!alloc.rack || alloc.qty <= 0) continue;
                try {
                  const [slRows] = await connection.query(
                    `SELECT sl.id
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
                      [prodId, slId]
                    );
                    if (ibRows.length > 0) {
                      await connection.query(
                        'UPDATE inventory_balances SET quantity = COALESCE(quantity, 0) + ? WHERE id = ?',
                        [alloc.qty, ibRows[0].id]
                      );
                    } else {
                      await connection.query(
                        'INSERT INTO inventory_balances (product_id, location_id, quantity) VALUES (?, ?, ?)',
                        [prodId, slId, alloc.qty]
                      );
                    }
                  }
                } catch (_) {}
              }
            }

            await connection.query(
              'UPDATE products SET stock_quantity = ?, zone_location = ?, location_id = ? WHERE id = ?',
              [nextStock, nextZoneLocation, nextLocationId, prodId]
            );

            // 2. Catat stock transaction tipe 'in' beserta reference & stock_after
            await connection.query(
              'INSERT INTO stock_transactions (product_id, user_id, type, quantity, stock_after, notes, reference) VALUES (?, ?, "in", ?, ?, ?, ?)',
              [prodId, userId || shipment.scheduled_by || null, qty, nextStock, item.notes || `Penerimaan barang dari Inbound ${shipment.inbound_number}`, shipment.inbound_number]
            );

            // Akumulasi received_quantity di purchase_order_items jika terhubung ke PO
            if (shipment.purchase_order_id) {
              await connection.query(
                'UPDATE purchase_order_items SET received_quantity = COALESCE(received_quantity, 0) + ? WHERE purchase_order_id = ? AND product_id = ?',
                [qty, shipment.purchase_order_id, prodId]
              ).catch(() => {});
            }
          }

          if (damaged > 0) {
            const [prodNow] = await connection.query(
              'SELECT stock_quantity FROM products WHERE id = ? LIMIT 1',
              [prodId]
            );
            const stockAfterDamaged = Number(prodNow[0]?.stock_quantity) || 0;
            const damageNote = `Barang rusak saat Inbound ${shipment.inbound_number} (${damaged} unit)`;
            await connection.query(
              'INSERT INTO stock_transactions (product_id, user_id, type, quantity, stock_after, notes, reference) VALUES (?, ?, "in", 0, ?, ?, ?)',
              [prodId, userId || shipment.scheduled_by || null, stockAfterDamaged, damageNote, shipment.inbound_number]
            );
          }

          // 3. Catat di inbound_shipment_items
          await connection.query(
            `UPDATE inbound_shipment_items 
             SET accepted_qty = ?, damaged_qty = ?, notes = COALESCE(?, notes)
             WHERE inbound_shipment_id = ? AND (product_id = ? OR product_id IN (SELECT id FROM products WHERE sku = ?))`,
            [qty, damaged, item.notes || null, shipment.id, prodId, item.sku || '']
          );
        }
      }

      // Update status shipment jadi 'Complete'
      await connection.query(
        'UPDATE inbound_shipments SET status = "Complete", accepted_units = ?, completed_at = NOW(), notes = COALESCE(?, notes) WHERE id = ?',
        [totalAccepted, notes || null, shipment.id]
      );

      // Jika ada PO terhubung, cek apakah semua item PO sudah terpenuhi penuh atau baru sebagian
      if (shipment.purchase_order_id) {
        let nextPoStatus = 'received';
        try {
          const [poItems] = await connection.query(
            'SELECT quantity, COALESCE(received_quantity, 0) AS received_quantity FROM purchase_order_items WHERE purchase_order_id = ?',
            [shipment.purchase_order_id]
          );
          if (poItems.length > 0) {
            const allFulfilled = poItems.every((pi) => Number(pi.received_quantity) >= Number(pi.quantity));
            const anyReceived = poItems.some((pi) => Number(pi.received_quantity) > 0);
            if (!allFulfilled && anyReceived) {
              nextPoStatus = 'partially received';
            }
          }
        } catch (_) {}
        await connection.query(
          'UPDATE purchase_orders SET status = ? WHERE id = ?',
          [nextPoStatus, shipment.purchase_order_id]
        );
      }

      // Selesaikan tugas review manager untuk pengiriman ini
      try {
        await connection.query(
          `UPDATE tasks 
           SET status = 'done', completed_at = NOW() 
           WHERE title LIKE ? AND status IN ('pending', 'in_progress')`,
          [`%${shipment.inbound_number}%`]
        );
      } catch (closeErr) {
        console.error('Error completing review task on completeReceiving:', closeErr);
      }

      await connection.commit();
      return { success: true, acceptedUnits: totalAccepted };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  delete: async (id) => {
    const isNum = !isNaN(Number(id));
    const whereClause = isNum ? 'WHERE id = ? OR inbound_number = ?' : 'WHERE inbound_number = ?';
    const params = isNum ? [Number(id), String(id)] : [String(id)];

    const [result] = await db.query(`DELETE FROM inbound_shipments ${whereClause}`, params);
    return result;
  },
};

module.exports = inboundModel;

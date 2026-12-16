const db = require('../config/db');
const locationModel = require('./locationModel');

let costPriceReady = null;
async function ensureCostPriceColumn() {
  if (!costPriceReady) {
    costPriceReady = (async () => {
      try {
        const [cols] = await db.query("SHOW COLUMNS FROM products LIKE 'cost_price'");
        if (cols.length === 0) {
          await db.query('ALTER TABLE products ADD COLUMN cost_price DECIMAL(15,2) NOT NULL DEFAULT 0 AFTER price');
          await db.query('UPDATE products SET cost_price = price WHERE cost_price = 0 AND price > 0');
        }
      } catch (err) {
        costPriceReady = null;
        throw err;
      }
    })();
  }
  return costPriceReady;
}

const productModel = {
  create: async (productData) => {
    await ensureCostPriceColumn();
    let { tenant_id = 1, name, sku, category_id, supplier_id, stock_quantity, reorder_level, reorder, unit, price, cost_price, location_id, image_url, description, weight, weight_unit } = productData;
    const finalReorderLevel = reorder_level !== undefined ? Number(reorder_level) : (reorder !== undefined ? Number(reorder) : 15);
    const finalWeight = weight !== undefined && weight !== '' && !isNaN(Number(weight)) ? Number(weight) : null;
    const finalWeightUnit = weight_unit || 'kg';

    // 1. Validasi foreign key category_id agar tidak melempar error constraint
    if (category_id) {
      const [catRows] = await db.query('SELECT id FROM categories WHERE id = ? AND tenant_id = ?', [category_id, tenant_id]);
      if (catRows.length === 0) {
        const [anyCats] = await db.query('SELECT id FROM categories WHERE tenant_id = ? LIMIT 1', [tenant_id]);
        category_id = anyCats.length > 0 ? anyCats[0].id : null;
      }
    } else {
      category_id = null;
    }

    // 2. Validasi foreign key supplier_id
    if (supplier_id) {
      const [supRows] = await db.query('SELECT id FROM suppliers WHERE id = ? AND tenant_id = ?', [supplier_id, tenant_id]);
      if (supRows.length === 0) {
        const [anySups] = await db.query('SELECT id FROM suppliers WHERE tenant_id = ? LIMIT 1', [tenant_id]);
        supplier_id = anySups.length > 0 ? anySups[0].id : null;
      }
    } else {
      supplier_id = null;
    }

    // 3. Derive zone_location otomatis dari location_id jika ada
    let zone_location = null;
    if (location_id) {
      const location = await locationModel.getById(location_id, tenant_id);
      if (location && location.length > 0) {
        zone_location = location[0].location_code;
      } else {
        location_id = null;
      }
    }

    const sql = `INSERT INTO products 
      (tenant_id, name, sku, category_id, supplier_id, stock_quantity, reorder_level, unit, price, cost_price, zone_location, location_id, image_url, description, weight, weight_unit) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const [result] = await db.query(sql, [
      tenant_id,
      name,
      sku,
      category_id,
      supplier_id,
      stock_quantity || 0,
      isNaN(finalReorderLevel) ? 15 : finalReorderLevel,
      unit || 'pcs',
      price || 0,
      cost_price || 0,
      zone_location,
      location_id,
      image_url || null,
      description || null,
      finalWeight,
      finalWeightUnit,
    ]);
    return result;
  },

  getAll: async (filter = {}) => {
    await ensureCostPriceColumn();
    let whereConditions = [];
    let params = [];

    if (filter.tenant_id) {
      whereConditions.push('p.tenant_id = ?');
      params.push(filter.tenant_id);
    }

    if (filter.inventory_only) {
      // Hanya barang yang sudah sah masuk inventory gudang:
      // Memiliki stok aktual > 0, ATAU sudah memiliki penempatan rak fisik (location_id IS NOT NULL),
      // ATAU sudah memiliki riwayat transaksi masuk (stock_transactions tipe 'in') dari penerimaan yang telah di-ACC.
      whereConditions.push(`(
        p.stock_quantity > 0 
        OR (p.location_id IS NOT NULL AND p.location_id > 0)
        OR (SELECT COUNT(*) FROM stock_transactions st WHERE st.product_id = p.id AND st.type = 'in') > 0
      )`);
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    const sql = `
      SELECT p.*, 
             c.name AS category_name, 
             s.name AS supplier_name,
             l.location_code AS location_code,
             l.zone AS zone,
             (SELECT COUNT(*) FROM stock_transactions st WHERE st.product_id = p.id AND st.type = 'in') AS total_stock_in,
             (SELECT COUNT(*) FROM inbound_shipment_items isi 
              JOIN inbound_shipments inb ON isi.inbound_shipment_id = inb.id 
              WHERE isi.product_id = p.id 
                AND inb.status IN ('Scheduled', 'Arrived', 'Inspecting', 'Inspected')) AS pending_inbound_count,
             CASE 
               WHEN p.stock_quantity > 0 
                 OR (p.location_id IS NOT NULL AND p.location_id > 0) 
                 OR (SELECT COUNT(*) FROM stock_transactions st WHERE st.product_id = p.id AND st.type = 'in') > 0 
               THEN 1 
               ELSE 0 
             END AS is_in_inventory
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      LEFT JOIN locations l ON p.location_id = l.id
      ${whereClause}
      ORDER BY p.id DESC
    `;
    const [rows] = await db.query(sql, params);
    try {
      const [balRows] = await db.query(
        `SELECT ib.product_id, ib.quantity, sl.location_code, r.rack_code, rb.bay_number, rl.level_number, sl.position_number
         FROM inventory_balances ib
         JOIN storage_locations sl ON sl.id = ib.location_id
         JOIN racks r ON r.id = sl.rack_id
         JOIN rack_bays rb ON rb.id = sl.bay_id
         JOIN rack_levels rl ON rl.id = sl.level_id
         WHERE sl.retired_at IS NULL AND ib.quantity > 0`
      );
      const countsByProd = new Map();
      const pad2 = (n) => String(n).padStart(2, '0');
      for (const b of balRows || []) {
        const code = (b.location_code && String(b.location_code).trim()) ||
          `${b.rack_code}-${pad2(b.bay_number)}-${pad2(b.level_number)}-${pad2(b.position_number)}`;
        if (!countsByProd.has(b.product_id)) countsByProd.set(b.product_id, {});
        const map = countsByProd.get(b.product_id);
        map[code] = (map[code] || 0) + Number(b.quantity || 0);
      }
      for (const row of rows) {
        row.rack_counts = countsByProd.get(row.id) || {};
      }
    } catch (_) {
      // Ignore if inventory_balances/storage_locations tables are unavailable
    }
    return rows;
  },

  getById: async (id, tenantId = null) => {
    await ensureCostPriceColumn();
    const tenantClause = tenantId ? ' AND p.tenant_id = ?' : '';
    const params = tenantId ? [id, tenantId] : [id];
    const sql = `
      SELECT p.*, 
             c.name AS category_name, 
             s.name AS supplier_name,
             l.location_code AS location_code,
             l.zone AS zone
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      LEFT JOIN locations l ON p.location_id = l.id
      WHERE p.id = ?${tenantClause}
    `;
    const [rows] = await db.query(sql, params);
    return rows;
  },

  // Khusus buat Skenario B (Staf scan barcode) — cari produk by SKU
  findBySku: async (sku, tenantId = null) => {
    await ensureCostPriceColumn();
    const tenantClause = tenantId ? ' AND p.tenant_id = ?' : '';
    const params = tenantId ? [sku, tenantId] : [sku];
    const sql = `
      SELECT p.*, 
             c.name AS category_name, 
             s.name AS supplier_name,
             l.location_code AS location_code,
             l.zone AS zone
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      LEFT JOIN locations l ON p.location_id = l.id
      WHERE p.sku = ?${tenantClause}
    `;
    const [rows] = await db.query(sql, params);
    return rows;
  },

  update: async (id, productData) => {
    await ensureCostPriceColumn();
    let { name, sku, category_id, supplier_id, stock_quantity, reorder_level, reorder, unit, price, cost_price, location_id, image_url, description, weight, weight_unit } = productData;
    const finalReorderLevel = reorder_level !== undefined ? Number(reorder_level) : (reorder !== undefined ? Number(reorder) : null);
    const finalWeight = weight !== undefined && weight !== '' && !isNaN(Number(weight)) ? Number(weight) : null;
    const finalWeightUnit = weight_unit || 'kg';

    if (category_id) {
      const [catRows] = await db.query('SELECT id FROM categories WHERE id = ?', [category_id]);
      if (catRows.length === 0) {
        const [anyCats] = await db.query('SELECT id FROM categories LIMIT 1');
        category_id = anyCats.length > 0 ? anyCats[0].id : null;
      }
    }

    if (supplier_id) {
      const [supRows] = await db.query('SELECT id FROM suppliers WHERE id = ?', [supplier_id]);
      if (supRows.length === 0) {
        supplier_id = null;
      }
    }

    let zone_location = null;
    if (location_id) {
      const location = await locationModel.getById(location_id);
      if (location && location.length > 0) {
        zone_location = location[0].location_code;
      } else {
        location_id = null;
      }
    }

    const sql = `UPDATE products SET 
      name = ?, sku = ?, category_id = ?, supplier_id = ?, stock_quantity = ?, 
      reorder_level = COALESCE(?, reorder_level),
      unit = ?, price = ?, cost_price = COALESCE(?, cost_price), zone_location = ?, location_id = ?, image_url = ?, description = ?,
      weight = ?, weight_unit = ?
    WHERE id = ?`;
    const [result] = await db.query(sql, [
      name,
      sku,
      category_id,
      supplier_id,
      stock_quantity || 0,
      finalReorderLevel,
      unit || 'pcs',
      price || 0,
      cost_price !== undefined ? cost_price : null,
      zone_location,
      location_id,
      image_url || null,
      description || null,
      finalWeight,
      finalWeightUnit,
      id,
    ]);
    return result;
  },

  // Update lokasi rak produk (Putaway)
  updateLocation: async (id, zone_location, location_id = null) => {
    let locId = location_id;
    let targetLoc = (zone_location || '').trim().toUpperCase();

    if (!locId && targetLoc) {
      // 1. Cek apakah targetLoc merupakan kode di storage_locations (layout 2D/3D)
      try {
        const [storageRows] = await db.query(
          `SELECT sl.location_code, z.name AS zone_name
           FROM storage_locations sl
           LEFT JOIN racks r ON sl.rack_id = r.id
           LEFT JOIN zones z ON r.zone_id = z.id
           WHERE UPPER(TRIM(sl.location_code)) = ? AND sl.retired_at IS NULL
           LIMIT 1`,
          [targetLoc]
        );
        if (storageRows.length > 0) {
          targetLoc = storageRows[0].location_code;
          const [locRows] = await db.query('SELECT id FROM locations WHERE location_code = ? LIMIT 1', [targetLoc]);
          if (locRows.length > 0) {
            locId = locRows[0].id;
          } else {
            const zoneName = storageRows[0].zone_name || (targetLoc.startsWith('B') ? 'Zone B' : targetLoc.startsWith('C') ? 'Zone C' : 'Zone A');
            const [insLoc] = await db.query('INSERT INTO locations (location_code, zone) VALUES (?, ?)', [targetLoc, zoneName]);
            locId = insLoc.insertId;
          }
        }
      } catch (_) {}

      // 2. Coba cocokkan langsung ke tabel locations (misal "A1")
      if (!locId) {
        let [locRows] = await db.query('SELECT id, location_code FROM locations WHERE location_code = ?', [targetLoc]);

        // 3. Jika belum ketemu, coba normalisasi format variasi: "RACK-A1", "A-01", "A-1" -> "A1"
        if (locRows.length === 0) {
          const cleanMatch = targetLoc.match(/([A-Z])-?0*(\d+)/i) || targetLoc.match(/([A-Z])(\d+)/i);
          if (cleanMatch) {
            const simplified = `${cleanMatch[1]}${cleanMatch[2]}`.toUpperCase();
            [locRows] = await db.query('SELECT id, location_code FROM locations WHERE location_code = ?', [simplified]);
          }
        }

        if (locRows.length > 0) {
          locId = locRows[0].id;
          targetLoc = locRows[0].location_code;
        } else {
          // 4. Jika lokasi belum ada di tabel locations, buatkan otomatis
          const zoneName = targetLoc.startsWith('B') ? 'Zone B' : targetLoc.startsWith('C') ? 'Zone C' : 'Zone A';
          const [insLoc] = await db.query('INSERT INTO locations (location_code, zone) VALUES (?, ?)', [targetLoc, zoneName]);
          locId = insLoc.insertId;
        }
      }
    }
    const sql = 'UPDATE products SET zone_location = ?, location_id = ? WHERE id = ?';
    const [result] = await db.query(sql, [targetLoc, locId, id]);
    return result;
  },

  // Khusus buat SKU IN/OUT — update stock_quantity doang
  updateStock: async (id, newQuantity) => {
    const sql = 'UPDATE products SET stock_quantity = ? WHERE id = ?';
    const [result] = await db.query(sql, [newQuantity, id]);
    return result;
  },

  remove: async (id, tenantId = null) => {
    if (tenantId) {
      const [result] = await db.query('DELETE FROM products WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      return result;
    }
    const sql = 'DELETE FROM products WHERE id = ?';
    const [result] = await db.query(sql, [id]);
    return result;
  },
};

module.exports = productModel;

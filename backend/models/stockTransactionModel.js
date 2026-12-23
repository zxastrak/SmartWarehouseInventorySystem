const db = require('../config/db');

let columnsReady = null;
async function ensureColumns() {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const [refCols] = await db.query("SHOW COLUMNS FROM stock_transactions LIKE 'reference'");
        if (refCols.length === 0) {
          await db.query('ALTER TABLE stock_transactions ADD COLUMN reference VARCHAR(100) NULL AFTER notes');
        }
        const [afterCols] = await db.query("SHOW COLUMNS FROM stock_transactions LIKE 'stock_after'");
        if (afterCols.length === 0) {
          await db.query('ALTER TABLE stock_transactions ADD COLUMN stock_after INT(11) NULL AFTER quantity');
        }
      } catch (err) {
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}

const BASE_SELECT = `
  SELECT st.*,
         p.name AS product_name,
         p.sku,
         u.name AS user_name,
         COALESCE(NULLIF(p.zone_location, ''), l.location_code) AS location_code
  FROM stock_transactions st
  LEFT JOIN products p ON st.product_id = p.id
  LEFT JOIN users u ON st.user_id = u.id
  LEFT JOIN locations l ON p.location_id = l.id
`;

const stockTransactionModel = {
  ensureColumns,

  getAll: async (tenantId = 1) => {
    await ensureColumns();
    const sql = `${BASE_SELECT} WHERE st.tenant_id = ? ORDER BY st.created_at DESC, st.id DESC`;
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getByProductId: async (product_id, tenantId = null) => {
    await ensureColumns();
    const sql = tenantId
      ? `${BASE_SELECT} WHERE st.product_id = ? AND st.tenant_id = ? ORDER BY st.created_at DESC, st.id DESC`
      : `${BASE_SELECT} WHERE st.product_id = ? ORDER BY st.created_at DESC, st.id DESC`;
    const [rows] = await db.query(sql, tenantId ? [product_id, tenantId] : [product_id]);
    return rows;
  },

  // Buat fitur "Riwayat Transaksi Harian Staf" (termasuk transaksi ACC yang ditugaskan ke staf)
  getByUserId: async (user_id) => {
    await ensureColumns();
    const [userRows] = await db.query('SELECT name FROM users WHERE id = ? LIMIT 1', [user_id]);
    const userName = userRows[0]?.name ? String(userRows[0].name).trim() : '';

    if (!userName) {
      const sql = `${BASE_SELECT} WHERE st.user_id = ? ORDER BY st.created_at DESC, st.id DESC`;
      const [rows] = await db.query(sql, [user_id]);
      return rows;
    }

    const sql = `
      ${BASE_SELECT}
      WHERE st.user_id = ?
         OR (st.reference IS NOT NULL AND st.reference IN (
              SELECT inbound_number FROM inbound_shipments WHERE LOWER(COALESCE(assigned_staff, '')) LIKE LOWER(?)
            ))
         OR (st.reference IS NOT NULL AND st.reference IN (
              SELECT outbound_number FROM outbound_shipments WHERE LOWER(COALESCE(assigned_staff, '')) LIKE LOWER(?)
            ))
      ORDER BY st.created_at DESC, st.id DESC
    `;
    const likePattern = `%${userName}%`;
    const [rows] = await db.query(sql, [user_id, likePattern, likePattern]);
    return rows;
  },

  // INTI-nya: catat transaksi + update stok, atomic (barengan)
  processStockMovement: async (transactionData) => {
    await ensureColumns();
    const { product_id, user_id, tenant_id = null, type, quantity, notes, reference = null } = transactionData;
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      // Lock baris produk ini biar nggak ke-race sama transaksi lain yang jalan bersamaan
      const [productRows] = await connection.query(
        'SELECT stock_quantity, tenant_id FROM products WHERE id = ? FOR UPDATE',
        [product_id]
      );

      if (productRows.length === 0) {
        throw new Error('Produk tidak ditemukan');
      }

      const resolvedTenantId = tenant_id || productRows[0].tenant_id || 1;
      const currentStock = Number(productRows[0].stock_quantity) || 0;

      if (type === 'out' && currentStock < quantity) {
        throw new Error(`Stok tidak cukup. Sisa stok: ${currentStock}, diminta: ${quantity}`);
      }

      const newStock = type === 'in' ? currentStock + quantity : currentStock - quantity;

      // 1. Insert record transaksi beserta saldo akhir & referensi
      const insertSql = 'INSERT INTO stock_transactions (tenant_id, product_id, user_id, type, quantity, stock_after, notes, reference) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
      const [result] = await connection.query(insertSql, [resolvedTenantId, product_id, user_id, type, quantity, newStock, notes, reference]);

      // 2. Update stok (nambah kalau 'in', kurang kalau 'out')
      await connection.query('UPDATE products SET stock_quantity = ? WHERE id = ?', [newStock, product_id]);

      await connection.commit();
      return { transactionId: result.insertId, newStock };

    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },
};

module.exports = stockTransactionModel;
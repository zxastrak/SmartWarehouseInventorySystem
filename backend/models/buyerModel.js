const db = require('../config/db');

const buyerModel = {
  create: async (buyerData) => {
    const { tenant_id = 1, name, contact_person, email, phone, address, buyer_type, status, notes } = buyerData;
    const sql = `
      INSERT INTO buyers (tenant_id, name, contact_person, email, phone, address, buyer_type, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const [result] = await db.query(sql, [
      tenant_id,
      name,
      contact_person || null,
      email || null,
      phone || null,
      address || null,
      buyer_type || 'Retail',
      status || 'Active',
      notes || null,
    ]);
    return result;
  },

  getAll: async (tenantId = 1) => {
    const sql = 'SELECT * FROM buyers WHERE tenant_id = ? ORDER BY id DESC';
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const sql = tenantId ? 'SELECT * FROM buyers WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM buyers WHERE id = ?';
    const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return rows;
  },

  update: async (id, buyerData, tenantId = null) => {
    const { name, contact_person, email, phone, address, buyer_type, status, notes } = buyerData;
    const sql = tenantId
      ? `UPDATE buyers SET name = ?, contact_person = ?, email = ?, phone = ?, address = ?, buyer_type = ?, status = ?, notes = ? WHERE id = ? AND tenant_id = ?`
      : `UPDATE buyers SET name = ?, contact_person = ?, email = ?, phone = ?, address = ?, buyer_type = ?, status = ?, notes = ? WHERE id = ?`;
    const params = [
      name,
      contact_person || null,
      email || null,
      phone || null,
      address || null,
      buyer_type || 'Retail',
      status || 'Active',
      notes || null,
      id,
    ];
    if (tenantId) params.push(tenantId);
    const [result] = await db.query(sql, params);
    return result;
  },

  remove: async (id, tenantId = null) => {
    const sql = tenantId ? 'DELETE FROM buyers WHERE id = ? AND tenant_id = ?' : 'DELETE FROM buyers WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return result;
  },
};

module.exports = buyerModel;

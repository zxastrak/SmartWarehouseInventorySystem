const db = require('../config/db');

const supplierModel = {
  create: async (supplierData) => {
    const { tenant_id = 1, name, contact_person, email, phone, address, bank_name, bank_account, bank_holder } = supplierData;
    const sql = 'INSERT INTO suppliers (tenant_id, name, contact_person, email, phone, address, bank_name, bank_account, bank_holder) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
    const [result] = await db.query(sql, [
      tenant_id,
      name,
      contact_person || null,
      email || null,
      phone || null,
      address || null,
      bank_name || null,
      bank_account || null,
      bank_holder || null,
    ]);
    return result;
  },

  getAll: async (tenantId = 1) => {
    const sql = 'SELECT * FROM suppliers WHERE tenant_id = ?';
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const sql = tenantId ? 'SELECT * FROM suppliers WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM suppliers WHERE id = ?';
    const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return rows;
  },

  update: async (id, supplierData, tenantId = null) => {
    const { name, contact_person, email, phone, address, bank_name, bank_account, bank_holder } = supplierData;
    const sql = tenantId
      ? 'UPDATE suppliers SET name = ?, contact_person = ?, email = ?, phone = ?, address = ?, bank_name = ?, bank_account = ?, bank_holder = ? WHERE id = ? AND tenant_id = ?'
      : 'UPDATE suppliers SET name = ?, contact_person = ?, email = ?, phone = ?, address = ?, bank_name = ?, bank_account = ?, bank_holder = ? WHERE id = ?';
    const params = [
      name,
      contact_person || null,
      email || null,
      phone || null,
      address || null,
      bank_name || null,
      bank_account || null,
      bank_holder || null,
      id,
    ];
    if (tenantId) params.push(tenantId);
    const [result] = await db.query(sql, params);
    return result;
  },

  remove: async (id, tenantId = null) => {
    const sql = tenantId ? 'DELETE FROM suppliers WHERE id = ? AND tenant_id = ?' : 'DELETE FROM suppliers WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return result;
  },
};

module.exports = supplierModel;
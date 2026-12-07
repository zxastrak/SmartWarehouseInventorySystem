const db = require('../config/db');

const buyerModel = {
  create: async (buyerData) => {
    const { name, contact_person, email, phone, address, buyer_type, status, notes } = buyerData;
    const sql = `
      INSERT INTO buyers (name, contact_person, email, phone, address, buyer_type, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const [result] = await db.query(sql, [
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

  getAll: async () => {
    const sql = 'SELECT * FROM buyers ORDER BY id DESC';
    const [rows] = await db.query(sql);
    return rows;
  },

  getById: async (id) => {
    const sql = 'SELECT * FROM buyers WHERE id = ?';
    const [rows] = await db.query(sql, [id]);
    return rows;
  },

  update: async (id, buyerData) => {
    const { name, contact_person, email, phone, address, buyer_type, status, notes } = buyerData;
    const sql = `
      UPDATE buyers
      SET name = ?, contact_person = ?, email = ?, phone = ?, address = ?, buyer_type = ?, status = ?, notes = ?
      WHERE id = ?
    `;
    const [result] = await db.query(sql, [
      name,
      contact_person || null,
      email || null,
      phone || null,
      address || null,
      buyer_type || 'Retail',
      status || 'Active',
      notes || null,
      id,
    ]);
    return result;
  },

  remove: async (id) => {
    const sql = 'DELETE FROM buyers WHERE id = ?';
    const [result] = await db.query(sql, [id]);
    return result;
  },
};

module.exports = buyerModel;

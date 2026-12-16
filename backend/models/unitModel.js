const db = require('../config/db');

const unitModel = {
  getAll: async (tenantId = 1) => {
    const sql = 'SELECT * FROM units WHERE tenant_id = ? ORDER BY id ASC';
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const sql = tenantId ? 'SELECT * FROM units WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM units WHERE id = ?';
    const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return rows[0] || null;
  },

  getByName: async (name, tenantId = 1) => {
    const sql = 'SELECT * FROM units WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1';
    const [rows] = await db.query(sql, [tenantId, name.trim()]);
    return rows[0] || null;
  },

  create: async ({ tenant_id = 1, name, label, description = '', default_weight_kg = null }) => {
    const cleanName = name.trim().toLowerCase();
    const cleanLabel = label ? label.trim() : cleanName;
    const cleanWeight = default_weight_kg ? Number(default_weight_kg) : null;
    const sql = `
      INSERT INTO units (tenant_id, name, label, description, default_weight_kg)
      VALUES (?, ?, ?, ?, ?)
    `;
    const [result] = await db.query(sql, [tenant_id, cleanName, cleanLabel, description.trim(), cleanWeight]);
    return result.insertId;
  },

  update: async (id, { name, label, description = '', default_weight_kg = null }) => {
    const cleanName = name.trim().toLowerCase();
    const cleanLabel = label ? label.trim() : cleanName;
    const cleanWeight = default_weight_kg ? Number(default_weight_kg) : null;
    const sql = `
      UPDATE units 
      SET name = ?, label = ?, description = ?, default_weight_kg = ?
      WHERE id = ?
    `;
    const [result] = await db.query(sql, [cleanName, cleanLabel, description.trim(), cleanWeight, id]);
    return result.affectedRows;
  },

  delete: async (id, tenantId = null) => {
    const sql = tenantId ? 'DELETE FROM units WHERE id = ? AND tenant_id = ?' : 'DELETE FROM units WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return result.affectedRows;
  },
};

module.exports = unitModel;

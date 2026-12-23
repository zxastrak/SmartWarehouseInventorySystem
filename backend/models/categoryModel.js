const db = require('../config/db');

const categoryModel = {
  create: async (categoryData) => {
    const { tenant_id = 1, name, description } = categoryData;
    const sql = 'INSERT INTO categories (tenant_id, name, description) VALUES (?, ?, ?)';
    const [result] = await db.query(sql, [tenant_id, name, description]);
    return result;
  },

  getAll: async (tenantId = 1) => {
    const sql = 'SELECT * FROM categories WHERE tenant_id = ?';
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const sql = tenantId ? 'SELECT * FROM categories WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM categories WHERE id = ?';
    const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return rows;
  },

  update: async (id, categoryData, tenantId = null) => {
    const { name, description } = categoryData;
    const sql = tenantId ? 'UPDATE categories SET name = ?, description = ? WHERE id = ? AND tenant_id = ?' : 'UPDATE categories SET name = ?, description = ? WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [name, description, id, tenantId] : [name, description, id]);
    return result;
  },

  remove: async (id, tenantId = null) => {
    const sql = tenantId ? 'DELETE FROM categories WHERE id = ? AND tenant_id = ?' : 'DELETE FROM categories WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return result;
  },
};

module.exports = categoryModel;
const db = require('../config/db');

const locationModel = {
  create: async (locationData) => {
    const { tenant_id = 1, location_code, zone } = locationData;
    const sql = 'INSERT INTO locations (tenant_id, location_code, zone) VALUES (?, ?, ?)';
    const [result] = await db.query(sql, [tenant_id, location_code, zone]);
    return result;
  },

  getAll: async (tenantId = 1) => {
    const sql = 'SELECT * FROM locations WHERE tenant_id = ?';
    const [rows] = await db.query(sql, [tenantId]);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const sql = tenantId ? 'SELECT * FROM locations WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM locations WHERE id = ?';
    const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return rows;
  },

  update: async (id, locationData, tenantId = null) => {
    const { location_code, zone } = locationData;
    const sql = tenantId ? 'UPDATE locations SET location_code = ?, zone = ? WHERE id = ? AND tenant_id = ?' : 'UPDATE locations SET location_code = ?, zone = ? WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [location_code, zone, id, tenantId] : [location_code, zone, id]);
    return result;
  },

  remove: async (id, tenantId = null) => {
    const sql = tenantId ? 'DELETE FROM locations WHERE id = ? AND tenant_id = ?' : 'DELETE FROM locations WHERE id = ?';
    const [result] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
    return result;
  },
};

module.exports = locationModel;
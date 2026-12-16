const db = require('../config/db');

const shiftModel = {
    create: async (shiftData) => {
        const { tenant_id = 1, user_id, shift_date, start_time, end_time } = shiftData;
        const sql = 'INSERT INTO shifts (tenant_id, user_id, shift_date, start_time, end_time) VALUES (?, ?, ?, ?, ?)';
        const [result] = await db.query(sql, [tenant_id, user_id, shift_date, start_time, end_time]);
        return result;
    },

    bulkCreate: async (items, tenantId = 1) => {
        if (!Array.isArray(items) || items.length === 0) return { affectedRows: 0, insertId: 0 };
        const values = items.map((s) => [s.tenant_id || tenantId, s.user_id, s.shift_date, s.start_time, s.end_time]);
        const sql = 'INSERT INTO shifts (tenant_id, user_id, shift_date, start_time, end_time) VALUES ?';
        const [result] = await db.query(sql, [values]);
        return result;
    },

    getAll: async (tenantId = 1) => {
        const sql = `
            SELECT s.*, u.name AS user_name, u.email AS user_email, u.role AS user_system_role
            FROM shifts s
            LEFT JOIN users u ON s.user_id = u.id
            WHERE s.tenant_id = ?
            ORDER BY s.shift_date DESC, s.start_time ASC
        `;
        const [rows] = await db.query(sql, [tenantId]);
        return rows;
    },

    getById: async (id, tenantId = null) => {
        const sql = tenantId ? 'SELECT * FROM shifts WHERE id = ? AND tenant_id = ?' : 'SELECT * FROM shifts WHERE id = ?';
        const [rows] = await db.query(sql, tenantId ? [id, tenantId] : [id]);
        return rows;
    },

    // Dipake buat jawab "siapa yang lagi shift hari ini" pas Staf login/transaksi
    getByUserAndDate: async (user_id, shift_date) => {
        const sql = `
            SELECT s.*, u.name AS user_name, u.email AS user_email, u.role AS user_system_role
            FROM shifts s
            LEFT JOIN users u ON s.user_id = u.id
            WHERE s.user_id = ? AND DATE(s.shift_date) = DATE(?)
            ORDER BY s.start_time ASC
        `;
        const [rows] = await db.query(sql, [user_id, shift_date]);
        return rows;
    },

    update: async (id, shiftData) => {
        const { user_id, shift_date, start_time, end_time } = shiftData;
        const sql = 'UPDATE shifts SET user_id = ?, shift_date = ?, start_time = ?, end_time = ? WHERE id = ?';
        const [result] = await db.query(sql, [user_id, shift_date, start_time, end_time, id]);
        return result;
    },

    remove: async (id) => {
        const sql = 'DELETE FROM shifts WHERE id = ?';
        const [result] = await db.query(sql, [id]);
        return result;
    },
};

module.exports = shiftModel;
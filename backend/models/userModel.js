const db = require('../config/db');

const SAFE_COLUMNS = 'id, name, email, phone, role, role_title, role_description, team, team_description, warehouse, photo, is_active, created_at, updated_at';

// Ensure team, role_description & team_description columns exist on startup (non-blocking)
db.query('ALTER TABLE users ADD COLUMN team VARCHAR(120) NULL').catch(() => {});
db.query('ALTER TABLE users ADD COLUMN role_description TEXT NULL').catch(() => {});
db.query('ALTER TABLE users ADD COLUMN team_description TEXT NULL').catch(() => {});
db.query('ALTER TABLE users ADD COLUMN phone VARCHAR(30) NULL').catch(() => {});

const UserModel = {
  create: async (userData) => {
    const { name, email, phone, password, role, role_title, warehouse } = userData;
    const sql = 'INSERT INTO users (name, email, phone, password, role, role_title, warehouse) VALUES (?, ?, ?, ?, ?, ?, ?)';
    const [result] = await db.query(sql, [
      name,
      email,
      phone || null,
      password,
      role || 'staf',
      role_title || 'Staf',
      warehouse || null,
    ]);
    return result;
  },

  findByEmail: async (email) => {
    const raw = String(email || '').trim().toLowerCase();
    const withCom = raw.endsWith('.com') ? raw : `${raw}.com`;
    const withoutCom = raw.replace(/\.com$/, '');
    const sql = 'SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(email) = ? OR LOWER(email) = ?';
    const [rows] = await db.query(sql, [raw, withCom, withoutCom]);
    return rows;
  },

  // Tidak mengambil kolom password
  findById: async (id) => {
    const sql = `SELECT ${SAFE_COLUMNS} FROM users WHERE id = ?`;
    const [rows] = await db.query(sql, [id]);
    return rows;
  },

  // Daftar akun (tanpa password), opsional difilter per role
  getAll: async (role) => {
    if (role) {
      const [rows] = await db.query(`SELECT ${SAFE_COLUMNS} FROM users WHERE role = ? ORDER BY id`, [role]);
      return rows;
    }
    const [rows] = await db.query(`SELECT ${SAFE_COLUMNS} FROM users ORDER BY id`);
    return rows;
  },

  updateName: async (id, name) => {
    const sql = 'UPDATE users SET name = ? WHERE id = ?';
    const [result] = await db.query(sql, [name, id]);
    return result;
  },

  update: async (id, userData) => {
    const fields = [];
    const values = [];

    if (userData.name !== undefined) {
      fields.push('name = ?');
      values.push(userData.name);
    }
    if (userData.email !== undefined) {
      fields.push('email = ?');
      values.push(userData.email);
    }
    if (userData.phone !== undefined) {
      fields.push('phone = ?');
      values.push(userData.phone);
    }
    if (userData.role_title !== undefined) {
      fields.push('role_title = ?');
      values.push(userData.role_title);
    }
    if (userData.role_description !== undefined) {
      fields.push('role_description = ?');
      values.push(userData.role_description);
    }
    if (userData.team !== undefined) {
      fields.push('team = ?');
      values.push(userData.team);
    }
    if (userData.team_description !== undefined) {
      fields.push('team_description = ?');
      values.push(userData.team_description);
    }
    if (userData.warehouse !== undefined) {
      fields.push('warehouse = ?');
      values.push(userData.warehouse);
    }
    if (userData.photo !== undefined) {
      fields.push('photo = ?');
      values.push(userData.photo);
    }

    if (fields.length === 0) return { affectedRows: 0 };

    values.push(id);
    const sql = `UPDATE users SET ${fields.join(', ')} WHERE id = ?`;
    const [result] = await db.query(sql, values);
    return result;
  },

  updateName: async (id, name) => {
    const sql = 'UPDATE users SET name = ? WHERE id = ?';
    const [result] = await db.query(sql, [name, id]);
    return result;
  },

  setActive: async (id, isActive) => {
    const sql = 'UPDATE users SET is_active = ? WHERE id = ?';
    const [result] = await db.query(sql, [isActive ? 1 : 0, id]);
    return result;
  },

  updatePassword: async (id, hashedPassword) => {
    const sql = 'UPDATE users SET password = ? WHERE id = ?';
    const [result] = await db.query(sql, [hashedPassword, id]);
    return result;
  },
};

module.exports = UserModel;

const db = require('../config/db');
const logAudit = require('../utils/audit');

let tablesReadyPromise = null;

async function ensureTables() {
  if (!tablesReadyPromise) {
    tablesReadyPromise = (async () => {
      await db.query(`
        CREATE TABLE IF NOT EXISTS staff_roles (
          id VARCHAR(64) PRIMARY KEY,
          name VARCHAR(100) NOT NULL UNIQUE,
          description TEXT,
          modules JSON NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);

      await db.query(`
        CREATE TABLE IF NOT EXISTS staff_teams (
          id VARCHAR(64) PRIMARY KEY,
          name VARCHAR(100) NOT NULL UNIQUE,
          description TEXT,
          member_ids JSON NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);

      await db.query(`
        CREATE TABLE IF NOT EXISTS shift_packages (
          id VARCHAR(64) PRIMARY KEY,
          name VARCHAR(100) NOT NULL,
          short_name VARCHAR(30) DEFAULT '',
          icon VARCHAR(30) DEFAULT '1',
          start_time VARCHAR(10) NOT NULL DEFAULT '07:00',
          end_time VARCHAR(10) NOT NULL DEFAULT '15:00',
          color VARCHAR(30) DEFAULT '#2e5b32',
          bg VARCHAR(30) DEFAULT NULL,
          border VARCHAR(30) DEFAULT NULL,
          description TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
    })().catch((err) => {
      tablesReadyPromise = null;
      throw err;
    });
  }
  return tablesReadyPromise;
}

function parseJsonField(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function mapRole(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    modules: parseJsonField(row.modules, []),
  };
}

function mapTeam(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    memberIds: parseJsonField(row.member_ids, []).map(Number),
  };
}

function mapPackage(row) {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name || '',
    icon: row.icon || '1',
    startTime: row.start_time || '07:00',
    endTime: row.end_time || '15:00',
    color: row.color || '#2e5b32',
    ...(row.bg ? { bg: row.bg } : {}),
    ...(row.border ? { border: row.border } : {}),
    description: row.description || '',
  };
}

// --- ROLES ---
exports.getRoles = async (req, res) => {
  try {
    await ensureTables();
    const tenantId = req.user?.tenant_id || 1;
    const [rows] = await db.query('SELECT * FROM staff_roles WHERE tenant_id = ? ORDER BY created_at ASC, id ASC', [tenantId]);
    res.json({ success: true, data: rows.map(mapRole) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.createRole = async (req, res) => {
  try {
    await ensureTables();
    const { id, name, description = '', modules = [] } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama role wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    const roleId = id || `role-${Date.now()}`;
    await db.query(
      'INSERT INTO staff_roles (id, tenant_id, name, description, modules) VALUES (?, ?, ?, ?, ?)',
      [roleId, tenantId, trimmed, String(description || ''), JSON.stringify(Array.isArray(modules) ? modules : [])]
    );
    const [rows] = await db.query('SELECT * FROM staff_roles WHERE id = ? AND tenant_id = ?', [roleId, tenantId]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_ROLE_CREATED',
      table_affected: 'staff_roles',
      record_id: null,
    }).catch(() => {});
    res.status(201).json({ success: true, data: mapRole(rows[0]) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Nama role sudah digunakan.' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateRole = async (req, res) => {
  try {
    await ensureTables();
    const { id } = req.params;
    const { name, description = '', modules = [] } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama role wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    await db.query(
      'UPDATE staff_roles SET name = ?, description = ?, modules = ? WHERE id = ? AND tenant_id = ?',
      [trimmed, String(description || ''), JSON.stringify(Array.isArray(modules) ? modules : []), id, tenantId]
    );
    const [rows] = await db.query('SELECT * FROM staff_roles WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Role tidak ditemukan.' });
    }
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_ROLE_UPDATED',
      table_affected: 'staff_roles',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true, data: mapRole(rows[0]) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Nama role sudah digunakan.' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteRole = async (req, res) => {
  try {
    await ensureTables();
    await db.query('DELETE FROM staff_roles WHERE id = ? AND tenant_id = ?', [req.params.id, req.user?.tenant_id || 1]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_ROLE_DELETED',
      table_affected: 'staff_roles',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- TEAMS ---
exports.getTeams = async (req, res) => {
  try {
    await ensureTables();
    const tenantId = req.user?.tenant_id || 1;
    const [rows] = await db.query('SELECT * FROM staff_teams WHERE tenant_id = ? ORDER BY created_at ASC, id ASC', [tenantId]);
    res.json({ success: true, data: rows.map(mapTeam) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.createTeam = async (req, res) => {
  try {
    await ensureTables();
    const { id, name, description = '', memberIds = [] } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama tim wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    const teamId = id || `team-${Date.now()}`;
    const cleanIds = Array.isArray(memberIds) ? memberIds.map(Number).filter(Boolean) : [];
    await db.query(
      'INSERT INTO staff_teams (id, tenant_id, name, description, member_ids) VALUES (?, ?, ?, ?, ?)',
      [teamId, tenantId, trimmed, String(description || ''), JSON.stringify(cleanIds)]
    );
    const [rows] = await db.query('SELECT * FROM staff_teams WHERE id = ? AND tenant_id = ?', [teamId, tenantId]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_TEAM_CREATED',
      table_affected: 'staff_teams',
      record_id: null,
    }).catch(() => {});
    res.status(201).json({ success: true, data: mapTeam(rows[0]) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Nama tim sudah digunakan.' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateTeam = async (req, res) => {
  try {
    await ensureTables();
    const { id } = req.params;
    const { name, description = '', memberIds = [] } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama tim wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    const cleanIds = Array.isArray(memberIds) ? memberIds.map(Number).filter(Boolean) : [];
    await db.query(
      'UPDATE staff_teams SET name = ?, description = ?, member_ids = ? WHERE id = ? AND tenant_id = ?',
      [trimmed, String(description || ''), JSON.stringify(cleanIds), id, tenantId]
    );
    const [rows] = await db.query('SELECT * FROM staff_teams WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Tim tidak ditemukan.' });
    }
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_TEAM_UPDATED',
      table_affected: 'staff_teams',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true, data: mapTeam(rows[0]) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'Nama tim sudah digunakan.' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteTeam = async (req, res) => {
  try {
    await ensureTables();
    await db.query('DELETE FROM staff_teams WHERE id = ? AND tenant_id = ?', [req.params.id, req.user?.tenant_id || 1]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'STAFF_TEAM_DELETED',
      table_affected: 'staff_teams',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- SHIFT PACKAGES ---
exports.getShiftPackages = async (req, res) => {
  try {
    await ensureTables();
    const tenantId = req.user?.tenant_id || 1;
    const [rows] = await db.query('SELECT * FROM shift_packages WHERE tenant_id = ? ORDER BY created_at ASC, id ASC', [tenantId]);
    res.json({ success: true, data: rows.map(mapPackage) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.createShiftPackage = async (req, res) => {
  try {
    await ensureTables();
    const {
      id,
      name,
      shortName = '',
      icon = '1',
      startTime = '07:00',
      endTime = '15:00',
      color = '#2e5b32',
      bg = null,
      border = null,
      description = '',
    } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama paket shift wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    const pkgId = id || `pkg-${Date.now()}`;
    await db.query(
      `INSERT INTO shift_packages (id, tenant_id, name, short_name, icon, start_time, end_time, color, bg, border, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [pkgId, tenantId, trimmed, String(shortName || ''), String(icon || '1'), startTime, endTime, color, bg, border, String(description || '')]
    );
    const [rows] = await db.query('SELECT * FROM shift_packages WHERE id = ? AND tenant_id = ?', [pkgId, tenantId]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'SHIFT_PACKAGE_CREATED',
      table_affected: 'shift_packages',
      record_id: null,
    }).catch(() => {});
    res.status(201).json({ success: true, data: mapPackage(rows[0]) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateShiftPackage = async (req, res) => {
  try {
    await ensureTables();
    const { id } = req.params;
    const {
      name,
      shortName = '',
      icon = '1',
      startTime = '07:00',
      endTime = '15:00',
      color = '#2e5b32',
      bg = null,
      border = null,
      description = '',
    } = req.body;
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, message: 'Nama paket shift wajib diisi.' });
    }
    const tenantId = req.user?.tenant_id || 1;
    await db.query(
      `UPDATE shift_packages
       SET name = ?, short_name = ?, icon = ?, start_time = ?, end_time = ?, color = ?, bg = ?, border = ?, description = ?
       WHERE id = ? AND tenant_id = ?`,
      [trimmed, String(shortName || ''), String(icon || '1'), startTime, endTime, color, bg, border, String(description || ''), id, tenantId]
    );
    const [rows] = await db.query('SELECT * FROM shift_packages WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Paket shift tidak ditemukan.' });
    }
    await logAudit({
      user_id: req.user?.id || null,
      action: 'SHIFT_PACKAGE_UPDATED',
      table_affected: 'shift_packages',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true, data: mapPackage(rows[0]) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteShiftPackage = async (req, res) => {
  try {
    await ensureTables();
    await db.query('DELETE FROM shift_packages WHERE id = ? AND tenant_id = ?', [req.params.id, req.user?.tenant_id || 1]);
    await logAudit({
      user_id: req.user?.id || null,
      action: 'SHIFT_PACKAGE_DELETED',
      table_affected: 'shift_packages',
      record_id: null,
    }).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

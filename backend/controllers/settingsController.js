const db = require('../config/db');
const logAudit = require('../utils/audit');

let tableReady = null;
async function ensureTable() {
  if (!tableReady) {
    tableReady = db.query(`
      CREATE TABLE IF NOT EXISTS warehouse_settings (
        id INT(11) PRIMARY KEY DEFAULT 1,
        preferences_json LONGTEXT NOT NULL,
        updated_by INT(11) NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `).catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

const DEFAULT_PREFERENCES = {
  warehouse: {
    name: 'Main Warehouse',
    rackSort: 'asc',
    lowThreshold: 'reorder',
    predictionDays: 7,
    approvalRequired: true,
    allowPartial: true,
  },
  notifications: {
    enabled: true,
    inApp: true,
    email: true,
    critical: true,
    approvals: true,
    shipments: true,
    staff: false,
  },
  security: {
    twoStep: false,
    loginAlerts: true,
    idleMinutes: 30,
  },
  appearance: {
    theme: 'light',
    language: 'id-ID',
    timeZone: 'Asia/Jakarta',
    dateFormat: 'medium',
    numberLocale: 'id-ID',
  },
};

function mergePreferences(saved = {}) {
  return {
    warehouse: { ...DEFAULT_PREFERENCES.warehouse, ...(saved.warehouse || {}) },
    notifications: { ...DEFAULT_PREFERENCES.notifications, ...(saved.notifications || {}) },
    security: { ...DEFAULT_PREFERENCES.security, ...(saved.security || {}) },
    appearance: { ...DEFAULT_PREFERENCES.appearance, ...(saved.appearance || {}) },
  };
}

const settingsController = {
  get: async (req, res) => {
    try {
      await ensureTable();
      const tenantId = req.user?.tenant_id || 1;
      const [rows] = await db.query('SELECT preferences_json, updated_at FROM warehouse_settings WHERE tenant_id = ? LIMIT 1', [tenantId]);
      if (rows.length === 0) {
        return res.status(200).json({ success: true, preferences: DEFAULT_PREFERENCES, updatedAt: null });
      }
      let parsed = {};
      try {
        parsed = JSON.parse(rows[0].preferences_json);
      } catch (_) {}
      return res.status(200).json({
        success: true,
        preferences: mergePreferences(parsed),
        updatedAt: rows[0].updated_at || null,
      });
    } catch (err) {
      res.status(500).json({ success: false, message: 'Gagal memuat pengaturan gudang', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      await ensureTable();
      const tenantId = req.user?.tenant_id || 1;
      const [rows] = await db.query('SELECT preferences_json FROM warehouse_settings WHERE tenant_id = ? LIMIT 1', [tenantId]);
      let existing = {};
      if (rows.length > 0) {
        try {
          existing = JSON.parse(rows[0].preferences_json);
        } catch (_) {}
      }

      const incoming = req.body?.preferences || req.body || {};
      const nextPreferences = mergePreferences({
        warehouse: { ...(existing.warehouse || {}), ...(incoming.warehouse || {}) },
        notifications: { ...(existing.notifications || {}), ...(incoming.notifications || {}) },
        security: { ...(existing.security || {}), ...(incoming.security || {}) },
        appearance: { ...(existing.appearance || {}), ...(incoming.appearance || {}) },
      });

      await db.query(
        `INSERT INTO warehouse_settings (tenant_id, preferences_json, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE preferences_json = VALUES(preferences_json), updated_by = VALUES(updated_by)`,
        [tenantId, JSON.stringify(nextPreferences), req.user?.id || null]
      );

      await logAudit({
        user_id: req.user?.id || null,
        action: 'SETTINGS_UPDATED',
        table_affected: 'warehouse_settings',
        record_id: 1,
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'Pengaturan gudang berhasil disimpan',
        preferences: nextPreferences,
      });
    } catch (err) {
      res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan gudang', error: err.message });
    }
  },
};

module.exports = settingsController;

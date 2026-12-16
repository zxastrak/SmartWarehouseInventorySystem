const auditLogModel = require('../models/auditLogModel');
const db = require('../config/db');

const logAudit = async ({ user_id, tenant_id = null, action, table_affected = null, record_id = null }) => {
  try {
    let resolvedTenantId = tenant_id;
    if (!resolvedTenantId && user_id) {
      const [rows] = await db.query('SELECT tenant_id FROM users WHERE id = ? LIMIT 1', [user_id]);
      resolvedTenantId = rows[0]?.tenant_id || 1;
    }
    await auditLogModel.create({
      user_id,
      tenant_id: resolvedTenantId || 1,
      action,
      table_affected,
      record_id,
    });
  } catch (err) {
    // Kegagalan mencatat audit tidak boleh menggagalkan operasi utama
    console.error('Gagal mencatat audit log:', err.message);
  }
};

module.exports = logAudit;
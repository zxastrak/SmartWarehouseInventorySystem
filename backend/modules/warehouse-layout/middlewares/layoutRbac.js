/**
 * RBAC Guard & Request ID Middleware for Warehouse Layout
 */

const crypto = require('crypto');
const db = require('../../../config/db');

/**
 * Attaches requestId and standard response helper
 */
function attachLayoutContext(req, res, next) {
  req.requestId = req.headers['x-request-id'] || crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

/**
 * Checks permission based on user role
 * @param {'layout.view'|'layout.edit'|'location.configure'} permission
 */
function requirePermission(permission) {
  return async (req, res, next) => {
    const userRole = req.user?.role || 'staf';

    let allowed = false;
    if (permission === 'layout.view') {
      allowed = ['manager', 'staf'].includes(userRole);
    } else if (permission === 'layout.edit' || permission === 'location.configure') {
      allowed = userRole === 'manager';
    }

    if (!allowed) {
      return res.status(403).json({
        error: 'PERMISSION_DENIED',
        code: 'PERMISSION_DENIED',
        message: `Akses ditolak: Anda tidak memiliki izin '${permission}'`,
        requestId: req.requestId,
      });
    }

    // Granular Per-Warehouse Scope Guard (hanya gunakan :id jika rute benar-benar /warehouses/:id*)
    const isWarehouseRoute = typeof req.path === 'string' && req.path.startsWith('/warehouses/');
    const targetWhId = req.params?.warehouseId || (isWarehouseRoute ? req.params?.id : undefined);
    const assignedWhId = req.user?.assigned_warehouse_id || req.user?.warehouse_id;
    if (assignedWhId && targetWhId && String(assignedWhId) !== String(targetWhId) && userRole !== 'manager') {
      return res.status(403).json({
        error: 'WAREHOUSE_SCOPE_DENIED',
        code: 'WAREHOUSE_SCOPE_DENIED',
        message: `Akses ditolak: Anda tidak memiliki wewenang pada gudang ID ${targetWhId}`,
        requestId: req.requestId,
      });
    }

    if (targetWhId && req.user?.tenant_id) {
      try {
        const [whRows] = await db.query('SELECT tenant_id FROM warehouses WHERE id = ? LIMIT 1', [targetWhId]);
        if (whRows.length > 0 && Number(whRows[0].tenant_id) !== Number(req.user.tenant_id)) {
          return res.status(403).json({
            error: 'TENANT_SCOPE_DENIED',
            code: 'TENANT_SCOPE_DENIED',
            message: 'Akses ditolak: Gudang ini milik tenant lain.',
            requestId: req.requestId,
          });
        }
      } catch (_) {}
    }

    next();
  };
}

module.exports = {
  attachLayoutContext,
  requirePermission,
};

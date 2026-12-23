const db = require('../config/db');

const BASE_SELECT = `
  SELECT al.*, 
         u.name AS user_name, 
         u.email AS user_email, 
         u.role AS user_role,
         inb.inbound_number,
         inb.scanned_barcodes,
         inb.units AS inbound_units,
         inb.supplier_name AS inbound_supplier,
         outb.outbound_number,
         outb.destination AS outbound_destination,
         po.po_number,
         sup.name AS supplier_name,
         buy.name AS buyer_name,
         p.sku AS product_sku,
         p.name AS product_name
  FROM audit_logs al
  LEFT JOIN users u ON al.user_id = u.id
  LEFT JOIN inbound_shipments inb ON al.table_affected = 'inbound_shipments' AND al.record_id = inb.id
  LEFT JOIN outbound_shipments outb ON al.table_affected = 'outbound_shipments' AND al.record_id = outb.id
  LEFT JOIN purchase_orders po ON al.table_affected = 'purchase_orders' AND al.record_id = po.id
  LEFT JOIN suppliers sup ON al.table_affected = 'suppliers' AND al.record_id = sup.id
  LEFT JOIN buyers buy ON al.table_affected = 'buyers' AND al.record_id = buy.id
  LEFT JOIN products p ON al.table_affected = 'products' AND al.record_id = p.id
`;

const auditLogModel = {
  create: async (logData) => {
    const { user_id, tenant_id = 1, action, table_affected, record_id } = logData;
    const sql = 'INSERT INTO audit_logs (tenant_id, user_id, action, table_affected, record_id) VALUES (?, ?, ?, ?, ?)';
    const [result] = await db.query(sql, [tenant_id, user_id, action, table_affected, record_id]);
    return result;
  },

  queryLogs: async ({ tenant_id = null, user_id = null, action = null, limit = null, offset = null } = {}) => {
    const conditions = [];
    const params = [];

    if (tenant_id !== null && tenant_id !== undefined) {
      conditions.push('al.tenant_id = ?');
      params.push(Number(tenant_id));
    }

    if (user_id !== null && user_id !== undefined && String(user_id).trim() !== '') {
      conditions.push('al.user_id = ?');
      params.push(Number(user_id));
    }
    if (action !== null && action !== undefined && String(action).trim() !== '') {
      conditions.push('al.action = ?');
      params.push(String(action).trim());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let limitClause = '';
    if (limit !== null && limit !== undefined && Number(limit) > 0) {
      limitClause = ' LIMIT ? OFFSET ?';
      params.push(Number(limit), Math.max(0, Number(offset) || 0));
    }

    const sql = `${BASE_SELECT} ${whereClause} ORDER BY al.created_at DESC, al.id DESC${limitClause}`;
    const [rows] = await db.query(sql, params);
    return rows;
  },

  getAll: async () => auditLogModel.queryLogs(),

  getByUserId: async (user_id) => auditLogModel.queryLogs({ user_id }),

  getByAction: async (action) => auditLogModel.queryLogs({ action }),
};

module.exports = auditLogModel;
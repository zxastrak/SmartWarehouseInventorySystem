const db = require('../config/db');

/**
 * Deklarasi Gemini Function Calling (Tools) untuk membaca data live aplikasi SUSUNO (Read-Only, Maks 5 item)
 */
const AI_TOOL_DECLARATIONS = [
  {
    name: 'search_inventory',
    description:
      'Mencari data produk, jumlah stok, SKU, dan lokasi zona/rak di gudang (maksimal 5 item) berdasarkan kata kunci nama barang, SKU, atau zona.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Kata kunci nama produk, SKU, atau zona (kosongkan untuk ringkasan maksimal 5 produk).',
        },
      },
    },
  },
  {
    name: 'get_my_tasks',
    description:
      'Mengambil daftar tugas aktif staf maksimal 5 item (Tugas Anda dan Tugas yang Menanti) beserta statusnya.',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: {
          type: 'STRING',
          description: 'Filter status opsional (misal: pending, in_progress, completed).',
        },
      },
    },
  },
  {
    name: 'get_my_shift',
    description:
      'Mengambil informasi jadwal shift terdekat milik staf yang sedang login (maksimal 5 jadwal).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_shipments_status',
    description:
      'Mengambil ringkasan status pengiriman Inbound dan Outbound yang sedang aktif (maksimal 5 per kategori).',
    parameters: {
      type: 'OBJECT',
      properties: {
        type: {
          type: 'STRING',
          description: 'Pilih "inbound", "outbound", atau "all" (default: all).',
        },
      },
    },
  },
];

async function searchInventory(args = {}, user = {}) {
  const q = String(args.query || '').trim();
  const tenantId = user.tenant_id || null;

  let sql = `
    SELECT p.id, p.sku, p.name, p.stock_quantity, p.reorder_level, p.unit,
           p.zone_location, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (tenantId) {
    sql += ' AND (p.tenant_id = ? OR p.tenant_id IS NULL)';
    params.push(tenantId);
  }
  if (q) {
    sql += ' AND (p.name LIKE ? OR p.sku LIKE ? OR p.zone_location LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  sql += ' ORDER BY p.stock_quantity ASC LIMIT 5';
  const [rows] = await db.query(sql, params);
  return { count: rows.length, maxShown: 5, items: rows };
}

async function getMyTasks(args = {}, user = {}) {
  const userId = user.id;
  const tenantId = user.tenant_id || null;
  const statusFilter = String(args.status || '').trim();

  let sql = `
    SELECT t.id, t.title, t.description, t.status, t.current_assignee_id, t.created_at
    FROM tasks t
    WHERE (t.current_assignee_id = ? OR t.current_assignee_id IS NULL)
  `;
  const params = [userId];

  if (tenantId) {
    sql += ' AND (t.tenant_id = ? OR t.tenant_id IS NULL)';
    params.push(tenantId);
  }
  if (statusFilter) {
    sql += ' AND t.status = ?';
    params.push(statusFilter);
  } else {
    sql += " AND t.status != 'completed'";
  }

  sql += ' ORDER BY t.created_at DESC LIMIT 5';
  const [rows] = await db.query(sql, params);

  return {
    count: rows.length,
    maxShown: 5,
    tasks: rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      assignment: r.current_assignee_id === userId ? 'Tugas Anda' : 'Tugas yang Menanti',
      created_at: r.created_at,
    })),
  };
}

async function getMyShift(user = {}) {
  const userId = user.id;
  const tenantId = user.tenant_id || null;

  let sql = `
    SELECT id, shift_date, start_time, end_time
    FROM shifts
    WHERE user_id = ?
  `;
  const params = [userId];
  if (tenantId) {
    sql += ' AND (tenant_id = ? OR tenant_id IS NULL)';
    params.push(tenantId);
  }
  sql += ' ORDER BY shift_date DESC, start_time ASC LIMIT 5';

  const [rows] = await db.query(sql, params);
  return { count: rows.length, maxShown: 5, shifts: rows };
}

async function getShipmentsStatus(args = {}, user = {}) {
  const type = String(args.type || 'all').toLowerCase();
  const tenantId = user.tenant_id || null;
  const result = {};

  if (type === 'all' || type === 'inbound') {
    let sql = `
      SELECT id, inbound_number, po_number, supplier_name, scheduled_date, dock, status, units, items_count
      FROM inbound_shipments
      WHERE status NOT IN ('Completed', 'Cancelled')
    `;
    const params = [];
    if (tenantId) {
      sql += ' AND (tenant_id = ? OR tenant_id IS NULL)';
      params.push(tenantId);
    }
    sql += ' ORDER BY created_at DESC LIMIT 5';
    const [inboundRows] = await db.query(sql, params);
    result.inbound = inboundRows;
  }

  if (type === 'all' || type === 'outbound') {
    let sql = `
      SELECT id, outbound_number, outbound_type, destination, scheduled_date, dock, status, units, items_count, priority
      FROM outbound_shipments
      WHERE status NOT IN ('Shipped', 'Completed', 'Cancelled')
    `;
    const params = [];
    if (tenantId) {
      sql += ' AND (tenant_id = ? OR tenant_id IS NULL)';
      params.push(tenantId);
    }
    sql += ' ORDER BY created_at DESC LIMIT 5';
    const [outboundRows] = await db.query(sql, params);
    result.outbound = outboundRows;
  }

  return result;
}

/**
 * Eksekutor aman (read-only) untuk tool call dari Gemini
 */
async function executeAiTool(name, args = {}, user = {}) {
  try {
    switch (name) {
      case 'search_inventory':
        return await searchInventory(args, user);
      case 'get_my_tasks':
        return await getMyTasks(args, user);
      case 'get_my_shift':
        return await getMyShift(user);
      case 'get_shipments_status':
        return await getShipmentsStatus(args, user);
      default:
        return { error: `Tool '${name}' tidak dikenali.` };
    }
  } catch (err) {
    console.error(`[AIToolsService] Error menjalankan tool ${name}:`, err.message);
    return { error: `Gagal mengambil data (${err.message})` };
  }
}

module.exports = {
  AI_TOOL_DECLARATIONS,
  executeAiTool,
};

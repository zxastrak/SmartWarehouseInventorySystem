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
  {
    name: 'get_forecast_decisions',
    description:
      'Mengambil seluruh analitik halaman AI Insight untuk manajer: ringkasan eksekutif & akurasi prediksi, antrean keputusan, matriks restock per SKU/produk, anomali & pola musiman (payday/weekend, fast-moving, dead stock), anggaran & saran PO per supplier, kapasitas rak & beban dok, serta reliabilitas pemasok & top buyer (maksimal 5 item per kategori).',
    parameters: {
      type: 'OBJECT',
      properties: {
        horizon: {
          type: 'NUMBER',
          description: 'Horizon prediksi dalam hari: 7, 14, atau 30 (default: 14).',
        },
        section: {
          type: 'STRING',
          description:
            'Fokus bagian AI Insight: "all" (ringkasan lengkap), "summary", "matrix", "anomalies_seasonal", "procurement", "capacity", atau "partners" (default: "all").',
        },
        query: {
          type: 'STRING',
          description:
            'Opsional: filter nama produk, SKU, supplier, atau status kesehatan stok ("critical", "reorder_soon", "overstock", "healthy") pada Matriks Keputusan.',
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

async function getForecastDecisions(args = {}, user = {}) {
  const { computeForecastPayload } = require('../controllers/aiForecastController');
  const horizon = [7, 14, 30].includes(Number(args.horizon)) ? Number(args.horizon) : 14;
  const section = String(args.section || 'all').toLowerCase();
  const query = String(args.query || '').trim().toLowerCase();

  const payload = await computeForecastPayload({
    tenantId: user.tenant_id || 1,
    horizon,
    lookbackDays: 90,
  });
  if (!payload?.success) return { error: 'Data forecast belum tersedia.' };

  const mi = payload.managerInsights || {};
  const modeledMap = new Map((payload.modeledProducts || []).map((m) => [m.sku, m]));

  const mapMatrixRow = (r) => {
    const m = modeledMap.get(r.sku);
    return {
      sku: r.sku,
      name: r.name,
      abcClass: r.abcClass,
      supplierName: r.supplierName,
      currentStock: r.current,
      incomingQty: r.incomingQty,
      reservedQty: r.reservedQty,
      netStock: r.netStock,
      unit: r.unit,
      dailyUsage: r.dailyUsage,
      daysLeft: r.daysLeft,
      daysLeftP90: r.daysLeftP90,
      daysLeftP50: r.daysLeftP50,
      stockoutProbability: r.stockoutProbability,
      orderByDate: r.orderByDate,
      stockHealth: r.stockHealth,
      currentSafetyStock: r.reorder,
      recommendedSafetyStock: r.recommendedSafetyStock,
      recommendedOrderQty: r.recommendedOrderQty,
      serviceLevels: r.serviceLevels,
      estimatedCost: r.estimatedCost,
      peakTrigger: m?.peakTrigger || 'Stabil',
      confidence: m?.confidence ?? null,
    };
  };

  const allAlerts = mi.netStockAlerts || [];
  const filteredAlerts = query
    ? allAlerts.filter((r) =>
        `${r.name} ${r.sku} ${r.supplierName} ${r.stockHealth}`.toLowerCase().includes(query)
      )
    : allAlerts;

  const forecastDays = payload.demandTimeline?.forecastDays || [];
  const totalProjectedDemand = Math.round(forecastDays.reduce((s, d) => s + (Number(d.predicted) || 0), 0));
  const deadStockList = mi.demandAndBuyers?.deadStock || [];
  const deadStockTotalCapital = deadStockList.reduce((s, d) => s + (Number(d.lockedCapital) || 0), 0);

  const sections = {
    summary: {
      horizonDays: payload.horizon,
      modelEngine: payload.timesfmActive ? payload.modelId : 'Heuristik',
      timesfmActive: Boolean(payload.timesfmActive),
      accuracyTracking: {
        mode: mi.accuracyTracking?.mode || null,
        timesfmAccuracyPercent: mi.accuracyTracking?.realAccuracyPercent ?? null,
        baselineAccuracyPercent: mi.accuracyTracking?.baselineAccuracyPercent ?? null,
        accuracyLiftPercent: mi.accuracyTracking?.accuracyLiftPercent ?? null,
        intervalCoveragePercent: mi.accuracyTracking?.intervalCoveragePercent ?? null,
      },
      executiveSummary: payload.executiveSummary,
      totalProjectedDemand,
      kpiSummary: payload.summary || {},
      healthCounts: {
        critical: allAlerts.filter((r) => r.stockHealth === 'critical').length,
        reorderSoon: allAlerts.filter((r) => r.stockHealth === 'reorder_soon').length,
        overstock: allAlerts.filter((r) => r.stockHealth === 'overstock').length,
        healthy: allAlerts.filter((r) => r.stockHealth === 'healthy').length,
      },
      urgentDecisions: (mi.decisionQueue || []).slice(0, 5).map((d) => ({
        severity: d.severity,
        category: d.category,
        title: d.title,
        reason: d.reason,
        action: d.actionLabel,
      })),
    },
    matrix: {
      totalMatched: filteredAlerts.length,
      items: filteredAlerts.slice(0, 5).map(mapMatrixRow),
    },
    anomalies_seasonal: {
      upcomingWeekendDays: mi.seasonalPatterns?.upcomingWeekendDays || 0,
      upcomingPaydayDays: mi.seasonalPatterns?.upcomingPaydayDays || 0,
      upcomingPrePaydayDays: mi.seasonalPatterns?.upcomingPrePaydayDays || 0,
      upcomingHolidayDays: mi.seasonalPatterns?.upcomingHolidayDays || 0,
      paydaySpikes: (mi.seasonalPatterns?.paydaySpikes || []).slice(0, 5),
      weekendSpikes: (mi.seasonalPatterns?.weekendSpikes || []).slice(0, 5),
      anomalies: (mi.anomalies || []).slice(0, 5),
      fastMoving: (mi.demandAndBuyers?.fastMoving || []).slice(0, 5),
      deadStockCount: deadStockList.length,
      deadStockTotalCapital,
      deadStock: deadStockList.slice(0, 5),
    },
    procurement: {
      totalRestockBudget: mi.procurement?.totalRestockBudget || 0,
      potentialRevenue: mi.procurement?.potentialRevenue || 0,
      totalOverstockCapital: mi.procurement?.totalOverstockCapital || 0,
      overstockCount: mi.procurement?.overstockCount || 0,
      itemsNeedingBudget: mi.procurement?.itemsNeedingBudget || 0,
      openPoCount: mi.procurement?.openPoCount || 0,
      openPoTotal: mi.procurement?.openPoTotal || 0,
      poSuggestionsBySupplier: (mi.procurement?.poSuggestionsBySupplier || []).slice(0, 5).map((s) => ({
        supplierName: s.supplierName,
        leadTimeDays: s.leadTimeDays,
        totalCost: s.totalCost,
        urgentCount: s.urgentCount,
        itemsCount: (s.items || []).length,
        topItems: (s.items || []).slice(0, 3),
      })),
    },
    capacity: {
      rakCapacity: mi.capacity || {},
      dockWorkload: {
        avgStaffMinutesPerShipment: mi.workload?.avgStaffMinutesPerShipment ?? null,
        scheduledDockUnits: mi.workload?.scheduledDockUnits || 0,
        activeShiftsCount: mi.workload?.activeShiftsCount || 0,
        dockBreakdown: (mi.workload?.dockBreakdown || []).slice(0, 5),
      },
    },
    partners: {
      supplierReliability: (mi.supplierReliability || []).slice(0, 5),
      topBuyers: (mi.demandAndBuyers?.topBuyers || []).slice(0, 5),
    },
  };

  if (query) {
    return {
      horizonDays: payload.horizon,
      query,
      matrix: sections.matrix,
    };
  }

  if (section !== 'all' && sections[section]) {
    return {
      horizonDays: payload.horizon,
      section,
      ...sections[section],
    };
  }

  return {
    ...sections.summary,
    matrixTop5: sections.matrix.items,
    anomaliesAndSeasonal: sections.anomalies_seasonal,
    procurement: sections.procurement,
    capacityAndWorkload: sections.capacity,
    partners: sections.partners,
  };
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
      case 'get_forecast_decisions':
        return await getForecastDecisions(args, user);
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

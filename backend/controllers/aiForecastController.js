const db = require('../config/db');

const DEFAULT_FORECAST_URL = process.env.FORECAST_SERVICE_URL || 'http://127.0.0.1:8001';
const DEFAULT_LOOKBACK_DAYS = 90;
const DEFAULT_HORIZON = 14;

function buildDateKeys(days) {
  const keys = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    keys.push(`${yyyy}-${mm}-${dd}`);
  }
  return keys;
}

function estimateDaysLeftFromSeries(currentStock, dailySeries) {
  const stock = Number(currentStock) || 0;
  if (stock <= 0) return 0;
  if (!Array.isArray(dailySeries) || dailySeries.length === 0) return null;

  let remaining = stock;
  let totalDemand = 0;
  for (let i = 0; i < dailySeries.length; i++) {
    const d = Math.max(0, Number(dailySeries[i]) || 0);
    totalDemand += d;
    remaining -= d;
    if (remaining <= 0) return i + 1;
  }

  const avg = totalDemand / dailySeries.length;
  if (avg <= 0.01) return null;
  return dailySeries.length + Math.ceil(remaining / avg);
}

function computeQuantileConfidence(pointSeries, quantileMatrix) {
  if (!Array.isArray(pointSeries) || !Array.isArray(quantileMatrix) || quantileMatrix.length === 0) {
    return null;
  }
  let spreadSum = 0;
  let count = 0;
  for (let i = 0; i < Math.min(pointSeries.length, quantileMatrix.length); i++) {
    const row = quantileMatrix[i];
    if (!Array.isArray(row) || row.length < 3) continue;
    // TimesFM quantile output: index 0 is mean/median, 1..9 are q10..q90
    const qLow = Number(row[1]) || 0;
    const qHigh = Number(row[row.length - 1]) || 0;
    const center = Math.max(1, Math.abs(Number(pointSeries[i]) || 0));
    const relSpread = Math.max(0, qHigh - qLow) / center;
    spreadSum += relSpread;
    count++;
  }
  if (count === 0) return null;
  const avgSpread = spreadSum / count;
  const score = Math.round(Math.max(55, Math.min(98, 100 - avgSpread * 22)));
  return score;
}

function computeBacktestConfidence(history) {
  if (!Array.isArray(history) || history.length < 10) return 76;
  const recent = history.slice(-7);
  const prior = history.slice(0, -7);
  const priorAvg = prior.reduce((s, v) => s + v, 0) / Math.max(1, prior.length);
  const sumActual = recent.reduce((s, v) => s + v, 0);
  if (sumActual <= 0 && priorAvg <= 0) return 75;
  const absErr = recent.reduce((s, v) => s + Math.abs(v - priorAvg), 0);
  const wape = absErr / Math.max(1, sumActual, priorAvg * recent.length);
  return Math.round(Math.max(58, Math.min(94, 100 - wape * 45)));
}

const FIXED_HOLIDAYS_MMDD = new Set([
  '01-01', // Tahun Baru
  '05-01', // Hari Buruh
  '06-01', // Hari Lahir Pancasila
  '08-17', // HUT RI
  '12-25', // Hari Raya Natal
]);

function getCalendarFlags(dateInput) {
  const dt = typeof dateInput === 'string' ? new Date(`${dateInput}T00:00:00`) : new Date(dateInput);
  const dow = dt.getDay();
  const dom = dt.getDate();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dom).padStart(2, '0');
  const mmdd = `${mm}-${dd}`;

  const isWeekend = dow === 0 || dow === 6;
  // Payday utama Indonesia: tgl 25-5 (gelombang akhir/awal bulan) dan tgl 10-12 (gelombang tgl 10)
  const isPayday = dom >= 25 || dom <= 5 || (dom >= 10 && dom <= 12);
  // Pra-Payday (H-3 sebelum tgl 10 dan tgl 25): lonjakan wajar karena supplier/pembeli menyiapkan stok
  const isPrePayday = (dom >= 7 && dom <= 9) || (dom >= 22 && dom <= 24);
  // Libur panjang: libur nasional tetap, periode Natal (24-27 Des), Tahun Baru (30 Des-2 Jan), atau Jumat/Senin kejepit
  const isLongHoliday =
    FIXED_HOLIDAYS_MMDD.has(mmdd) ||
    (mm === '12' && dom >= 24 && dom <= 27) ||
    (mm === '12' && dom >= 30) ||
    (mm === '01' && dom <= 2);

  let seasonContext = null;
  if (isLongHoliday) {
    seasonContext = 'Libur Panjang / Hari Raya';
  } else if (isPayday) {
    seasonContext = dom >= 10 && dom <= 12 ? 'Periode Payday (Tgl 10)' : 'Periode Payday (Tgl 25–5)';
  } else if (isPrePayday) {
    seasonContext = dom >= 7 && dom <= 9 ? 'Pra-Payday (Mendekati Tgl 10)' : 'Pra-Payday (Mendekati Tgl 25)';
  } else if (isWeekend) {
    seasonContext = 'Akhir Pekan';
  }

  return { isWeekend, isPayday, isPrePayday, isLongHoliday, seasonContext };
}

function detectAnomalies(dateKeys, rawHistory, sku, name) {
  const nonZero = rawHistory.filter((v) => v > 0);
  if (nonZero.length < 7) return [];
  const mean = nonZero.reduce((s, v) => s + v, 0) / nonZero.length;
  const variance = nonZero.reduce((s, v) => s + (v - mean) ** 2, 0) / nonZero.length;
  const std = Math.sqrt(variance);
  if (std <= 0.5) return [];
  const found = [];
  for (let i = Math.max(0, rawHistory.length - 14); i < rawHistory.length; i++) {
    const val = rawHistory[i];
    const z = (val - mean) / std;
    if (z >= 1.9 && val > mean * 1.4) {
      const flags = getCalendarFlags(dateKeys[i]);
      found.push({
        sku,
        name,
        date: dateKeys[i],
        actual: val,
        normalAvg: Number(mean.toFixed(1)),
        zScore: Number(z.toFixed(2)),
        seasonContext: flags.seasonContext,
      });
    }
  }
  return found;
}

async function callTimesFMService(itemsPayload, horizon) {
  const endpoint = `${DEFAULT_FORECAST_URL.replace(/\/+$/, '')}/forecast`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ horizon, items: itemsPayload }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`TimesFM HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  return response.json();
}

exports.getForecast = async (req, res) => {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const horizon = Math.max(1, Math.min(60, Number(req.query.horizon) || DEFAULT_HORIZON));
    const lookbackDays = Math.max(7, Math.min(90, Number(req.query.lookback) || DEFAULT_LOOKBACK_DAYS));

    const [products] = await db.query(
      `SELECT p.id, p.sku, p.name, p.product_type, p.stock_quantity, p.reorder_level, p.zone_location,
              p.cost_price, p.price, p.unit, p.supplier_id, p.created_at,
              c.name AS category_name, s.name AS supplier_name, s.lead_time_days
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN suppliers s ON p.supplier_id = s.id
       WHERE p.tenant_id = ?
       ORDER BY p.name ASC`,
      [tenantId]
    );

    const [txRows] = await db.query(
      `SELECT product_id, DATE_FORMAT(created_at, '%Y-%m-%d') AS tx_date, SUM(quantity) AS total_out
       FROM stock_transactions
       WHERE tenant_id = ? AND type = 'out' AND quantity > 0 AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY product_id, DATE_FORMAT(created_at, '%Y-%m-%d')`,
      [tenantId, lookbackDays]
    );

    const dateKeys = buildDateKeys(lookbackDays);
    const txByProduct = new Map();
    for (const row of txRows) {
      if (!txByProduct.has(row.product_id)) txByProduct.set(row.product_id, new Map());
      txByProduct.get(row.product_id).set(row.tx_date, Number(row.total_out) || 0);
    }

    const seriesInputs = [];
    const historyBySku = new Map();
    const seasonalBySku = new Map();

    // Parse calendar attributes for each lookback dateKey
    const dateMeta = dateKeys.map((dk) => getCalendarFlags(dk));

    for (const prod of products) {
      const dateMap = txByProduct.get(prod.id);
      const rawHistory = dateKeys.map((dk) => (dateMap ? dateMap.get(dk) || 0 : 0));
      const totalOut = rawHistory.reduce((sum, v) => sum + v, 0);

      // Pangkas leading zeros sebelum tanggal dibuat/transaksi pertama agar produk baru
      // tidak dianggap memiliki demand nol kronis oleh TimesFM.
      const createdKey = prod.created_at ? new Date(prod.created_at).toISOString().slice(0, 10) : null;
      const firstTxIdx = rawHistory.findIndex((v) => v > 0);
      const createdIdx = createdKey ? dateKeys.findIndex((dk) => dk >= createdKey) : -1;
      const startIdx = firstTxIdx === -1
        ? 0
        : createdIdx >= 0
          ? Math.min(createdIdx, firstTxIdx)
          : firstTxIdx;
      const history = rawHistory.slice(startIdx);

      // Hitung pola musiman Weekend vs Weekday dan Payday (tgl 25-5) vs Reguler
      let wkSum = 0, wkCnt = 0, wdSum = 0, wdCnt = 0;
      let pdSum = 0, pdCnt = 0, rgSum = 0, rgCnt = 0;
      for (let i = startIdx; i < rawHistory.length; i++) {
        const val = rawHistory[i];
        if (dateMeta[i].isWeekend) { wkSum += val; wkCnt++; }
        else { wdSum += val; wdCnt++; }
        if (dateMeta[i].isPayday) { pdSum += val; pdCnt++; }
        else { rgSum += val; rgCnt++; }
      }
      const weekendAvg = wkCnt > 0 ? wkSum / wkCnt : 0;
      const weekdayAvg = wdCnt > 0 ? wdSum / wdCnt : 0;
      const paydayAvg = pdCnt > 0 ? pdSum / pdCnt : 0;
      const regularAvg = rgCnt > 0 ? rgSum / rgCnt : 0;

      const weekendLiftPercent = weekdayAvg > 0 ? Math.round(((weekendAvg - weekdayAvg) / weekdayAvg) * 100) : 0;
      const paydayLiftPercent = regularAvg > 0 ? Math.round(((paydayAvg - regularAvg) / regularAvg) * 100) : 0;
      const weekendRatio = weekdayAvg > 0 ? Math.max(0.8, Math.min(2.6, weekendAvg / weekdayAvg)) : 1;
      const paydayRatio = regularAvg > 0 ? Math.max(0.8, Math.min(2.6, paydayAvg / regularAvg)) : 1;

      seasonalBySku.set(prod.sku, {
        weekendAvg: Number(weekendAvg.toFixed(2)),
        weekdayAvg: Number(weekdayAvg.toFixed(2)),
        paydayAvg: Number(paydayAvg.toFixed(2)),
        regularAvg: Number(regularAvg.toFixed(2)),
        weekendLiftPercent,
        paydayLiftPercent,
        weekendRatio,
        paydayRatio,
      });

      historyBySku.set(prod.sku, history);
      if (totalOut > 0) {
        seriesInputs.push({ sku: prod.sku, history });
      }
    }

    let timesfmActive = false;
    let modelId = 'moving-average-fallback';
    let timesfmError = null;
    const forecastBySku = new Map();

    if (seriesInputs.length > 0) {
      try {
        const tfRes = await callTimesFMService(seriesInputs, horizon);
        if (Array.isArray(tfRes?.results)) {
          timesfmActive = true;
          modelId = tfRes.model_id || 'google/timesfm-2.5-200m-pytorch';
          for (const item of tfRes.results) {
            forecastBySku.set(item.sku, item);
          }
        }
      } catch (err) {
        timesfmError = err.message;
      }
    }

    const recentDates = dateKeys;
    const anomalies = [];
    const modeledProducts = products.map((prod) => {
      const current = Number(prod.stock_quantity) || 0;
      const reorder = Number(prod.reorder_level) || 15;
      const history = historyBySku.get(prod.sku) || [];
      const dateMap = txByProduct.get(prod.id);
      const rawHistory = dateKeys.map((dk) => (dateMap ? dateMap.get(dk) || 0 : 0));
      const recentHistory = recentDates.map((dk) => (dateMap ? dateMap.get(dk) || 0 : 0));
      anomalies.push(...detectAnomalies(dateKeys, rawHistory, prod.sku, prod.name));

      const sumOut = history.reduce((s, v) => s + v, 0);
      const activeWindowDays = Math.max(1, history.length);
      const fallbackDaily = sumOut > 0 ? Number((sumOut / activeWindowDays).toFixed(2)) : null;

      const tfItem = forecastBySku.get(prod.sku);
      const seasonal = seasonalBySku.get(prod.sku) || {
        weekendLiftPercent: 0,
        paydayLiftPercent: 0,
        weekendRatio: 1,
        paydayRatio: 1,
      };
      let pointForecast = null;
      let lowerBand = null;
      let upperBand = null;
      let dailyUsage = fallbackDaily;
      let confidence = null;

      if (tfItem && Array.isArray(tfItem.point_forecast)) {
        const todayMidnight = new Date();
        todayMidnight.setHours(0, 0, 0, 0);
        const calendarMultipliers = tfItem.point_forecast.map((_, idx) => {
          const futureDate = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
          const flags = getCalendarFlags(futureDate);
          let mult = 1;
          if (flags.isWeekend) mult *= 1 + (seasonal.weekendRatio - 1) * 0.5;
          if (flags.isPayday) mult *= 1 + (seasonal.paydayRatio - 1) * 0.65;
          else if (flags.isPrePayday) mult *= 1 + Math.max(0, seasonal.paydayRatio - 1) * 0.35;
          if (flags.isLongHoliday) mult *= 1.18;
          return Math.max(0.75, Math.min(2.6, mult));
        });

        pointForecast = tfItem.point_forecast.map((v, idx) =>
          Number((Math.max(0, Number(v) || 0) * calendarMultipliers[idx]).toFixed(2))
        );
        if (Array.isArray(tfItem.quantiles) && tfItem.quantiles.length === pointForecast.length) {
          lowerBand = tfItem.quantiles.map((q, idx) =>
            Number((Math.max(0, Number(q?.[1] ?? 0)) * calendarMultipliers[idx]).toFixed(2))
          );
          upperBand = tfItem.quantiles.map((q, idx) =>
            Number(
              Math.max(
                pointForecast[idx],
                Number(q?.[q.length - 1] ?? pointForecast[idx] * 1.2) * calendarMultipliers[idx]
              ).toFixed(2)
            )
          );
        } else {
          lowerBand = pointForecast.map((v) => Number((v * 0.78).toFixed(2)));
          upperBand = pointForecast.map((v) => Number((v * 1.22).toFixed(2)));
        }
        const avgPred = pointForecast.reduce((s, v) => s + v, 0) / Math.max(1, pointForecast.length);
        dailyUsage = Number(avgPred.toFixed(2));
        confidence = computeQuantileConfidence(pointForecast, tfItem.quantiles) ?? computeBacktestConfidence(history);
      } else if (fallbackDaily !== null) {
        const todayMidnight = new Date();
        todayMidnight.setHours(0, 0, 0, 0);
        pointForecast = Array.from({ length: horizon }, (_, idx) => {
          const futureDate = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
          const flags = getCalendarFlags(futureDate);
          let mult = 1;
          if (flags.isWeekend) mult *= seasonal.weekendRatio;
          if (flags.isPayday) mult *= seasonal.paydayRatio;
          else if (flags.isPrePayday) mult *= Math.max(1, (seasonal.paydayRatio + 1) / 2);
          if (flags.isLongHoliday) mult *= 1.18;
          return Number((fallbackDaily * mult).toFixed(2));
        });
        lowerBand = pointForecast.map((v) => Number((v * 0.78).toFixed(2)));
        upperBand = pointForecast.map((v) => Number((v * 1.22).toFixed(2)));
        const avgPred = pointForecast.reduce((s, v) => s + v, 0) / Math.max(1, pointForecast.length);
        dailyUsage = Number(avgPred.toFixed(2));
        confidence = computeBacktestConfidence(history);
      }

      const daysLeft = pointForecast
        ? estimateDaysLeftFromSeries(current, pointForecast)
        : current === 0
          ? 0
          : null;

      const kind = current <= 0 || current < reorder ? 'restock' : 'reorder';
      const peakTrigger =
        seasonal.paydayLiftPercent >= 20 && seasonal.paydayLiftPercent >= seasonal.weekendLiftPercent
          ? `Payday +${seasonal.paydayLiftPercent}%`
          : seasonal.weekendLiftPercent >= 20
            ? `Weekend +${seasonal.weekendLiftPercent}%`
            : 'Stabil';

      return {
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        unit: prod.unit || 'pcs',
        category: prod.product_type || prod.category_name || 'General',
        rack: prod.zone_location || 'Unassigned',
        supplierId: prod.supplier_id || null,
        supplierName: prod.supplier_name || '-',
        leadTimeDays: Number(prod.lead_time_days) || 3,
        costPrice: Number(prod.cost_price) || 0,
        sellPrice: Number(prod.price) || 0,
        totalOut90d: sumOut,
        current,
        reorder,
        dailyUsage,
        daysLeft,
        gap: Math.max(0, reorder - current),
        kind,
        confidence,
        pointForecast,
        lowerBand,
        upperBand,
        recentHistory,
        weekendLiftPercent: seasonal.weekendLiftPercent,
        paydayLiftPercent: seasonal.paydayLiftPercent,
        peakTrigger,
      };
    });

    // Hitung klasifikasi ABC berdasarkan nilai perputaran keluar (totalOut90d * max(sellPrice, costPrice))
    const totalTurnoverValue = modeledProducts.reduce(
      (s, p) => s + p.totalOut90d * Math.max(p.sellPrice, p.costPrice, 1),
      0
    );
    const rankedForAbc = [...modeledProducts].sort(
      (a, b) =>
        b.totalOut90d * Math.max(b.sellPrice, b.costPrice, 1) -
        a.totalOut90d * Math.max(a.sellPrice, a.costPrice, 1)
    );
    let cumShare = 0;
    const abcBySku = new Map();
    for (const p of rankedForAbc) {
      const val = p.totalOut90d * Math.max(p.sellPrice, p.costPrice, 1);
      const share = totalTurnoverValue > 0 ? val / totalTurnoverValue : 0;
      const cls = cumShare < 0.78 ? 'A' : cumShare < 0.95 ? 'B' : 'C';
      abcBySku.set(p.sku, cls);
      cumShare += share;
    }
    for (const p of modeledProducts) {
      p.abcClass = abcBySku.get(p.sku) || 'C';
    }

    const modeled = modeledProducts.filter((p) => p.pointForecast && p.dailyUsage > 0);
    const forecast = Array.from({ length: horizon + 1 }, (_, day) => {
      if (day === 0) {
        const nowOut = modeled.filter((p) => p.current <= 0).length;
        return { day: 0, stockouts: nowOut, percent: modeled.length ? (nowOut / modeled.length) * 100 : 0 };
      }
      const stockouts = modeled.filter((p) => {
        const cumDemand = (p.pointForecast || []).slice(0, day).reduce((s, v) => s + v, 0);
        return p.current - cumDemand <= 0;
      }).length;
      return {
        day,
        stockouts,
        percent: modeled.length ? Number(((stockouts / modeled.length) * 100).toFixed(1)) : 0,
      };
    });

    const atRisk = modeledProducts
      .filter((p) => p.current < p.reorder || (p.daysLeft !== null && p.daysLeft <= horizon))
      .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.current - b.current);

    const confScores = modeledProducts.map((p) => p.confidence).filter((v) => typeof v === 'number');
    const avgConfidence = confScores.length
      ? Math.round(confScores.reduce((s, v) => s + v, 0) / confScores.length)
      : null;

    // --- 6 Modul Analitik & Forecasting Tambahan untuk Manajer ---
    const [
      [inbOpenRows],
      [outOpenRows],
      [poOpenSummary],
      [slotSummary],
      [supplierPerfRows],
      [buyerOrderRows],
      [dockLoadRows],
      [staffSpeedRows],
      [shiftRows],
    ] = await Promise.all([
      db.query(
        `SELECT isi.product_id, SUM(GREATEST(0, COALESCE(isi.ordered_qty, 0) - COALESCE(isi.accepted_qty, 0))) AS qty
         FROM inbound_shipment_items isi
         JOIN inbound_shipments i ON i.id = isi.inbound_shipment_id
         WHERE i.tenant_id = ? AND i.status IN ('Order', 'Scheduled', 'Arrived', 'Inspect', 'Inspecting', 'Inspected', 'Review')
         GROUP BY isi.product_id`,
        [tenantId]
      ).catch(() => [[]]),
      db.query(
        `SELECT osi.product_id, SUM(COALESCE(osi.ordered_qty, osi.quantity, 0)) AS qty
         FROM outbound_shipment_items osi
         JOIN outbound_shipments o ON o.id = osi.outbound_shipment_id
         WHERE o.tenant_id = ? AND o.status IN ('Scheduled', 'Picking', 'Arrived', 'Inspecting', 'Ready to Ship', 'Inspected')
         GROUP BY osi.product_id`,
        [tenantId]
      ).catch(() => [[]]),
      db.query(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total_amt
         FROM purchase_orders
         WHERE tenant_id = ? AND status IN ('pending', 'approved')`,
        [tenantId]
      ).catch(() => [[{ cnt: 0, total_amt: 0 }]]),
      db.query(
        `SELECT COUNT(*) AS total_slots,
                SUM(CASE WHEN EXISTS (SELECT 1 FROM inventory_balances ib WHERE ib.location_id = sl.id AND ib.quantity > 0) THEN 1 ELSE 0 END) AS used_slots
         FROM storage_locations sl
         JOIN warehouses w ON w.id = sl.warehouse_id
         WHERE w.tenant_id = ? AND sl.retired_at IS NULL`,
        [tenantId]
      ).catch(() => [[{ total_slots: 0, used_slots: 0 }]]),
      db.query(
        `SELECT s.id, s.name, COALESCE(s.lead_time_days, 3) AS lead_time_days,
                COUNT(DISTINCT i.id) AS shipments_count,
                AVG(CASE WHEN i.arrived_at IS NOT NULL AND po.expected_date IS NOT NULL THEN DATEDIFF(DATE(i.arrived_at), po.expected_date) ELSE NULL END) AS avg_delay_days,
                COALESCE(SUM(isi.damaged_qty), 0) AS total_damaged,
                COALESCE(SUM(isi.ordered_qty), 0) AS total_ordered
         FROM suppliers s
         LEFT JOIN inbound_shipments i ON i.supplier_id = s.id AND i.tenant_id = ?
         LEFT JOIN purchase_orders po ON po.id = i.purchase_order_id
         LEFT JOIN inbound_shipment_items isi ON isi.inbound_shipment_id = i.id
         WHERE s.tenant_id = ?
         GROUP BY s.id, s.name, s.lead_time_days
         ORDER BY shipments_count DESC, s.name ASC`,
        [tenantId, tenantId]
      ).catch(() => [[]]),
      db.query(
        `SELECT o.destination, COUNT(*) AS order_count,
                COALESCE(SUM(o.units), 0) AS total_units,
                MAX(o.scheduled_date) AS last_order_date,
                MAX(b.buyer_type) AS buyer_type
         FROM outbound_shipments o
         LEFT JOIN buyers b ON b.tenant_id = o.tenant_id AND b.name = o.destination
         WHERE o.tenant_id = ?
         GROUP BY o.destination
         ORDER BY order_count DESC, total_units DESC
         LIMIT 6`,
        [tenantId]
      ).catch(() => [[]]),
      db.query(
        `SELECT dock, COUNT(*) AS shipment_count, COALESCE(SUM(units), 0) AS total_units
         FROM (
           SELECT COALESCE(dock, 'DOK-01') AS dock, COALESCE(units, 0) AS units
           FROM inbound_shipments WHERE tenant_id = ? AND status IN ('Scheduled', 'Arrived', 'Inspect', 'Inspecting', 'Inspected', 'Review')
           UNION ALL
           SELECT COALESCE(dock, 'DOK-01') AS dock, COALESCE(units, 0) AS units
           FROM outbound_shipments WHERE tenant_id = ? AND status IN ('Scheduled', 'Picking', 'Arrived', 'Inspecting')
         ) d
         GROUP BY dock
         ORDER BY total_units DESC`,
        [tenantId, tenantId]
      ).catch(() => [[]]),
      db.query(
        `SELECT AVG(TIMESTAMPDIFF(MINUTE, started_at, inspection_completed_at)) AS avg_mins
         FROM (
           SELECT started_at, inspection_completed_at FROM inbound_shipments
           WHERE tenant_id = ? AND started_at IS NOT NULL AND inspection_completed_at IS NOT NULL
           UNION ALL
           SELECT started_at, inspection_completed_at FROM outbound_shipments
           WHERE tenant_id = ? AND started_at IS NOT NULL AND inspection_completed_at IS NOT NULL
         ) t
         WHERE TIMESTAMPDIFF(MINUTE, started_at, inspection_completed_at) BETWEEN 1 AND 600`,
        [tenantId, tenantId]
      ).catch(() => [[{ avg_mins: null }]]),
      db.query(
        `SELECT COUNT(*) AS cnt FROM shifts WHERE tenant_id = ? AND shift_date = CURDATE()`,
        [tenantId]
      ).catch(() => [[{ cnt: 0 }]]),
    ]);

    const incomingMap = new Map(inbOpenRows.map((r) => [r.product_id, Number(r.qty) || 0]));
    const reservedMap = new Map(outOpenRows.map((r) => [r.product_id, Number(r.qty) || 0]));

    const todayForOrder = new Date();
    todayForOrder.setHours(0, 0, 0, 0);
    const addDaysIso = (days) => {
      const dt = new Date(todayForOrder.getTime() + Math.max(0, days) * 86400000);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    };

    const netStockAlerts = products
      .map((prod) => {
        const m = modeledProducts.find((mp) => mp.id === prod.id);
        const current = Number(prod.stock_quantity) || 0;
        const reorder = Number(prod.reorder_level) || 15;
        const incomingQty = incomingMap.get(prod.id) || 0;
        const reservedQty = reservedMap.get(prod.id) || 0;
        const netStock = current + incomingQty - reservedQty;
        const leadTimeDays = Number(prod.lead_time_days) || 3;
        const daily = m?.dailyUsage || 0;
        const recommendedSafetyStock = Math.max(reorder, Math.ceil(daily * (leadTimeDays + 5)));
        const horizonNeed = Math.ceil(daily * horizon);
        const targetStock = Math.max(recommendedSafetyStock, horizonNeed + Math.ceil(daily * leadTimeDays));
        const recommendedOrderQty = Math.max(0, targetStock - netStock);
        const costPrice = Number(prod.cost_price) || 0;
        const sellPrice = Number(prod.price) || 0;
        const daysLeft = m?.daysLeft ?? null;
        const effectiveDaysLeft = daily > 0 ? Math.max(0, Math.round(netStock / daily)) : daysLeft;
        const orderByDays = effectiveDaysLeft !== null ? Math.max(0, effectiveDaysLeft - leadTimeDays) : null;
        const orderByDate = orderByDays !== null && recommendedOrderQty > 0 ? addDaysIso(orderByDays) : null;
        const isCritical = netStock <= reorder || (effectiveDaysLeft !== null && effectiveDaysLeft <= leadTimeDays + 2);
        const isReorderSoon = !isCritical && recommendedOrderQty > 0 && effectiveDaysLeft !== null && effectiveDaysLeft <= horizon + leadTimeDays;
        const isOverstock = !isCritical && !isReorderSoon && effectiveDaysLeft !== null && effectiveDaysLeft > 45 && netStock > targetStock * 1.4;
        const stockHealth = isCritical ? 'critical' : isReorderSoon ? 'reorder_soon' : isOverstock ? 'overstock' : 'healthy';
        const overstockUnits = isOverstock ? Math.max(0, netStock - Math.ceil(daily * 45)) : 0;
        const overstockCapital = overstockUnits * costPrice;
        const orderNow = isCritical || isReorderSoon;

        if (m) {
          m.incomingQty = incomingQty;
          m.reservedQty = reservedQty;
          m.netStock = netStock;
          m.effectiveDaysLeft = effectiveDaysLeft;
          m.recommendedSafetyStock = recommendedSafetyStock;
          m.targetStock = targetStock;
          m.recommendedOrderQty = recommendedOrderQty;
          m.orderByDays = orderByDays;
          m.orderByDate = orderByDate;
          m.stockHealth = stockHealth;
          m.overstockUnits = overstockUnits;
          m.overstockCapital = overstockCapital;
          m.orderNow = orderNow;
          m.estimatedCost = recommendedOrderQty * costPrice;
          m.potentialRevenue = recommendedOrderQty * sellPrice;
        }

        return {
          id: prod.id,
          sku: prod.sku,
          name: prod.name,
          unit: prod.unit || 'pcs',
          abcClass: m?.abcClass || 'C',
          supplierId: prod.supplier_id || null,
          supplierName: prod.supplier_name || '-',
          leadTimeDays,
          costPrice,
          sellPrice,
          current,
          incomingQty,
          reservedQty,
          netStock,
          reorder,
          recommendedSafetyStock,
          dailyUsage: daily,
          daysLeft: effectiveDaysLeft,
          orderByDays,
          orderByDate,
          stockHealth,
          overstockUnits,
          overstockCapital,
          recommendedOrderQty,
          estimatedCost: recommendedOrderQty * costPrice,
          potentialRevenue: recommendedOrderQty * sellPrice,
          orderNow,
        };
      })
      .sort((a, b) => {
        const rank = { critical: 0, reorder_soon: 1, healthy: 2, overstock: 3 };
        return (rank[a.stockHealth] ?? 4) - (rank[b.stockHealth] ?? 4) || (a.daysLeft ?? 999) - (b.daysLeft ?? 999);
      });

    const totalRestockBudget = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).reduce((s, r) => s + r.estimatedCost, 0);
    const potentialRevenue = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).reduce((s, r) => s + r.potentialRevenue, 0);
    const itemsNeedingBudget = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).length;
    const totalOverstockCapital = netStockAlerts.reduce((s, r) => s + r.overstockCapital, 0);
    const overstockItems = netStockAlerts.filter((r) => r.stockHealth === 'overstock');

    // Kelompokkan saran PO per supplier untuk aksi 1-klik
    const poBySupplierMap = new Map();
    for (const row of netStockAlerts) {
      if (row.recommendedOrderQty <= 0 || !row.supplierName || row.supplierName === '-') continue;
      if (!poBySupplierMap.has(row.supplierName)) {
        poBySupplierMap.set(row.supplierName, {
          supplierName: row.supplierName,
          leadTimeDays: row.leadTimeDays,
          totalCost: 0,
          urgentCount: 0,
          items: [],
        });
      }
      const grp = poBySupplierMap.get(row.supplierName);
      grp.totalCost += row.estimatedCost;
      if (row.stockHealth === 'critical') grp.urgentCount++;
      grp.items.push({
        sku: row.sku,
        name: row.name,
        quantity: row.recommendedOrderQty,
        unitPrice: row.costPrice,
        unit: row.unit,
        stockHealth: row.stockHealth,
        orderByDate: row.orderByDate,
      });
    }
    const poSuggestionsBySupplier = Array.from(poBySupplierMap.values()).sort(
      (a, b) => b.urgentCount - a.urgentCount || b.totalCost - a.totalCost
    );

    const totalSlots = Number(slotSummary[0]?.total_slots) || 0;
    const rawUsedSlots = Number(slotSummary[0]?.used_slots) || 0;
    const fallbackUsedSlots = products.filter((p) => (Number(p.stock_quantity) || 0) > 0).reduce((s, p) => {
      const cnt = String(p.zone_location || '').split(',').map((x) => x.trim()).filter(Boolean).length;
      return s + Math.max(0, cnt);
    }, 0);
    const usedSlots = rawUsedSlots > 0 ? rawUsedSlots : Math.min(totalSlots, fallbackUsedSlots);
    const freeSlots = Math.max(0, totalSlots - usedSlots);
    const scheduledIncomingUnits = inbOpenRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
    const scheduledOutboundUnits = outOpenRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);

    const supplierReliability = supplierPerfRows.map((s) => {
      const ordered = Number(s.total_ordered) || 0;
      const damaged = Number(s.total_damaged) || 0;
      const defectRate = ordered > 0 ? Number(((damaged / ordered) * 100).toFixed(1)) : 0;
      const avgDelay = s.avg_delay_days != null ? Number(Number(s.avg_delay_days).toFixed(1)) : 0;
      const score = Math.max(50, Math.round(100 - Math.max(0, avgDelay) * 5 - defectRate * 2));
      return {
        supplierId: s.id,
        name: s.name,
        leadTimeDays: Number(s.lead_time_days) || 3,
        shipmentsCount: Number(s.shipments_count) || 0,
        avgDelayDays: avgDelay,
        defectRatePercent: defectRate,
        score,
      };
    });

    const modeledSkus = new Set(modeled.map((m) => m.sku));
    const deadStock = products
      .filter((p) => !modeledSkus.has(p.sku) && (Number(p.stock_quantity) || 0) > 0)
      .map((p) => ({
        sku: p.sku,
        name: p.name,
        stock: Number(p.stock_quantity) || 0,
        lockedCapital: (Number(p.stock_quantity) || 0) * (Number(p.cost_price) || 0),
      }));
    const fastMoving = [...modeled]
      .sort((a, b) => (b.dailyUsage || 0) - (a.dailyUsage || 0))
      .slice(0, 5)
      .map((m) => ({ sku: m.sku, name: m.name, dailyUsage: m.dailyUsage, current: m.current }));

    // Ringkasan tren musiman (Weekend, Payday, Pra-Payday, dan Libur Panjang dalam horizon)
    const todayBase = new Date();
    todayBase.setHours(0, 0, 0, 0);
    let upcomingWeekendDays = 0;
    let upcomingPaydayDays = 0;
    let upcomingPrePaydayDays = 0;
    let upcomingHolidayDays = 0;
    for (let i = 1; i <= horizon; i++) {
      const fd = new Date(todayBase.getTime() + i * 86400000);
      const flags = getCalendarFlags(fd);
      if (flags.isWeekend) upcomingWeekendDays++;
      if (flags.isPayday) upcomingPaydayDays++;
      if (flags.isPrePayday) upcomingPrePaydayDays++;
      if (flags.isLongHoliday) upcomingHolidayDays++;
    }

    const paydaySpikes = modeled
      .filter((m) => m.paydayLiftPercent >= 15)
      .sort((a, b) => b.paydayLiftPercent - a.paydayLiftPercent)
      .map((m) => ({
        sku: m.sku,
        name: m.name,
        liftPercent: m.paydayLiftPercent,
        current: m.current,
        dailyUsage: m.dailyUsage,
      }));

    const weekendSpikes = modeled
      .filter((m) => m.weekendLiftPercent >= 15)
      .sort((a, b) => b.weekendLiftPercent - a.weekendLiftPercent)
      .map((m) => ({
        sku: m.sku,
        name: m.name,
        liftPercent: m.weekendLiftPercent,
        current: m.current,
        dailyUsage: m.dailyUsage,
      }));

    const managerInsights = {
      netStockAlerts,
      seasonalPatterns: {
        upcomingWeekendDays,
        upcomingPaydayDays,
        upcomingPrePaydayDays,
        upcomingHolidayDays,
        paydaySpikes,
        weekendSpikes,
      },
      procurement: {
        totalRestockBudget,
        potentialRevenue,
        totalOverstockCapital,
        overstockCount: overstockItems.length,
        openPoCount: Number(poOpenSummary[0]?.cnt) || 0,
        openPoTotal: Number(poOpenSummary[0]?.total_amt) || 0,
        itemsNeedingBudget,
        poSuggestionsBySupplier,
      },
      capacity: {
        totalSlots,
        usedSlots,
        freeSlots,
        utilizationPercent: totalSlots > 0 ? Math.round((usedSlots / totalSlots) * 100) : 0,
        scheduledIncomingUnits,
        scheduledOutboundUnits,
        projectedNetUnitChange: scheduledIncomingUnits - scheduledOutboundUnits,
      },
      supplierReliability,
      demandAndBuyers: {
        deadStock,
        fastMoving,
        topBuyers: buyerOrderRows.map((b) => ({
          name: b.destination,
          buyerType: b.buyer_type || 'Customer',
          orderCount: Number(b.order_count) || 0,
          totalUnits: Number(b.total_units) || 0,
          lastOrderDate: b.last_order_date,
        })),
      },
      workload: {
        avgStaffMinutesPerShipment: staffSpeedRows[0]?.avg_mins != null ? Math.round(Number(staffSpeedRows[0].avg_mins)) : null,
        scheduledDockUnits: scheduledIncomingUnits + scheduledOutboundUnits,
        dockBreakdown: dockLoadRows.map((d) => ({
          dock: d.dock,
          shipmentCount: Number(d.shipment_count) || 0,
          totalUnits: Number(d.total_units) || 0,
        })),
        activeShiftsCount: Number(shiftRows[0]?.cnt) || 0,
      },
      anomalies: anomalies.sort((a, b) => b.zScore - a.zScore).slice(0, 6),
    };

    // Susun Antrean Keputusan Manajer (terurut berdasarkan urgensi operasional & dampak finansial)
    const decisionQueue = [];
    for (const row of netStockAlerts) {
      if (row.stockHealth === 'critical' || row.stockHealth === 'reorder_soon') {
        const isCrit = row.stockHealth === 'critical';
        decisionQueue.push({
          id: `po-${row.sku}`,
          severity: isCrit ? 'critical' : 'warning',
          category: isCrit ? 'Wajib PO Segera' : 'Jadwalkan PO',
          sku: row.sku,
          title: `${row.name} (${row.sku})`,
          reason:
            row.daysLeft !== null
              ? `Stok bersih ${row.netStock} ${row.unit} habis dalam ${row.daysLeft} hari (lead time ${row.leadTimeDays}h). Pesan maks ${row.orderByDate || 'hari ini'}.`
              : `Stok bersih ${row.netStock} ${row.unit} di bawah batas aman (${row.recommendedSafetyStock}).`,
          actionLabel: `Buat PO +${row.recommendedOrderQty}`,
          actionType: 'create_po',
          poPrefill: {
            supplier: row.supplierName !== '-' ? row.supplierName : '',
            notes: `Auto-rekomendasi AI Forecast (${horizon}h): ${row.sku} (Kelas ${row.abcClass}, estimasi habis ${row.daysLeft ?? '-'} hari).`,
            products: [
              {
                sku: row.sku,
                name: row.name,
                quantity: row.recommendedOrderQty,
                unitPrice: row.costPrice,
                unit: row.unit,
              },
            ],
          },
        });
      }
    }
    for (const ov of overstockItems.slice(0, 3)) {
      decisionQueue.push({
        id: `over-${ov.sku}`,
        severity: 'info',
        category: 'Overstock / Modal Mengendap',
        sku: ov.sku,
        title: `${ov.name} (${ov.sku})`,
        reason: `Stok ${ov.netStock} ${ov.unit} cukup untuk ${ov.daysLeft} hari. Modal mengendap ~Rp ${Math.round(ov.overstockCapital).toLocaleString('id-ID')}; tunda PO baru.`,
        actionLabel: 'Cek Rak & Stok',
        actionType: 'inspect_inventory',
      });
    }
    for (const sup of supplierReliability.filter((s) => s.score < 85).slice(0, 2)) {
      decisionQueue.push({
        id: `sup-${sup.supplierId}`,
        severity: 'warning',
        category: 'Risiko Pemasok',
        sku: null,
        title: sup.name,
        reason: `Skor reliabilitas ${sup.score}/100 (rata-rata telat ${sup.avgDelayDays}h, defect ${sup.defectRatePercent}%). Pertimbangkan buffer stok.`,
        actionLabel: 'Evaluasi Pemasok',
        actionType: 'open_suppliers',
      });
    }
    managerInsights.decisionQueue = decisionQueue.slice(0, 12);

    // Build aggregate demand timeline (actual history up to lookbackDays + horizon forecast with P10-P90 band)
    const historyDays = recentDates.map((dk, idx) => ({
      date: dk,
      actual: modeled.reduce((sum, m) => sum + (Number(m.recentHistory?.[idx]) || 0), 0),
    }));
    const forecastDays = Array.from({ length: horizon }, (_, idx) => {
      const fd = new Date(todayBase.getTime() + (idx + 1) * 86400000);
      const yyyy = fd.getFullYear();
      const mm = String(fd.getMonth() + 1).padStart(2, '0');
      const dd = String(fd.getDate()).padStart(2, '0');
      const flags = getCalendarFlags(fd);
      return {
        date: `${yyyy}-${mm}-${dd}`,
        predicted: Number(modeled.reduce((sum, m) => sum + (Number(m.pointForecast?.[idx]) || 0), 0).toFixed(1)),
        lower: Number(modeled.reduce((sum, m) => sum + (Number(m.lowerBand?.[idx]) || 0), 0).toFixed(1)),
        upper: Number(modeled.reduce((sum, m) => sum + (Number(m.upperBand?.[idx]) || 0), 0).toFixed(1)),
        isWeekend: flags.isWeekend,
        isPayday: flags.isPayday,
        isPrePayday: flags.isPrePayday,
        isLongHoliday: flags.isLongHoliday,
        seasonContext: flags.seasonContext,
      };
    });

    const totalProjectedDemand = Math.round(forecastDays.reduce((s, d) => s + d.predicted, 0));
    const urgentOrderCount = netStockAlerts.filter((a) => a.orderNow).length;
    const executiveSummary =
      `Dalam ${horizon} hari ke depan, sistem memproyeksikan total permintaan keluar sekitar ${totalProjectedDemand.toLocaleString('id-ID')} unit ` +
      `(${upcomingWeekendDays} hari akhir pekan & ${upcomingPaydayDays} hari periode Payday). ` +
      (urgentOrderCount > 0 ? `${urgentOrderCount} SKU perlu segera dibuatkan PO restock. ` : 'Stok bersih mayoritas produk masih aman. ') +
      (anomalies.length > 0 ? `Terdeteksi ${anomalies.length} anomali lonjakan transaksi historis.` : '');

    res.status(200).json({
      success: true,
      timesfmActive,
      modelId,
      horizon,
      lookbackDays,
      fallbackReason: timesfmError,
      executiveSummary,
      demandTimeline: { historyDays, forecastDays },
      summary: {
        critical: atRisk.filter((p) => p.current === 0 || (p.daysLeft !== null && p.daysLeft <= 4)).length,
        atRiskCount: atRisk.length,
        actions: atRisk.length,
        modeledCount: modeled.length,
        forecastAccuracy: avgConfidence,
      },
      forecast,
      atRisk,
      modeledProducts: modeled,
      managerInsights,
    });
  } catch (err) {
    console.error('AI forecast error:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal menghitung forecast stok.',
      error: err.message,
    });
  }
};

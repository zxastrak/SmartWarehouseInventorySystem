const db = require('../config/db');

const DEFAULT_FORECAST_URL = process.env.FORECAST_SERVICE_URL || 'http://127.0.0.1:8001';
const DEFAULT_LOOKBACK_DAYS = 30;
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
              p.created_at, c.name AS category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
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

    const modeledProducts = products.map((prod) => {
      const current = Number(prod.stock_quantity) || 0;
      const reorder = Number(prod.reorder_level) || 15;
      const history = historyBySku.get(prod.sku) || [];
      const sumOut = history.reduce((s, v) => s + v, 0);
      const fallbackDaily = sumOut > 0 ? Number((sumOut / lookbackDays).toFixed(2)) : null;

      const tfItem = forecastBySku.get(prod.sku);
      let pointForecast = null;
      let dailyUsage = fallbackDaily;
      let confidence = null;

      if (tfItem && Array.isArray(tfItem.point_forecast)) {
        pointForecast = tfItem.point_forecast.map((v) => Math.max(0, Number(v) || 0));
        const avgPred = pointForecast.reduce((s, v) => s + v, 0) / Math.max(1, pointForecast.length);
        dailyUsage = Number(avgPred.toFixed(2));
        confidence = computeQuantileConfidence(pointForecast, tfItem.quantiles);
      } else if (fallbackDaily !== null) {
        pointForecast = Array.from({ length: horizon }, () => fallbackDaily);
      }

      const daysLeft = pointForecast
        ? estimateDaysLeftFromSeries(current, pointForecast)
        : current === 0
          ? 0
          : null;

      const kind = current <= 0 || current < reorder ? 'restock' : 'reorder';

      return {
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        category: prod.product_type || prod.category_name || 'General',
        rack: prod.zone_location || 'Unassigned',
        current,
        reorder,
        dailyUsage,
        daysLeft,
        gap: Math.max(0, reorder - current),
        kind,
        confidence,
        pointForecast,
      };
    });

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

    res.status(200).json({
      success: true,
      timesfmActive,
      modelId,
      horizon,
      lookbackDays,
      fallbackReason: timesfmError,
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

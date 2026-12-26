const db = require('../config/db');

const DEFAULT_FORECAST_URL = process.env.FORECAST_SERVICE_URL || 'http://127.0.0.1:8001';
const DEFAULT_LOOKBACK_DAYS = 90;
const DEFAULT_HORIZON = 14;
const MODEL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 menit untuk cache inferensi TimesFM

const modelInferenceCache = new Map();
const inFlightModelRuns = new Map();

let snapshotTableEnsured = false;
async function ensureForecastSnapshotTable() {
  if (snapshotTableEnsured) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ai_forecast_snapshots (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL,
        snapshot_date DATE NOT NULL,
        target_date DATE NOT NULL,
        predicted_units DECIMAL(12,2) NOT NULL,
        model_id VARCHAR(100) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_tenant_snap_target (tenant_id, snapshot_date, target_date),
        KEY idx_tenant_target (tenant_id, target_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    snapshotTableEnsured = true;
  } catch (err) {
    // Non-fatal: table creation may fail if DB user lacks DDL privileges
  }
}

function buildDateKeys(days) {
  const keys = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // Gunakan hari yang sudah selesai (hingga kemarin) agar hari berjalan yang belum selesai tidak terbaca sebagai demand 0
  for (let i = days; i >= 1; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    keys.push(`${yyyy}-${mm}-${dd}`);
  }
  return keys;
}

const FIXED_HOLIDAYS_MMDD = new Set([
  '01-01', // Tahun Baru
  '05-01', // Hari Buruh
  '06-01', // Hari Lahir Pancasila
  '08-17', // HUT RI
  '12-25', // Hari Raya Natal
]);

// Pengali hari libur & menjelang libur (pola gudang nyata: pra-libur NAIK karena restock buyer, hari-H libur TURUN karena operasional/ekspedisi libur)
const PRE_HOLIDAY_BOOST_BY_OFFSET = {
  1: 1.14, // H-1 libur (stok terakhir menjelang tutup)
  2: 1.20, // H-2 libur (puncak restock toko/buyer)
  3: 1.15, // H-3 libur
  4: 1.09, // H-4 libur
  5: 1.05, // H-5 libur
};
const PUBLIC_HOLIDAY_DIP_MULT = 0.35; // Hari-H tanggal merah operasional pengiriman turun drastis

function formatMmdd(dateObj) {
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function getCalendarFlags(dateInput) {
  const dt = typeof dateInput === 'string' ? new Date(`${dateInput}T00:00:00`) : new Date(dateInput);
  const dow = dt.getDay(); // 0=Minggu .. 6=Sabtu
  const dom = dt.getDate();
  const mmdd = formatMmdd(dt);

  const isSunday = dow === 0;
  const isSaturday = dow === 6;
  const isWeekend = isSunday || isSaturday;
  const isPayday = dom >= 25 || dom <= 5 || (dom >= 10 && dom <= 12);
  const isPrePayday = (dom >= 7 && dom <= 9) || (dom >= 22 && dom <= 24);
  const isHoliday = FIXED_HOLIDAYS_MMDD.has(mmdd);

  // Deteksi periode menjelang hari libur nasional (H-5 s.d. H-1 pada hari kerja/Sabtu, bukan Minggu/tanggal merah)
  let preHolidayDaysAway = null;
  if (!isHoliday && !isSunday) {
    for (let offset = 1; offset <= 5; offset++) {
      const probe = new Date(dt.getTime() + offset * 86400000);
      if (FIXED_HOLIDAYS_MMDD.has(formatMmdd(probe))) {
        preHolidayDaysAway = offset;
        break;
      }
    }
  }
  const isPreHoliday = preHolidayDaysAway !== null;
  const isLongHoliday = isHoliday;

  let holidayMult = 1;
  if (isHoliday) {
    holidayMult = PUBLIC_HOLIDAY_DIP_MULT;
  } else if (isPreHoliday) {
    holidayMult = PRE_HOLIDAY_BOOST_BY_OFFSET[preHolidayDaysAway] || 1.1;
  }

  let seasonContext = null;
  if (isHoliday) {
    seasonContext = 'Hari Libur Nasional';
  } else if (isPreHoliday) {
    seasonContext = `Menjelang Libur (H-${preHolidayDaysAway})`;
  } else if (isSunday) {
    seasonContext = 'Hari Minggu (Libur Mingguan)';
  } else if (isPayday) {
    seasonContext = dom >= 10 && dom <= 12 ? 'Periode Payday (Tgl 10)' : 'Periode Payday (Tgl 25–5)';
  } else if (isPrePayday) {
    seasonContext = dom >= 7 && dom <= 9 ? 'Pra-Payday (Mendekati Tgl 10)' : 'Pra-Payday (Mendekati Tgl 25)';
  } else if (isSaturday) {
    seasonContext = 'Akhir Pekan (Sabtu)';
  }

  return {
    dow,
    isSunday,
    isSaturday,
    isWeekend,
    isPayday,
    isPrePayday,
    isHoliday,
    isPreHoliday,
    preHolidayDaysAway,
    isLongHoliday,
    holidayMult,
    seasonContext,
  };
}

function computeNormalizedSeasonalProfile(rawHistory, dateMeta, startIdx = 0, endIdx = rawHistory.length) {
  const safeStart = Math.max(0, Math.min(startIdx, rawHistory.length));
  const safeEnd = Math.max(safeStart, Math.min(endIdx, rawHistory.length));
  const sliceLen = safeEnd - safeStart;

  const dowSums = [0, 0, 0, 0, 0, 0, 0];
  const dowCnts = [0, 0, 0, 0, 0, 0, 0];
  let totalSum = 0;
  let wkSum = 0, wkCnt = 0, wdSum = 0, wdCnt = 0;
  let pdSum = 0, pdCnt = 0, rgSum = 0, rgCnt = 0;

  for (let i = safeStart; i < safeEnd; i++) {
    const val = Number(rawHistory[i]) || 0;
    const meta = dateMeta[i];
    totalSum += val;
    if (meta) {
      const d = meta.dow ?? 0;
      dowSums[d] += val;
      dowCnts[d]++;
      if (meta.isWeekend) { wkSum += val; wkCnt++; }
      else { wdSum += val; wdCnt++; }
      if (meta.isPayday) { pdSum += val; pdCnt++; }
      else { rgSum += val; rgCnt++; }
    }
  }

  const overallAvg = sliceLen > 0 ? totalSum / sliceLen : 0;
  const weekendAvg = wkCnt > 0 ? wkSum / wkCnt : 0;
  const weekdayAvg = wdCnt > 0 ? wdSum / wdCnt : 0;
  const paydayAvg = pdCnt > 0 ? pdSum / pdCnt : 0;
  const regularAvg = rgCnt > 0 ? rgSum / rgCnt : 0;

  // Faktor per hari (0=Minggu..6=Sabtu) ternormalisasi terhadap overallAvg agar Minggu turun & Jumat/Sabtu naik sesuai histori nyata
  const dowFactors = dowSums.map((s, d) => {
    if (dowCnts[d] === 0 || overallAvg <= 0.01) return 1;
    const avgD = s / dowCnts[d];
    return Math.max(0.12, Math.min(1.85, avgD / overallAvg));
  });

  // Faktor Payday & Regular ternormalisasi terhadap overallAvg (menghindari double-counting saat dikali overallAvg!)
  const paydayFactor = overallAvg > 0.01 && pdCnt > 0 ? Math.max(0.85, Math.min(1.55, paydayAvg / overallAvg)) : 1;
  const regularFactor = overallAvg > 0.01 && rgCnt > 0 ? Math.max(0.65, Math.min(1.15, regularAvg / overallAvg)) : 1;
  const prePaydayFactor = (paydayFactor + regularFactor) / 2;

  const weekendLiftPercent = weekdayAvg > 0 ? Math.round(((weekendAvg - weekdayAvg) / weekdayAvg) * 100) : 0;
  const paydayLiftPercent = regularAvg > 0 ? Math.round(((paydayAvg - regularAvg) / regularAvg) * 100) : 0;
  const weekendRatio = weekdayAvg > 0 ? Math.max(0.75, Math.min(2.0, weekendAvg / weekdayAvg)) : 1;
  const paydayRatio = regularAvg > 0 ? Math.max(0.8, Math.min(2.0, paydayAvg / regularAvg)) : 1;

  return {
    overallAvg,
    dowFactors,
    paydayFactor,
    regularFactor,
    prePaydayFactor,
    weekendAvg: Number(weekendAvg.toFixed(2)),
    weekdayAvg: Number(weekdayAvg.toFixed(2)),
    paydayAvg: Number(paydayAvg.toFixed(2)),
    regularAvg: Number(regularAvg.toFixed(2)),
    weekendLiftPercent,
    paydayLiftPercent,
    weekendRatio,
    paydayRatio,
  };
}

function buildForecastWithFallback(tfItem, rawHistory, horizon, dateMeta, todayMidnight, startIdx = 0, endIdx = rawHistory.length) {
  const safeEnd = Math.max(startIdx, Math.min(endIdx, rawHistory.length));
  const history = rawHistory.slice(startIdx, safeEnd);
  const profile = computeNormalizedSeasonalProfile(rawHistory, dateMeta, startIdx, safeEnd);

  if (tfItem && Array.isArray(tfItem.point_forecast) && tfItem.point_forecast.length > 0) {
    // TimesFM sudah mempelajari pola mingguan bila histori >= 32 hari; cukup terapkan penyesuaian Hari Libur Nasional & Pra-Libur
    return tfItem.point_forecast.slice(0, horizon).map((v, idx) => {
      const fd = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
      const flags = getCalendarFlags(fd);
      let mult = flags.holidayMult;
      if (history.length < 32) {
        const dowM = profile.dowFactors[flags.dow] ?? 1;
        mult *= 1 + (dowM - 1) * 0.45;
        if (flags.isPayday) mult *= 1 + (profile.paydayFactor - 1) * 0.5;
      }
      return Number((Math.max(0, Number(v) || 0) * mult).toFixed(2));
    });
  }

  return Array.from({ length: horizon }, (_, idx) => {
    const fd = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
    const flags = getCalendarFlags(fd);
    const dowM = profile.dowFactors[flags.dow] ?? 1;
    const payM = flags.isPayday ? profile.paydayFactor : flags.isPrePayday ? profile.prePaydayFactor : profile.regularFactor;
    const mult = flags.isHoliday
      ? Math.min(flags.holidayMult, dowM) * (flags.isPayday ? Math.min(1.1, profile.paydayFactor) : 1)
      : dowM * payM * flags.holidayMult;
    return Number(Math.max(0, profile.overallAvg * mult).toFixed(2));
  });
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

function sumWindow(series, days) {
  if (!Array.isArray(series) || series.length === 0 || days <= 0) return 0;
  const full = Math.min(days, series.length);
  let total = 0;
  for (let i = 0; i < full; i++) {
    total += Math.max(0, Number(series[i]) || 0);
  }
  if (days > series.length) {
    const avg = total / series.length;
    total += avg * (days - series.length);
  }
  return total;
}

function computeHorizonQuantileNeed(quantiles, levelKey, days) {
  const w = Math.max(1, Number(days) || 1);
  const p50Sum = sumWindow(quantiles.p50, w);
  if (levelKey === 'p50') return p50Sum;
  const qSum = sumWindow(quantiles[levelKey] || quantiles.p50, w);
  // Skalakan deviasi kuantil dengan 1/sqrt(days) sesuai teori agregasi permintaan multi-hari (tidak menganggap puncak P90 terjadi setiap hari berturut-turut)
  return Math.max(0, p50Sum + (qSum - p50Sum) / Math.sqrt(w));
}

function computeStockoutProbability(netStock, leadDays, quantiles) {
  const stock = Number(netStock) || 0;
  if (stock <= 0) return 99;
  const windowDays = Math.max(1, Number(leadDays) || 3);
  const d10 = computeHorizonQuantileNeed(quantiles, 'p10', windowDays);
  const d20 = computeHorizonQuantileNeed(quantiles, 'p20', windowDays);
  const d50 = computeHorizonQuantileNeed(quantiles, 'p50', windowDays);
  const d80 = computeHorizonQuantileNeed(quantiles, 'p80', windowDays);
  const d90 = computeHorizonQuantileNeed(quantiles, 'p90', windowDays);

  if (d90 <= 0.1) return 2;

  // Probabilitas stok habis selama windowDays: P(Demand > netStock)
  const anchors = [
    [d10, 90],
    [d20, 80],
    [d50, 50],
    [d80, 20],
    [d90, 10],
  ];
  if (stock <= anchors[0][0]) {
    const extra = anchors[0][0] > 0 ? Math.min(9, Math.round(((anchors[0][0] - stock) / anchors[0][0]) * 12)) : 9;
    return Math.min(99, 90 + extra);
  }
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x1, p1] = anchors[i];
    const [x2, p2] = anchors[i + 1];
    if (stock <= x2) {
      const span = Math.max(0.01, x2 - x1);
      const frac = (stock - x1) / span;
      return Math.round(p1 + frac * (p2 - p1));
    }
  }
  const ratio = stock / Math.max(1, d90);
  return Math.max(2, Math.round(10 / Math.max(1, ratio * 1.4)));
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
    const qLow = Number(row[1]) || 0;
    const qHigh = Number(row[row.length - 1]) || 0;
    const center = Math.max(1, Math.abs(Number(pointSeries[i]) || 0));
    const relSpread = Math.max(0, qHigh - qLow) / center;
    spreadSum += relSpread;
    count++;
  }
  if (count === 0) return null;
  const avgSpread = spreadSum / count;
  return Math.round(Math.max(55, Math.min(98, 100 - avgSpread * 22)));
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

function detectStatisticalAnomalies(dateKeys, rawHistory, sku, name) {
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
        type: 'spike',
        source: 'zscore',
        date: dateKeys[i],
        actual: val,
        expected: Number(mean.toFixed(1)),
        normalAvg: Number(mean.toFixed(1)),
        zScore: Number(z.toFixed(2)),
        seasonContext: flags.seasonContext,
      });
    }
  }
  return found;
}

function detectResidualAnomalies(dateKeys, btItem, sku, name) {
  if (!btItem || !Array.isArray(btItem.actual) || !Array.isArray(btItem.p90) || !Array.isArray(btItem.p10)) {
    return null;
  }
  const n = btItem.actual.length;
  const evalDates = dateKeys.slice(-n);
  const found = [];

  for (let i = 0; i < n; i++) {
    const actual = Number(btItem.actual[i]) || 0;
    const p10 = Number(btItem.p10[i]) || 0;
    const p50 = Number(btItem.p50?.[i] ?? btItem.point_forecast?.[i]) || 0;
    const p90 = Number(btItem.p90[i]) || 0;
    const bandHalf = Math.max(2, (p90 - p10) / 2);

    if (actual > Math.max(p90 * 1.12, p50 + 6)) {
      const flags = getCalendarFlags(evalDates[i]);
      const residualSigma = Number(((actual - p50) / Math.max(1, bandHalf * 0.78)).toFixed(2));
      found.push({
        sku,
        name,
        type: 'spike',
        source: 'timesfm_residual',
        date: evalDates[i],
        actual,
        expected: Number(p50.toFixed(1)),
        normalAvg: Number(p50.toFixed(1)),
        p10: Number(p10.toFixed(1)),
        p90: Number(p90.toFixed(1)),
        zScore: Math.max(1.8, residualSigma),
        seasonContext: flags.seasonContext,
      });
    }
  }

  // Filter anti-noise Demand Drop: butuh 3 hari berturut-turut di bawah P10 untuk SKU yang memang aktif (rata-rata P50 >= 6)
  let dropStreak = 0;
  for (let i = 0; i < n; i++) {
    const actual = Number(btItem.actual[i]) || 0;
    const p10 = Number(btItem.p10[i]) || 0;
    const p50 = Number(btItem.p50?.[i] ?? btItem.point_forecast?.[i]) || 0;
    if (p50 >= 6 && actual < Math.max(1, p10 * 0.85)) {
      dropStreak++;
    } else {
      dropStreak = 0;
    }
  }
  if (dropStreak >= 3) {
    const lastIdx = n - 1;
    const recent3ActualAvg =
      btItem.actual.slice(-3).reduce((s, v) => s + (Number(v) || 0), 0) / 3;
    const recent3ExpectedAvg =
      (btItem.p50 || btItem.point_forecast).slice(-3).reduce((s, v) => s + (Number(v) || 0), 0) / 3;
    found.push({
      sku,
      name,
      type: 'drop',
      source: 'timesfm_residual',
      date: evalDates[lastIdx],
      actual: Number(recent3ActualAvg.toFixed(1)),
      expected: Number(recent3ExpectedAvg.toFixed(1)),
      normalAvg: Number(recent3ExpectedAvg.toFixed(1)),
      zScore: Number(
        (-Math.max(1.6, (recent3ExpectedAvg - recent3ActualAvg) / Math.max(1, recent3ExpectedAvg * 0.25))).toFixed(2)
      ),
      seasonContext: 'Penurunan 3 Hari Beruntun (< P10)',
    });
  }

  return found;
}

async function callTimesFMService(itemsPayload, horizon, { includeBacktest = true, backtestDays = 7 } = {}) {
  const endpoint = `${DEFAULT_FORECAST_URL.replace(/\/+$/, '')}/forecast`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      horizon,
      items: itemsPayload,
      include_backtest: includeBacktest,
      backtest_days: backtestDays,
      backtest_min_history: 21,
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`TimesFM HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  return response.json();
}

function extractSkuQuantiles(tfItem, pointForecast, fallbackDaily, horizon) {
  if (tfItem?.quantiles_named?.p50?.length) {
    const qn = tfItem.quantiles_named;
    const clampArr = (arr, multFallback) =>
      pointForecast.map((pt, idx) =>
        Number(Math.max(0, Number(arr?.[idx] ?? pt * multFallback)).toFixed(2))
      );
    const p10 = clampArr(qn.p10, 0.72);
    const p20 = clampArr(qn.p20, 0.82);
    const p50 = clampArr(qn.p50, 1.0);
    const p80 = clampArr(qn.p80, 1.18);
    const p90 = clampArr(qn.p90, 1.3);
    return {
      p10,
      p20,
      p50,
      p80: p80.map((v, i) => Math.max(v, p50[i], pointForecast[i])),
      p90: p90.map((v, i) => Math.max(v, p80[i], pointForecast[i])),
    };
  }

  if (Array.isArray(tfItem?.quantiles) && tfItem.quantiles.length >= horizon) {
    const colAt = (colIdx, fbMult) =>
      pointForecast.map((pt, i) =>
        Number(Math.max(0, Number(tfItem.quantiles[i]?.[colIdx] ?? pt * fbMult)).toFixed(2))
      );
    const p10 = colAt(1, 0.72);
    const p20 = colAt(2, 0.82);
    const p50 = colAt(5, 1.0);
    const p80 = colAt(8, 1.18);
    const p90 = colAt(9, 1.3);
    return { p10, p20, p50, p80, p90 };
  }

  const base = pointForecast || Array.from({ length: horizon }, () => fallbackDaily || 0);
  return {
    p10: base.map((v) => Number((v * 0.72).toFixed(2))),
    p20: base.map((v) => Number((v * 0.84).toFixed(2))),
    p50: base.map((v) => Number(v.toFixed(2))),
    p80: base.map((v) => Number((v * 1.16).toFixed(2))),
    p90: base.map((v) => Number((v * 1.28).toFixed(2))),
  };
}

async function getOrRunModelLayer({ tenantId, horizon, lookbackDays, forceRefresh, products, dateKeys, dateMeta }) {
  const [[fpRow]] = await db
    .query(
      `SELECT COUNT(*) AS cnt, COALESCE(MAX(id), 0) AS max_id, COALESCE(SUM(quantity), 0) AS sum_qty
       FROM stock_transactions
       WHERE tenant_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`,
      [tenantId, lookbackDays]
    )
    .catch(() => [[{ cnt: 0, max_id: 0, sum_qty: 0 }]]);

  const txFingerprint = `${fpRow.cnt}:${fpRow.max_id}:${fpRow.sum_qty}:${products.length}`;
  const cacheKey = `${tenantId}:${horizon}:${lookbackDays}:${txFingerprint}`;

  const cached = modelInferenceCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < MODEL_CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  if (!forceRefresh && inFlightModelRuns.has(cacheKey)) {
    const shared = await inFlightModelRuns.get(cacheKey);
    return { ...shared, cached: true };
  }

  const runner = (async () => {
    const [[txRows], [inTxRows], [outOrderRows]] = await Promise.all([
      db.query(
        `SELECT product_id, DATE_FORMAT(created_at, '%Y-%m-%d') AS tx_date, SUM(quantity) AS total_out
         FROM stock_transactions
         WHERE tenant_id = ? AND type = 'out' AND quantity > 0 AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
         GROUP BY product_id, DATE_FORMAT(created_at, '%Y-%m-%d')`,
        [tenantId, lookbackDays]
      ),
      db
        .query(
          `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS tx_date, SUM(quantity) AS total_in
           FROM stock_transactions
           WHERE tenant_id = ? AND type = 'in' AND quantity > 0 AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
           GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')`,
          [tenantId, lookbackDays]
        )
        .catch(() => [[]]),
      db
        .query(
          `SELECT DATE_FORMAT(COALESCE(scheduled_date, created_at), '%Y-%m-%d') AS od_date,
                  COUNT(*) AS order_cnt,
                  COALESCE(SUM(units), 0) AS total_units
           FROM outbound_shipments
           WHERE tenant_id = ? AND COALESCE(scheduled_date, created_at) >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
           GROUP BY DATE_FORMAT(COALESCE(scheduled_date, created_at), '%Y-%m-%d')`,
          [tenantId, lookbackDays]
        )
        .catch(() => [[]]),
    ]);

    const txByProduct = new Map();
    for (const row of txRows) {
      if (!txByProduct.has(row.product_id)) txByProduct.set(row.product_id, new Map());
      txByProduct.get(row.product_id).set(row.tx_date, Number(row.total_out) || 0);
    }

    const seriesInputs = [];
    const historyBySku = new Map();
    const rawHistoryBySku = new Map();
    const seasonalBySku = new Map();
    const startIdxBySku = new Map();

    // Deteksi jeda pencatatan/libur global di ujung kanan seri (semua produk 0 berturut-turut >= 3 hari)
    let globalLastActiveIdx = -1;
    for (let i = dateKeys.length - 1; i >= 0; i--) {
      const dk = dateKeys[i];
      let dayTotal = 0;
      for (const dateMap of txByProduct.values()) {
        dayTotal += dateMap.get(dk) || 0;
      }
      if (dayTotal > 0) {
        globalLastActiveIdx = i;
        break;
      }
    }
    const trailingGlobalZeroDays = globalLastActiveIdx >= 0 ? dateKeys.length - 1 - globalLastActiveIdx : 0;

    for (const prod of products) {
      const dateMap = txByProduct.get(prod.id);
      const rawHistory = dateKeys.map((dk) => (dateMap ? dateMap.get(dk) || 0 : 0));
      const totalOut = rawHistory.reduce((sum, v) => sum + v, 0);

      const createdKey = prod.created_at ? new Date(prod.created_at).toISOString().slice(0, 10) : null;
      const firstTxIdx = rawHistory.findIndex((v) => v > 0);
      const createdIdx = createdKey ? dateKeys.findIndex((dk) => dk >= createdKey) : -1;
      const startIdx =
        firstTxIdx === -1 ? 0 : createdIdx >= 0 ? Math.min(createdIdx, firstTxIdx) : firstTxIdx;

      let effectiveEndIdx = rawHistory.length;
      // 1. Jika seluruh gudang berhenti mencatat outbound >= 3 hari di akhir seri, potong gap kosong global agar rasio musiman tidak bias
      if (trailingGlobalZeroDays >= 3 && globalLastActiveIdx + 1 - startIdx >= 14) {
        effectiveEndIdx = globalLastActiveIdx + 1;
      }

      // 2. Stockout-Censored Guard: jika stok fisik hampir kosong (<= 30% reorder) dan ujung kanan seri bernilai 0,
      // nol tersebut akibat kehabisan stok (bukan penurunan minat), sehingga dipangkas sebelum masuk model & hitung musiman.
      const currQty = Number(prod.stock_quantity) || 0;
      const reorderQty = Number(prod.reorder_level) || 15;
      if (currQty <= Math.max(12, reorderQty * 0.3)) {
        while (effectiveEndIdx - startIdx > 14 && rawHistory[effectiveEndIdx - 1] === 0) {
          effectiveEndIdx--;
        }
      }

      const history = rawHistory.slice(startIdx, effectiveEndIdx);
      const profile = computeNormalizedSeasonalProfile(rawHistory, dateMeta, startIdx, effectiveEndIdx);
      const rightTrimmed = effectiveEndIdx < rawHistory.length;

      seasonalBySku.set(prod.sku, {
        ...profile,
        rightTrimmed,
      });

      historyBySku.set(prod.sku, history);
      rawHistoryBySku.set(prod.sku, rawHistory);
      startIdxBySku.set(prod.sku, startIdx);
      if (totalOut > 0) {
        seriesInputs.push({ sku: prod.sku, history });
      }
    }

    const inboundByDate = new Map((inTxRows || []).map((r) => [r.tx_date, Number(r.total_in) || 0]));
    const outOrdersByDate = new Map((outOrderRows || []).map((r) => [r.od_date, Number(r.order_cnt) || 0]));
    const rawInboundHistory = dateKeys.map((dk) => inboundByDate.get(dk) || 0);
    const rawOutboundOrdersHistory = dateKeys.map((dk) => outOrdersByDate.get(dk) || 0);
    const firstInIdx = rawInboundHistory.findIndex((v) => v > 0);
    const firstOrdIdx = rawOutboundOrdersHistory.findIndex((v) => v > 0);
    if (firstInIdx !== -1) {
      seriesInputs.push({ sku: '__INBOUND_VOLUME__', history: rawInboundHistory.slice(firstInIdx) });
    }
    if (firstOrdIdx !== -1) {
      seriesInputs.push({ sku: '__OUTBOUND_ORDERS__', history: rawOutboundOrdersHistory.slice(firstOrdIdx) });
    }

    let timesfmActive = false;
    let modelId = 'moving-average-fallback';
    let timesfmError = null;
    let inferenceMs = 0;
    const forecastBySku = new Map();
    const backtestBySku = new Map();

    if (seriesInputs.length > 0) {
      try {
        const tfRes = await callTimesFMService(seriesInputs, horizon, {
          includeBacktest: true,
          backtestDays: 7,
        });
        if (Array.isArray(tfRes?.results)) {
          timesfmActive = true;
          modelId = tfRes.model_id || 'google/timesfm-2.5-200m-pytorch';
          inferenceMs = Number(tfRes.inference_ms) || 0;
          for (const item of tfRes.results) {
            forecastBySku.set(item.sku, item);
          }
          for (const bt of tfRes.backtest_results || []) {
            backtestBySku.set(bt.sku, bt);
          }
        }
      } catch (err) {
        timesfmError = err.message;
      }
    }

    const result = {
      generatedAt: new Date().toISOString(),
      timesfmActive,
      modelId,
      timesfmError,
      inferenceMs,
      historyBySku,
      rawHistoryBySku,
      seasonalBySku,
      startIdxBySku,
      forecastBySku,
      backtestBySku,
      rawInboundHistory,
      rawOutboundOrdersHistory,
      firstInIdx,
      firstOrdIdx,
    };

    // Simpan ke cache selama 30 menit (hanya cache jika TimesFM aktif atau untuk cegah storm saat offline: TTL pendek 30 detik bila fallback)
    const ttl = timesfmActive ? MODEL_CACHE_TTL_MS : 30 * 1000;
    for (const [k, v] of modelInferenceCache.entries()) {
      if (k.startsWith(`${tenantId}:${horizon}:${lookbackDays}:`) && k !== cacheKey) {
        modelInferenceCache.delete(k);
      } else if (Date.now() - v.ts > MODEL_CACHE_TTL_MS) {
        modelInferenceCache.delete(k);
      }
    }
    modelInferenceCache.set(cacheKey, { ts: Date.now() - (MODEL_CACHE_TTL_MS - ttl), data: result });
    return { ...result, cached: false };
  })();

  inFlightModelRuns.set(cacheKey, runner);
  try {
    return await runner;
  } finally {
    inFlightModelRuns.delete(cacheKey);
  }
}

async function computeForecastPayload({
  tenantId = 1,
  horizon: rawHorizon = DEFAULT_HORIZON,
  lookbackDays: rawLookback = DEFAULT_LOOKBACK_DAYS,
  forceRefresh = false,
} = {}) {
  const horizon = Math.max(1, Math.min(60, Number(rawHorizon) || DEFAULT_HORIZON));
  const lookbackDays = Math.max(7, Math.min(365, Number(rawLookback) || DEFAULT_LOOKBACK_DAYS));

  await ensureForecastSnapshotTable();

  // Layer 2 Live Operational Overlay: selalu segar (<10ms)
  const [
    [products],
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
      `SELECT p.id, p.sku, p.name, p.product_type, p.stock_quantity, p.reorder_level, p.zone_location,
              p.cost_price, p.price, p.unit, p.supplier_id, p.created_at,
              c.name AS category_name, s.name AS supplier_name, s.lead_time_days
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN suppliers s ON p.supplier_id = s.id
       WHERE p.tenant_id = ?
       ORDER BY p.name ASC`,
      [tenantId]
    ),
    db
      .query(
        `SELECT isi.product_id, SUM(GREATEST(0, COALESCE(isi.ordered_qty, 0) - COALESCE(isi.accepted_qty, 0))) AS qty
         FROM inbound_shipment_items isi
         JOIN inbound_shipments i ON i.id = isi.inbound_shipment_id
         WHERE i.tenant_id = ? AND i.status IN ('Order', 'Scheduled', 'Arrived', 'Inspect', 'Inspecting', 'Inspected', 'Review')
         GROUP BY isi.product_id`,
        [tenantId]
      )
      .catch(() => [[]]),
    db
      .query(
        `SELECT osi.product_id, SUM(COALESCE(osi.ordered_qty, osi.quantity, 0)) AS qty
         FROM outbound_shipment_items osi
         JOIN outbound_shipments o ON o.id = osi.outbound_shipment_id
         WHERE o.tenant_id = ? AND o.status IN ('Scheduled', 'Picking', 'Arrived', 'Inspecting', 'Ready to Ship', 'Inspected')
         GROUP BY osi.product_id`,
        [tenantId]
      )
      .catch(() => [[]]),
    db
      .query(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total_amt
         FROM purchase_orders
         WHERE tenant_id = ? AND status IN ('pending', 'approved')`,
        [tenantId]
      )
      .catch(() => [[{ cnt: 0, total_amt: 0 }]]),
    db
      .query(
        `SELECT COUNT(sl.id) AS total_slots,
                SUM(CASE WHEN ib_used.location_id IS NOT NULL THEN 1 ELSE 0 END) AS used_slots
         FROM storage_locations sl
         JOIN warehouses w ON w.id = sl.warehouse_id
         LEFT JOIN (
           SELECT DISTINCT location_id
           FROM inventory_balances
           WHERE quantity > 0
         ) ib_used ON ib_used.location_id = sl.id
         WHERE w.tenant_id = ? AND sl.retired_at IS NULL`,
        [tenantId]
      )
      .catch(() => [[{ total_slots: 0, used_slots: 0 }]]),
    db
      .query(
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
      )
      .catch(() => [[]]),
    db
      .query(
        `SELECT o.destination, COUNT(*) AS order_count,
                COALESCE(SUM(o.units), 0) AS total_units,
                MAX(o.scheduled_date) AS last_order_date,
                MAX(b.buyer_type) AS buyer_type
         FROM outbound_shipments o
         LEFT JOIN buyers b ON b.tenant_id = o.tenant_id AND CONVERT(b.name USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(o.destination USING utf8mb4) COLLATE utf8mb4_unicode_ci
         WHERE o.tenant_id = ?
         GROUP BY o.destination
         ORDER BY order_count DESC, total_units DESC
         LIMIT 6`,
        [tenantId]
      )
      .catch(() => [[]]),
    db
      .query(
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
      )
      .catch(() => [[]]),
    db
      .query(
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
      )
      .catch(() => [[{ avg_mins: null }]]),
    db
      .query(`SELECT COUNT(*) AS cnt FROM shifts WHERE tenant_id = ? AND shift_date = CURDATE()`, [tenantId])
      .catch(() => [[{ cnt: 0 }]]),
  ]);

  const dateKeys = buildDateKeys(lookbackDays);
  const dateMeta = dateKeys.map((dk) => getCalendarFlags(dk));
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);

  // Layer 1 TimesFM Inference Cache
  const modelLayer = await getOrRunModelLayer({
    tenantId,
    horizon,
    lookbackDays,
    forceRefresh,
    products,
    dateKeys,
    dateMeta,
  });

  const {
    timesfmActive,
    modelId,
    timesfmError,
    inferenceMs,
    cached: modelCached,
    generatedAt,
    historyBySku,
    rawHistoryBySku,
    seasonalBySku,
    forecastBySku,
    backtestBySku,
    rawInboundHistory,
    rawOutboundOrdersHistory,
    firstInIdx,
    firstOrdIdx,
  } = modelLayer;

  const incomingMap = new Map(inbOpenRows.map((r) => [r.product_id, Number(r.qty) || 0]));
  const reservedMap = new Map(outOpenRows.map((r) => [r.product_id, Number(r.qty) || 0]));

  const anomalies = [];
  const skuBacktestStats = new Map();

  const modeledProducts = products.map((prod) => {
    const current = Number(prod.stock_quantity) || 0;
    const reorder = Number(prod.reorder_level) || 15;
    const leadTimeDays = Number(prod.lead_time_days) || 3;
    const history = historyBySku.get(prod.sku) || [];
    const rawHistory = rawHistoryBySku.get(prod.sku) || dateKeys.map(() => 0);

    const sumOut = history.reduce((s, v) => s + v, 0);
    const activeWindowDays = Math.max(1, history.length);
    const fallbackDaily = sumOut > 0 ? Number((sumOut / activeWindowDays).toFixed(2)) : null;

    const tfItem = forecastBySku.get(prod.sku);
    const btItem = backtestBySku.get(prod.sku);
    const seasonal = seasonalBySku.get(prod.sku) || {
      weekendLiftPercent: 0,
      paydayLiftPercent: 0,
      weekendRatio: 1,
      paydayRatio: 1,
    };

    const residualAnoms =
      current <= Math.max(12, reorder * 0.3)
        ? null
        : detectResidualAnomalies(dateKeys, btItem, prod.sku, prod.name);
    if (residualAnoms) {
      anomalies.push(...residualAnoms);
    } else {
      anomalies.push(...detectStatisticalAnomalies(dateKeys, rawHistory, prod.sku, prod.name));
    }

    if (btItem && Array.isArray(btItem.actual) && Array.isArray(btItem.point_forecast)) {
      const sumAct = btItem.actual.reduce((s, v) => s + (Number(v) || 0), 0);
      const absErr = btItem.actual.reduce((s, v, i) => s + Math.abs((Number(v) || 0) - (Number(btItem.point_forecast[i]) || 0)), 0);
      const wape = sumAct > 0 ? absErr / sumAct : 0;
      const inBandCount = btItem.actual.filter(
        (v, i) => v >= (Number(btItem.p10?.[i]) || 0) && v <= (Number(btItem.p90?.[i]) || Infinity)
      ).length;
      skuBacktestStats.set(prod.sku, {
        accuracyPercent: Math.round(Math.max(40, Math.min(99, (1 - wape) * 100))),
        coveragePercent: Math.round((inBandCount / Math.max(1, btItem.actual.length)) * 100),
      });
    }

    let pointForecast = null;
    let quantiles = null;
    let lowerBand = null;
    let upperBand = null;
    let dailyUsage = fallbackDaily;
    let confidence = null;

    if (tfItem && Array.isArray(tfItem.point_forecast) && tfItem.point_forecast.length > 0) {
      // TimesFM bersifat univariat (tidak menerima kalender libur nasional); terapkan pola Pra-Libur (naik) & Hari-H Libur (turun)
      const calendarMultipliers = tfItem.point_forecast.slice(0, horizon).map((_, idx) => {
        const futureDate = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
        const flags = getCalendarFlags(futureDate);
        let mult = flags.holidayMult;
        if (history.length < 32) {
          const dowM = seasonal.dowFactors?.[flags.dow] ?? 1;
          mult *= 1 + (dowM - 1) * 0.45;
          if (flags.isPayday) mult *= 1 + ((seasonal.paydayFactor ?? 1) - 1) * 0.55;
        }
        return Math.max(0.2, Math.min(2.0, mult));
      });

      pointForecast = tfItem.point_forecast
        .slice(0, horizon)
        .map((v, idx) => Number((Math.max(0, Number(v) || 0) * calendarMultipliers[idx]).toFixed(2)));
      const rawQ = extractSkuQuantiles(tfItem, tfItem.point_forecast.slice(0, horizon), fallbackDaily, horizon);
      quantiles = {
        p10: rawQ.p10.map((v, idx) => Number((v * calendarMultipliers[idx]).toFixed(2))),
        p20: rawQ.p20.map((v, idx) => Number((v * calendarMultipliers[idx]).toFixed(2))),
        p50: rawQ.p50.map((v, idx) => Number((v * calendarMultipliers[idx]).toFixed(2))),
        p80: rawQ.p80.map((v, idx) => Number((v * calendarMultipliers[idx]).toFixed(2))),
        p90: rawQ.p90.map((v, idx) => Number((v * calendarMultipliers[idx]).toFixed(2))),
      };
      lowerBand = quantiles.p10;
      upperBand = quantiles.p90;
      const avgPred = pointForecast.reduce((s, v) => s + v, 0) / Math.max(1, pointForecast.length);
      dailyUsage = Number(avgPred.toFixed(2));
      confidence =
        skuBacktestStats.get(prod.sku)?.accuracyPercent ??
        computeQuantileConfidence(pointForecast, tfItem.quantiles) ??
        computeBacktestConfidence(history);
    } else if (fallbackDaily !== null) {
      // Fallback statistik memakai profil 7-hari (Senin-Minggu) + faktor Payday ternormalisasi + Pra-Libur naik & Hari-H Libur turun
      pointForecast = Array.from({ length: horizon }, (_, idx) => {
        const futureDate = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
        const flags = getCalendarFlags(futureDate);
        const dowM = seasonal.dowFactors?.[flags.dow] ?? 1;
        const payM = flags.isPayday
          ? seasonal.paydayFactor ?? 1
          : flags.isPrePayday
            ? seasonal.prePaydayFactor ?? 1
            : seasonal.regularFactor ?? 1;
        let mult;
        if (flags.isHoliday) {
          // Hari libur nasional: turun sepi seperti hari Minggu / tutup ekspedisi
          mult = Math.min(flags.holidayMult, dowM) * (flags.isPayday ? Math.min(1.1, seasonal.paydayFactor ?? 1) : 1);
        } else {
          // Hari kerja / Sabtu: ikuti pola hari asli (Jumat/Sabtu tinggi, Minggu turun) + Payday + lonjakan Menjelang Libur (H-5..H-1)
          mult = dowM * payM * flags.holidayMult;
        }
        return Number(Math.max(0, fallbackDaily * mult).toFixed(2));
      });
      quantiles = extractSkuQuantiles(null, pointForecast, fallbackDaily, horizon);
      lowerBand = quantiles.p10;
      upperBand = quantiles.p90;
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
      leadTimeDays,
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
      backtestAccuracy: skuBacktestStats.get(prod.sku)?.accuracyPercent ?? null,
      pointForecast,
      quantiles,
      lowerBand,
      upperBand,
      recentHistory: rawHistory,
      weekendLiftPercent: seasonal.weekendLiftPercent,
      paydayLiftPercent: seasonal.paydayLiftPercent,
      peakTrigger,
    };
  });

  // Hitung klasifikasi ABC berdasarkan nilai perputaran keluar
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

  const addDaysIso = (days) => {
    const dt = new Date(todayMidnight.getTime() + Math.max(0, days) * 86400000);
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
      const q = m?.quantiles || extractSkuQuantiles(null, Array.from({ length: horizon }, () => daily), daily, horizon);

      const buildServicePackage = (levelKey) => {
        const series = q[levelKey] || q.p50;
        const safety = Math.max(reorder, Math.ceil(computeHorizonQuantileNeed(q, levelKey, leadTimeDays + 2)));
        const horizonNeed = Math.ceil(computeHorizonQuantileNeed(q, levelKey, horizon));
        const leadNeed = Math.ceil(computeHorizonQuantileNeed(q, levelKey, leadTimeDays));
        const target = Math.max(safety, horizonNeed + leadNeed);
        const orderQty = Math.max(0, target - netStock);
        // Estimasi hari habis menggunakan rata-rata efektif (p50 + deviasi tereskalasi) agar tidak terlalu ekstrem pada seri sparse
        const avgDailyEff = Math.max(0, computeHorizonQuantileNeed(q, levelKey, horizon) / Math.max(1, horizon));
        const daysLeftEst =
          levelKey === 'p50'
            ? estimateDaysLeftFromSeries(netStock, series)
            : avgDailyEff > 0.05
            ? Math.max(0, Math.round(netStock / avgDailyEff))
            : estimateDaysLeftFromSeries(netStock, series);
        return { safetyStock: safety, targetStock: target, orderQty, daysLeft: daysLeftEst };
      };

      const serviceLevels = {
        p50: buildServicePackage('p50'),
        p80: buildServicePackage('p80'),
        p90: buildServicePackage('p90'),
      };

      const daysLeftP90 = serviceLevels.p90.daysLeft;
      const daysLeftP50 = serviceLevels.p50.daysLeft;
      const daysLeftP10 = estimateDaysLeftFromSeries(netStock, q.p10);
      const stockoutProbability = computeStockoutProbability(netStock, leadTimeDays + 2, q);

      // Default menggunakan service level P80 (risk-aware buffer dari kuantil TimesFM)
      const activePkg = serviceLevels.p80;
      const recommendedSafetyStock = activePkg.safetyStock;
      const targetStock = activePkg.targetStock;
      const recommendedOrderQty = activePkg.orderQty;
      const effectiveDaysLeft = daysLeftP50 ?? (daily > 0 ? Math.max(0, Math.round(netStock / daily)) : m?.daysLeft ?? null);
      const orderByDays = effectiveDaysLeft !== null ? Math.max(0, effectiveDaysLeft - leadTimeDays) : null;
      const orderByDate = orderByDays !== null && recommendedOrderQty > 0 ? addDaysIso(orderByDays) : null;

      const isCritical =
        netStock <= reorder ||
        (effectiveDaysLeft !== null && effectiveDaysLeft <= leadTimeDays + 2) ||
        stockoutProbability >= 70;
      const isReorderSoon =
        !isCritical &&
        recommendedOrderQty > 0 &&
        effectiveDaysLeft !== null &&
        effectiveDaysLeft <= horizon + leadTimeDays;
      const isOverstock =
        !isCritical &&
        !isReorderSoon &&
        effectiveDaysLeft !== null &&
        effectiveDaysLeft > 45 &&
        netStock > targetStock * 1.35;
      const stockHealth = isCritical ? 'critical' : isReorderSoon ? 'reorder_soon' : isOverstock ? 'overstock' : 'healthy';
      const overstockUnits = isOverstock ? Math.max(0, netStock - Math.ceil(daily * 45)) : 0;
      const costPrice = Number(prod.cost_price) || 0;
      const sellPrice = Number(prod.price) || 0;
      const overstockCapital = overstockUnits * costPrice;
      const orderNow = isCritical || isReorderSoon;

      if (m) {
        m.incomingQty = incomingQty;
        m.reservedQty = reservedQty;
        m.netStock = netStock;
        m.effectiveDaysLeft = effectiveDaysLeft;
        m.daysLeftP90 = daysLeftP90;
        m.daysLeftP50 = daysLeftP50;
        m.daysLeftP10 = daysLeftP10;
        m.stockoutProbability = stockoutProbability;
        m.serviceLevels = serviceLevels;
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
        rack: prod.zone_location || 'Unassigned',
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
        targetStock,
        serviceLevels,
        dailyUsage: daily,
        daysLeft: effectiveDaysLeft,
        daysLeftP90,
        daysLeftP50,
        daysLeftP10,
        stockoutProbability,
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
      return (
        (rank[a.stockHealth] ?? 4) - (rank[b.stockHealth] ?? 4) ||
        (b.stockoutProbability ?? 0) - (a.stockoutProbability ?? 0) ||
        (a.daysLeft ?? 999) - (b.daysLeft ?? 999)
      );
    });

  const atRisk = modeledProducts
    .filter((p) => p.current < p.reorder || (p.daysLeft !== null && p.daysLeft <= horizon))
    .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.current - b.current);

  const confScores = modeledProducts.map((p) => p.confidence).filter((v) => typeof v === 'number');
  const avgConfidence = confScores.length
    ? Math.round(confScores.reduce((s, v) => s + v, 0) / confScores.length)
    : null;

  const totalRestockBudget = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).reduce((s, r) => s + r.estimatedCost, 0);
  const potentialRevenue = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).reduce((s, r) => s + r.potentialRevenue, 0);
  const itemsNeedingBudget = netStockAlerts.filter((r) => r.recommendedOrderQty > 0).length;
  const totalOverstockCapital = netStockAlerts.reduce((s, r) => s + r.overstockCapital, 0);
  const overstockItems = netStockAlerts.filter((r) => r.stockHealth === 'overstock');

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
  const fallbackUsedSlots = products
    .filter((p) => (Number(p.stock_quantity) || 0) > 0)
    .reduce((s, p) => {
      const cnt = String(p.zone_location || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean).length;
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
    const leadTimeDays = Number(s.lead_time_days) || 3;
    const predictedLeadTimeDays = Number(Math.max(1, leadTimeDays + Math.max(0, avgDelay)).toFixed(1));
    const score = Math.max(50, Math.round(100 - Math.max(0, avgDelay) * 5 - defectRate * 2));
    const delayRisk = avgDelay >= 2 || defectRate >= 5 ? 'high' : avgDelay >= 0.5 || defectRate >= 2 ? 'medium' : 'low';
    return {
      supplierId: s.id,
      name: s.name,
      leadTimeDays,
      predictedLeadTimeDays,
      shipmentsCount: Number(s.shipments_count) || 0,
      avgDelayDays: avgDelay,
      defectRatePercent: defectRate,
      delayRisk,
      score,
    };
  });

  // Explainability Drivers per SKU
  const supplierById = new Map(supplierReliability.map((s) => [s.supplierId, s]));
  const anomalyBySku = new Map();
  for (const an of anomalies) {
    if (!anomalyBySku.has(an.sku) || Math.abs(an.zScore) > Math.abs(anomalyBySku.get(an.sku).zScore)) {
      anomalyBySku.set(an.sku, an);
    }
  }
  for (const row of netStockAlerts) {
    const m = modeledProducts.find((mp) => mp.sku === row.sku);
    const sup = row.supplierId ? supplierById.get(row.supplierId) : null;
    const an = anomalyBySku.get(row.sku);
    const drivers = [];
    if (row.stockHealth === 'critical') {
      if (row.stockoutProbability >= 70) drivers.push(`Risiko habis ${row.stockoutProbability}%`);
      if (row.netStock <= row.reorder) drivers.push(`Stok ${row.netStock} ≤ reorder (${row.reorder})`);
      else if (row.daysLeftP90 !== null) drivers.push(`Habis ${row.daysLeftP90}–${row.daysLeftP50}h`);
    } else if (row.stockHealth === 'reorder_soon') {
      drivers.push(`Estimasi habis ${row.daysLeftP90 ?? row.daysLeft}–${row.daysLeftP50 ?? row.daysLeft}h`);
    } else if (row.stockHealth === 'overstock') {
      drivers.push(`Stok bertahan ${row.daysLeft}h (>45h)`);
    }
    if (m?.paydayLiftPercent >= 15) drivers.push(`Payday +${m.paydayLiftPercent}%`);
    else if (m?.weekendLiftPercent >= 15) drivers.push(`Weekend +${m.weekendLiftPercent}%`);
    if (sup && sup.avgDelayDays >= 1) drivers.push(`Supplier telat +${sup.avgDelayDays}h`);
    if (an) drivers.push(an.type === 'drop' ? 'Demand turun (<P10)' : `Anomali +${an.zScore}σ`);
    if (row.abcClass === 'A' && drivers.length < 3) drivers.push('Kelas A (prioritas)');
    row.drivers = drivers.slice(0, 3);
    if (m) m.drivers = row.drivers;
  }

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

  let upcomingWeekendDays = 0;
  let upcomingPaydayDays = 0;
  let upcomingPrePaydayDays = 0;
  let upcomingHolidayDays = 0;
  for (let i = 1; i <= horizon; i++) {
    const fd = new Date(todayMidnight.getTime() + i * 86400000);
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

  // Aggregate demand timeline + full quantiles
  const historyDays = dateKeys.map((dk, idx) => ({
    date: dk,
    actual: modeled.reduce((sum, m) => sum + (Number(m.recentHistory?.[idx]) || 0), 0),
  }));
  const forecastDays = Array.from({ length: horizon }, (_, idx) => {
    const fd = new Date(todayMidnight.getTime() + (idx + 1) * 86400000);
    const yyyy = fd.getFullYear();
    const mm = String(fd.getMonth() + 1).padStart(2, '0');
    const dd = String(fd.getDate()).padStart(2, '0');
    const flags = getCalendarFlags(fd);
    const sumField = (field, fallbackField) =>
      Number(modeled.reduce((s, m) => s + (Number(m.quantiles?.[field]?.[idx] ?? m[fallbackField]?.[idx]) || 0), 0).toFixed(1));
    return {
      date: `${yyyy}-${mm}-${dd}`,
      predicted: Number(modeled.reduce((s, m) => s + (Number(m.pointForecast?.[idx]) || 0), 0).toFixed(1)),
      lower: sumField('p10', 'lowerBand'),
      upper: sumField('p90', 'upperBand'),
      p10: sumField('p10', 'lowerBand'),
      p20: sumField('p20', 'lowerBand'),
      p50: sumField('p50', 'pointForecast'),
      p80: sumField('p80', 'upperBand'),
      p90: sumField('p90', 'upperBand'),
      isSunday: flags.isSunday,
      isWeekend: flags.isWeekend,
      isPayday: flags.isPayday,
      isPrePayday: flags.isPrePayday,
      isHoliday: flags.isHoliday,
      isPreHoliday: flags.isPreHoliday,
      preHolidayDaysAway: flags.preHolidayDaysAway,
      isLongHoliday: flags.isLongHoliday,
      seasonContext: flags.seasonContext,
    };
  });

  // Multi-Target Forecasting
  const inboundPredSeries = buildForecastWithFallback(
    forecastBySku.get('__INBOUND_VOLUME__'),
    rawInboundHistory,
    horizon,
    dateMeta,
    todayMidnight,
    firstInIdx === -1 ? 0 : firstInIdx
  );
  const outOrdersPredSeries = buildForecastWithFallback(
    forecastBySku.get('__OUTBOUND_ORDERS__'),
    rawOutboundOrdersHistory,
    horizon,
    dateMeta,
    todayMidnight,
    firstOrdIdx === -1 ? 0 : firstOrdIdx
  );

  const totalCurrentUnits = products.reduce((s, p) => s + Math.max(0, Number(p.stock_quantity) || 0), 0);
  const avgUnitsPerSlot = Math.max(10, Math.round(totalCurrentUnits / Math.max(1, usedSlots)));
  const avgMinsPerOrder =
    staffSpeedRows[0]?.avg_mins != null ? Math.max(5, Math.round(Number(staffSpeedRows[0].avg_mins))) : 25;
  const activeShiftsToday = Number(shiftRows[0]?.cnt) || 0;

  let cumUnitDelta = 0;
  let daysUntil85Percent = null;
  let daysUntilFull = null;
  let peakUtilizationPercent = totalSlots > 0 ? Math.round((usedSlots / totalSlots) * 100) : 0;

  const multiTargetDaily = forecastDays.map((fd, idx) => {
    const predIn = Number(inboundPredSeries[idx] || 0);
    const predOut = Number(fd.predicted || 0);
    const predOrders = Math.max(0, Math.round(outOrdersPredSeries[idx] || (predOut > 0 ? Math.max(1, predOut / 20) : 0)));
    cumUnitDelta += predIn - predOut;
    const projectedSlots = Math.max(0, Math.round(usedSlots + cumUnitDelta / avgUnitsPerSlot));
    const utilPct = totalSlots > 0 ? Math.min(100, Math.max(0, Math.round((projectedSlots / totalSlots) * 100))) : 0;
    if (utilPct > peakUtilizationPercent) peakUtilizationPercent = utilPct;
    if (daysUntil85Percent === null && utilPct >= 85) daysUntil85Percent = idx + 1;
    if (daysUntilFull === null && utilPct >= 98) daysUntilFull = idx + 1;

    const estPickingMinutes = Math.round(predOrders * avgMinsPerOrder);
    const recommendedStaff = Math.max(1, Math.ceil(estPickingMinutes / 360));
    const dockTotalUnits = Math.round(predIn + predOut);
    return {
      date: fd.date,
      inboundUnits: Math.round(predIn),
      outboundUnits: Math.round(predOut),
      outboundOrders: predOrders,
      projectedUsedSlots: projectedSlots,
      utilizationPercent: utilPct,
      estPickingMinutes,
      recommendedStaff,
      dockTotalUnits,
      isPayday: fd.isPayday,
      isWeekend: fd.isWeekend,
    };
  });

  const peakOrderDay = multiTargetDaily.reduce(
    (best, cur) => (!best || cur.outboundOrders > best.outboundOrders ? cur : best),
    null
  );
  const peakDockDay = multiTargetDaily.reduce(
    (best, cur) => (!best || cur.dockTotalUnits > best.dockTotalUnits ? cur : best),
    null
  );
  const totalPredInboundUnits = multiTargetDaily.reduce((s, d) => s + d.inboundUnits, 0);
  const totalPredOutboundOrders = multiTargetDaily.reduce((s, d) => s + d.outboundOrders, 0);
  const avgDailyOrders = Number((totalPredOutboundOrders / Math.max(1, horizon)).toFixed(1));
  const maxRecommendedStaff = multiTargetDaily.reduce((m, d) => Math.max(m, d.recommendedStaff), 1);
  const dockCongestionRisk =
    (peakDockDay?.dockTotalUnits || 0) >= 450 || dockLoadRows.some((d) => Number(d.shipment_count) >= 4)
      ? 'high'
      : (peakDockDay?.dockTotalUnits || 0) >= 220 || dockLoadRows.some((d) => Number(d.shipment_count) >= 2)
      ? 'medium'
      : 'low';

  // Walk-forward Backtest Akurasi Nyata: TimesFM vs Naive Moving-Average Baseline
  const todayIso = `${todayMidnight.getFullYear()}-${String(todayMidnight.getMonth() + 1).padStart(2, '0')}-${String(todayMidnight.getDate()).padStart(2, '0')}`;
  if (snapshotTableEnsured && forecastDays.length > 0) {
    const snapValues = forecastDays.slice(0, 14).map((fd) => [tenantId, todayIso, fd.date, fd.predicted, modelId]);
    db.query(
      `INSERT INTO ai_forecast_snapshots (tenant_id, snapshot_date, target_date, predicted_units, model_id)
       VALUES ?
       ON DUPLICATE KEY UPDATE predicted_units = VALUES(predicted_units), model_id = VALUES(model_id)`,
      [snapValues]
    ).catch(() => {});
  }

  let accuracyPoints = [];
  let accuracyMode = 'backtest';
  let baselineWapePercent = null;
  let baselineAccuracyPercent = null;
  let intervalCoveragePercent = null;

  // Hitung Walk-Forward TimesFM vs Baseline hanya pada SKU yang tidak terpotong stockout di ujung kanan
  const btEntries = Array.from(backtestBySku.values()).filter((bt) => !seasonalBySku.get(bt.sku)?.rightTrimmed);
  if (timesfmActive && btEntries.length > 0) {
    const evalDays = btEntries[0].eval_days || 7;
    const evalDates = dateKeys.slice(-evalDays);
    let inBandTotal = 0;
    let totalSkuDays = 0;
    let baselineAbsErrTotal = 0;
    let baselineActualTotal = 0;

    const skuBaselineMap = new Map();
    for (const bt of btEntries) {
      const fullHist = historyBySku.get(bt.sku) || [];
      const trainPart = fullHist.slice(0, Math.max(0, fullHist.length - evalDays));
      const priorWindow = trainPart.slice(-21);
      const maAvg = priorWindow.length ? priorWindow.reduce((s, v) => s + v, 0) / priorWindow.length : 0;
      skuBaselineMap.set(bt.sku, maAvg);

      for (let i = 0; i < evalDays; i++) {
        const act = Number(bt.actual?.[i]) || 0;
        const p10 = Number(bt.p10?.[i]) || 0;
        const p90 = Number(bt.p90?.[i]) || 0;
        if (act >= p10 && act <= p90) inBandTotal++;
        totalSkuDays++;
        baselineActualTotal += act;
        baselineAbsErrTotal += Math.abs(act - maAvg);
      }
    }

    intervalCoveragePercent = totalSkuDays > 0 ? Math.round((inBandTotal / totalSkuDays) * 100) : null;
    if (baselineActualTotal > 0) {
      const bWape = baselineAbsErrTotal / baselineActualTotal;
      baselineWapePercent = Number((bWape * 100).toFixed(1));
      baselineAccuracyPercent = Math.round(Math.max(0, Math.min(99, (1 - bWape) * 100)));
    }

    accuracyPoints = evalDates.map((dt, dayIdx) => {
      const actual = btEntries.reduce((s, bt) => s + (Number(bt.actual?.[dayIdx]) || 0), 0);
      const predicted = btEntries.reduce((s, bt) => s + (Number(bt.point_forecast?.[dayIdx]) || 0), 0);
      const baseline = btEntries.reduce((s, bt) => s + (skuBaselineMap.get(bt.sku) || 0), 0);
      const errPct = actual > 0 ? Math.round((Math.abs(actual - predicted) / actual) * 100) : predicted === 0 ? 0 : 100;
      return {
        date: dt,
        predicted: Number(predicted.toFixed(1)),
        baseline: Number(baseline.toFixed(1)),
        actual: Number(actual.toFixed(1)),
        errorPercent: Math.min(100, errPct),
      };
    });
    accuracyMode = 'timesfm_walkforward';
  }

  // Override dengan live_snapshot jika sudah ada >= 3 hari realisasi di tabel ai_forecast_snapshots
  if (snapshotTableEnsured) {
    try {
      const [snapRows] = await db.query(
        `SELECT s.target_date, DATE_FORMAT(s.target_date, '%Y-%m-%d') AS date_key, s.predicted_units
         FROM ai_forecast_snapshots s
         INNER JOIN (
           SELECT target_date, MAX(snapshot_date) AS latest_snap
           FROM ai_forecast_snapshots
           WHERE tenant_id = ? AND target_date <= CURDATE() AND snapshot_date < target_date
             AND target_date >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
           GROUP BY target_date
         ) latest ON latest.target_date = s.target_date AND latest.latest_snap = s.snapshot_date
         WHERE s.tenant_id = ?
         ORDER BY s.target_date ASC`,
        [tenantId, tenantId]
      );
      if (snapRows.length >= 3) {
        const actualByDate = new Map(historyDays.map((h) => [h.date, Number(h.actual) || 0]));
        accuracyPoints = snapRows.map((r) => {
          const pred = Number(r.predicted_units) || 0;
          const actual = actualByDate.get(r.date_key) ?? 0;
          const errPct = actual > 0 ? Math.round((Math.abs(actual - pred) / actual) * 100) : pred === 0 ? 0 : 100;
          return {
            date: r.date_key,
            predicted: Number(pred.toFixed(1)),
            actual: Number(actual.toFixed(1)),
            errorPercent: Math.min(100, errPct),
          };
        });
        accuracyMode = 'live_snapshot';
      }
    } catch (_) {}
  }

  if (accuracyPoints.length === 0 && historyDays.length >= 8) {
    const evalWindow = historyDays.slice(-7);
    const priorWindow = historyDays.slice(Math.max(0, historyDays.length - 28), -7);
    const priorAvg = priorWindow.length ? priorWindow.reduce((s, d) => s + d.actual, 0) / priorWindow.length : 0;
    accuracyPoints = evalWindow.map((d) => {
      const flags = getCalendarFlags(d.date);
      let mult = 1;
      if (flags.isPayday) mult *= 1.15;
      if (flags.isWeekend) mult *= 1.08;
      const pred = Number((priorAvg * mult).toFixed(1));
      const actual = Number(d.actual.toFixed(1));
      const errPct = actual > 0 ? Math.round((Math.abs(actual - pred) / actual) * 100) : pred === 0 ? 0 : 100;
      return { date: d.date, predicted: pred, baseline: Number(priorAvg.toFixed(1)), actual, errorPercent: Math.min(100, errPct) };
    });
    accuracyMode = 'backtest';
  }

  const totalAct = accuracyPoints.reduce((s, p) => s + p.actual, 0);
  const totalAbsErr = accuracyPoints.reduce((s, p) => s + Math.abs(p.actual - p.predicted), 0);
  const wape = totalAct > 0 ? totalAbsErr / totalAct : null;
  const realAccuracyPercent = wape !== null ? Math.round(Math.max(0, Math.min(99, (1 - wape) * 100))) : avgConfidence;

  if (baselineAccuracyPercent === null && accuracyPoints.some((p) => p.baseline != null)) {
    const baseAbs = accuracyPoints.reduce((s, p) => s + Math.abs(p.actual - (p.baseline ?? p.predicted)), 0);
    const baseWape = totalAct > 0 ? baseAbs / totalAct : null;
    if (baseWape !== null) {
      baselineWapePercent = Number((baseWape * 100).toFixed(1));
      baselineAccuracyPercent = Math.round(Math.max(0, Math.min(99, (1 - baseWape) * 100)));
    }
  }

  const sortedAnomalies = anomalies
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore))
    .slice(0, 8);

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
      activeShiftsCount: activeShiftsToday,
    },
    multiTarget: {
      timesfmUsed: timesfmActive,
      capacityForecast: {
        currentUtilizationPercent: totalSlots > 0 ? Math.round((usedSlots / totalSlots) * 100) : 0,
        projectedEndUtilizationPercent: multiTargetDaily[multiTargetDaily.length - 1]?.utilizationPercent ?? 0,
        peakUtilizationPercent,
        daysUntil85Percent,
        daysUntilFull,
        avgUnitsPerSlot,
      },
      inboundForecast: {
        totalPredictedUnits: totalPredInboundUnits,
        avgDailyUnits: Math.round(totalPredInboundUnits / Math.max(1, horizon)),
      },
      outboundWorkloadForecast: {
        totalPredictedOrders: totalPredOutboundOrders,
        avgDailyOrders,
        peakOrderDay,
        avgMinsPerOrder,
        maxRecommendedStaff,
        activeShiftsToday,
        staffGap: Math.max(0, maxRecommendedStaff - activeShiftsToday),
      },
      dockForecast: {
        congestionRisk: dockCongestionRisk,
        peakDockDay,
      },
      dailySeries: multiTargetDaily,
    },
    accuracyTracking: {
      mode: accuracyMode,
      realAccuracyPercent,
      wapePercent: wape !== null ? Number((wape * 100).toFixed(1)) : null,
      baselineAccuracyPercent,
      baselineWapePercent,
      accuracyLiftPercent:
        realAccuracyPercent !== null && baselineAccuracyPercent !== null
          ? realAccuracyPercent - baselineAccuracyPercent
          : null,
      intervalCoveragePercent,
      sampleDays: accuracyPoints.length,
      points: accuracyPoints,
    },
    anomalies: sortedAnomalies,
  };

  // Antrean Keputusan Manajer (terurut urgensi & probabilitas stockout)
  const decisionQueue = [];
  for (const row of netStockAlerts) {
    if (row.stockHealth === 'critical' || row.stockHealth === 'reorder_soon') {
      const isCrit = row.stockHealth === 'critical';
      const lossRisk = Math.round(Math.max(0, row.dailyUsage * Math.max(1, row.leadTimeDays) - row.netStock) * row.sellPrice);
      decisionQueue.push({
        id: `po-${row.sku}`,
        severity: isCrit ? 'critical' : 'warning',
        category: isCrit ? 'Wajib PO Segera' : 'Jadwalkan PO',
        sku: row.sku,
        title: `${row.name} (${row.sku})`,
        drivers: row.drivers || [],
        stockoutProbability: row.stockoutProbability,
        revenueAtRisk: lossRisk,
        reason:
          row.daysLeftP50 !== null
            ? `Stok bersih ${row.netStock} ${row.unit} (peluang habis ${row.stockoutProbability}% dlm ${row.leadTimeDays + 2}h · rentang ${row.daysLeftP90 ?? row.daysLeft}–${row.daysLeftP50} hari). Pesan maks ${row.orderByDate || 'hari ini'}.`
            : `Stok bersih ${row.netStock} ${row.unit} di bawah batas aman (${row.recommendedSafetyStock}).`,
        actionLabel: `Buat PO +${row.recommendedOrderQty}`,
        actionType: 'create_po',
        poPrefill: {
          supplier: row.supplierName !== '-' ? row.supplierName : '',
          notes: `Auto-rekomendasi AI Forecast (${horizon}h, P80): ${row.sku} (Kelas ${row.abcClass}, peluang stockout ${row.stockoutProbability}%).`,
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
      drivers: ov.drivers || ['Stok > 45 hari'],
      reason: `Stok ${ov.netStock} ${ov.unit} cukup ${ov.daysLeft} hari. Modal mengendap ~Rp ${Math.round(ov.overstockCapital).toLocaleString('id-ID')}; tunda PO baru.`,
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

  const totalProjectedDemand = Math.round(forecastDays.reduce((s, d) => s + d.predicted, 0));
  const urgentOrderCount = netStockAlerts.filter((a) => a.orderNow).length;
  const executiveSummary =
    `Dalam ${horizon} hari ke depan, ${timesfmActive ? 'TimesFM 2.5' : 'model statistik'} memproyeksikan total permintaan keluar sekitar ${totalProjectedDemand.toLocaleString('id-ID')} unit ` +
    `(${upcomingWeekendDays} hari akhir pekan & ${upcomingPaydayDays} hari periode Payday). ` +
    (urgentOrderCount > 0 ? `${urgentOrderCount} SKU perlu segera dibuatkan PO restock. ` : 'Stok bersih mayoritas produk masih aman. ') +
    (sortedAnomalies.length > 0 ? `Terdeteksi ${sortedAnomalies.length} anomali transaksi terbaru.` : '');

  return {
    success: true,
    timesfmActive,
    modelId,
    horizon,
    lookbackDays,
    fallbackReason: timesfmError,
    engineMeta: {
      timesfmActive,
      modelId,
      inferenceMs,
      cached: modelCached,
      generatedAt,
      fallbackReason: timesfmError,
    },
    executiveSummary,
    demandTimeline: { historyDays, forecastDays },
    summary: {
      critical: atRisk.filter((p) => p.current === 0 || (p.daysLeft !== null && p.daysLeft <= 4)).length,
      atRiskCount: atRisk.length,
      actions: atRisk.length,
      modeledCount: modeled.length,
      forecastAccuracy: realAccuracyPercent ?? avgConfidence,
    },
    forecast,
    atRisk,
    modeledProducts: modeled,
    managerInsights,
  };
}

exports.computeForecastPayload = computeForecastPayload;

exports.getForecast = async (req, res) => {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await computeForecastPayload({
      tenantId,
      horizon: req.query.horizon,
      lookbackDays: req.query.lookback,
      forceRefresh,
    });
    res.status(200).json(payload);
  } catch (err) {
    console.error('AI forecast error:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal menghitung forecast stok.',
      error: err.message,
    });
  }
};

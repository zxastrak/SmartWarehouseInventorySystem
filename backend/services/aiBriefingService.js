const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { computeForecastPayload } = require('../controllers/aiForecastController');

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 menit
const briefingCache = new Map();

const CANDIDATE_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];

function formatRp(val) {
  return `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;
}

function buildDeterministicBriefing(payload) {
  const mi = payload.managerInsights || {};
  const critical = (mi.netStockAlerts || []).filter((r) => r.stockHealth === 'critical');
  const overstock = (mi.netStockAlerts || []).filter((r) => r.stockHealth === 'overstock');
  const riskySuppliers = (mi.supplierReliability || []).filter((s) => s.score < 85);
  const mt = mi.multiTarget || {};
  const cap = mt.capacityForecast || {};
  const wk = mt.outboundWorkloadForecast || {};
  const dock = mt.dockForecast || {};
  const totalDemand = Math.round((payload.demandTimeline?.forecastDays || []).reduce((s, d) => s + (Number(d.predicted) || 0), 0));

  const highlights = [];

  if (critical.length > 0) {
    const top = critical[0];
    const supMatch = riskySuppliers.find((s) => s.name === top.supplierName);
    const rangeText =
      top.daysLeftP90 != null && top.daysLeftP50 != null && top.daysLeftP90 !== top.daysLeftP50
        ? `${top.daysLeftP90}–${top.daysLeftP50} hari`
        : `${top.daysLeft ?? 0} hari`;
    highlights.push({
      type: 'risk',
      title: `${critical.length} SKU Kritis Butuh PO Segera`,
      detail: `${top.name} (${top.sku}) memiliki peluang habis ${top.stockoutProbability ?? 80}% dalam ${rangeText} (stok bersih ${top.netStock} ${top.unit}).${supMatch ? ` Waspada: supplier ${supMatch.name} rata-rata telat +${supMatch.avgDelayDays} hari.` : ''}`,
      impact: `Estimasi modal restock ${formatRp(mi.procurement?.totalRestockBudget)}`,
      actionSku: top.sku,
    });
  } else {
    highlights.push({
      type: 'opportunity',
      title: 'Ketersediaan Stok Kritis Terkendali',
      detail: `Tidak ada SKU kritis mendesak untuk horizon ${payload.horizon} hari (proyeksi keluar ~${totalDemand.toLocaleString('id-ID')} unit). Fokuskan pengadaan pada jadwal PO reguler.`,
      impact: `PO aktif: ${mi.procurement?.openPoCount || 0} dokumen`,
      actionSku: null,
    });
  }

  const dropAnoms = (mi.anomalies || []).filter((a) => a.type === 'drop');
  if (dropAnoms.length > 0) {
    const d0 = dropAnoms[0];
    highlights.push({
      type: 'opportunity',
      title: `Deteksi Penurunan Demand (${dropAnoms.length} SKU)`,
      detail: `${d0.name} (${d0.sku}) turun di bawah batas P10 TimesFM (${d0.actual} vs ekspektasi ${d0.expected}/hari). Tahan PO tambahan dan evaluasi perputaran buyer.`,
      impact: 'Sinyal turun < P10 (3 hari)',
      actionSku: d0.sku,
    });
  } else if (overstock.length > 0 && (mi.procurement?.totalOverstockCapital || 0) > 0) {
    const topOv = overstock[0];
    highlights.push({
      type: 'opportunity',
      title: `Hemat Modal dari ${overstock.length} SKU Overstock`,
      detail: `${topOv.name} memiliki stok cukup untuk ${topOv.daysLeft} hari. Tunda PO baru dan pertimbangkan promo/bundling untuk membebaskan ruang rak.`,
      impact: `Modal mengendap ${formatRp(mi.procurement?.totalOverstockCapital)}`,
      actionSku: topOv.sku,
    });
  }

  if ((cap.peakUtilizationPercent || 0) >= 80 || (wk.staffGap || 0) > 0 || dock.congestionRisk === 'high') {
    highlights.push({
      type: 'operations',
      title: 'Antisipasi Kapasitas Rak & Beban Operasional',
      detail: `Utilitas rak diproyeksikan memuncak di ${cap.peakUtilizationPercent ?? mi.capacity?.utilizationPercent ?? 0}%${cap.daysUntil85Percent ? ` (menyentuh 85% dalam ${cap.daysUntil85Percent} hari)` : ''}. Puncak beban outbound ~${wk.peakOrderDay?.outboundOrders ?? wk.avgDailyOrders ?? 0} order/hari (estimasi butuh ${wk.maxRecommendedStaff || 1} staf, shift aktif hari ini ${wk.activeShiftsToday || 0}).`,
      impact: `Risiko kepadatan dok: ${dock.congestionRisk === 'high' ? 'Tinggi' : dock.congestionRisk === 'medium' ? 'Sedang' : 'Rendah'}`,
      actionSku: null,
    });
  } else {
    highlights.push({
      type: 'operations',
      title: 'Kapasitas Ruang & Beban Dok Stabil',
      detail: `Utilitas rak diproyeksikan di ${cap.projectedEndUtilizationPercent ?? mi.capacity?.utilizationPercent ?? 0}% akhir periode, dengan rata-rata ${wk.avgDailyOrders ?? 0} order outbound/hari dan ${mi.capacity?.freeSlots ?? 0} slot kosong.`,
      impact: `Rekomendasi staf harian: ${wk.maxRecommendedStaff || 1} orang`,
      actionSku: null,
    });
  }

  if (riskySuppliers.length > 0) {
    const worst = [...riskySuppliers].sort((a, b) => a.score - b.score)[0];
    highlights.push({
      type: 'supplier',
      title: `Evaluasi Lead Time ${worst.name}`,
      detail: `Skor reliabilitas ${worst.score}/100 dengan rata-rata keterlambatan +${worst.avgDelayDays} hari (prediksi lead time aktual ${worst.predictedLeadTimeDays} hari) dan defect ${worst.defectRatePercent}%.`,
      impact: 'Tambahkan buffer jadwal PO lebih awal',
      actionSku: null,
    });
  }

  const headline =
    critical.length > 0
      ? `Prioritas utama ${payload.horizon} hari ke depan: amankan ${critical.length} SKU kritis (estimasi ${formatRp(mi.procurement?.totalRestockBudget)}) sebelum periode sibuk.`
      : `Operasional ${payload.horizon} hari ke depan diproyeksikan stabil (~${totalDemand.toLocaleString('id-ID')} unit keluar) dengan utilitas rak akhir ${cap.projectedEndUtilizationPercent ?? mi.capacity?.utilizationPercent ?? 0}%.`;

  return {
    source: 'deterministic',
    model: 'rule-synthesis',
    generatedAt: new Date().toISOString(),
    headline,
    highlights: highlights.slice(0, 4),
  };
}

function buildCompactContext(payload) {
  const mi = payload.managerInsights || {};
  const mt = mi.multiTarget || {};
  const totalDemand = Math.round((payload.demandTimeline?.forecastDays || []).reduce((s, d) => s + (Number(d.predicted) || 0), 0));

  return {
    horizonDays: payload.horizon,
    engine: payload.timesfmActive ? 'TimesFM 2.5' : 'Statistik',
    projectedDemandUnits: totalDemand,
    accuracyPercent: mi.accuracyTracking?.realAccuracyPercent ?? payload.summary?.forecastAccuracy ?? null,
    baselineAccuracyPercent: mi.accuracyTracking?.baselineAccuracyPercent ?? null,
    intervalCoveragePercent: mi.accuracyTracking?.intervalCoveragePercent ?? null,
    seasonal: {
      upcomingWeekendDays: mi.seasonalPatterns?.upcomingWeekendDays || 0,
      upcomingPaydayDays: mi.seasonalPatterns?.upcomingPaydayDays || 0,
      upcomingHolidayDays: mi.seasonalPatterns?.upcomingHolidayDays || 0,
    },
    criticalSkus: (mi.netStockAlerts || [])
      .filter((r) => r.stockHealth === 'critical')
      .slice(0, 5)
      .map((r) => ({
        sku: r.sku,
        name: r.name,
        netStock: r.netStock,
        unit: r.unit,
        daysLeftP90: r.daysLeftP90,
        daysLeftP50: r.daysLeftP50,
        stockoutProbability: r.stockoutProbability,
        leadTimeDays: r.leadTimeDays,
        recommendedOrderQty: r.recommendedOrderQty,
        supplierName: r.supplierName,
        drivers: r.drivers || [],
      })),
    demandDrops: (mi.anomalies || [])
      .filter((a) => a.type === 'drop')
      .slice(0, 3)
      .map((a) => ({ sku: a.sku, name: a.name, actual: a.actual, expected: a.expected })),
    overstockCount: (mi.netStockAlerts || []).filter((r) => r.stockHealth === 'overstock').length,
    overstockCapitalRp: Math.round(mi.procurement?.totalOverstockCapital || 0),
    totalRestockBudgetRp: Math.round(mi.procurement?.totalRestockBudget || 0),
    capacity: {
      currentUtilPct: mt.capacityForecast?.currentUtilizationPercent ?? mi.capacity?.utilizationPercent ?? 0,
      projectedEndUtilPct: mt.capacityForecast?.projectedEndUtilizationPercent ?? 0,
      peakUtilPct: mt.capacityForecast?.peakUtilizationPercent ?? 0,
      daysUntil85Pct: mt.capacityForecast?.daysUntil85Percent ?? null,
      freeSlots: mi.capacity?.freeSlots ?? 0,
    },
    workload: {
      avgDailyOrders: mt.outboundWorkloadForecast?.avgDailyOrders ?? 0,
      peakOrderDay: mt.outboundWorkloadForecast?.peakOrderDay?.date ?? null,
      peakOrders: mt.outboundWorkloadForecast?.peakOrderDay?.outboundOrders ?? 0,
      maxRecommendedStaff: mt.outboundWorkloadForecast?.maxRecommendedStaff ?? 1,
      activeShiftsToday: mt.outboundWorkloadForecast?.activeShiftsToday ?? 0,
      dockCongestionRisk: mt.dockForecast?.congestionRisk ?? 'low',
    },
    riskySuppliers: (mi.supplierReliability || [])
      .filter((s) => s.score < 85)
      .slice(0, 3)
      .map((s) => ({
        name: s.name,
        score: s.score,
        avgDelayDays: s.avgDelayDays,
        predictedLeadTimeDays: s.predictedLeadTimeDays,
        defectRatePercent: s.defectRatePercent,
      })),
    anomaliesCount: (mi.anomalies || []).length,
  };
}

async function synthesizeWithGemini(payload) {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    try {
      require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
    } catch (_) {}
  }
  const apiKey = process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
  if (!apiKey) return null;

  const genAI = new GoogleGenerativeAI(apiKey);
  const compact = buildCompactContext(payload);

  const prompt = `Kamu adalah Chief Warehouse Intelligence Analyst untuk SUSUNO WMS.
Analisis data lintas-sinyal berikut (gabungan prediksi demand TimesFM, kapasitas rak, beban order/staf, risiko dok, supplier, dan overstock) lalu hasilkan briefing keputusan eksekutif yang tajam, spesifik, dan langsung bisa ditindaklanjuti Manajer Gudang.

DATA LIVE:
${JSON.stringify(compact)}

ATURAN KETAT:
1. Hanya gunakan angka dan nama SKU/supplier yang ada di DATA LIVE. Jangan mengarang angka atau SKU baru.
2. Hubungkan lintas sinyal bila relevan (misal: SKU kritis + supplier sering telat + periode Payday + kapasitas rak).
3. Bahasa Indonesia profesional, ringkas, tanpa basa-basi.
4. Kembalikan HANYA JSON valid (tanpa markdown fence) dengan struktur persis:
{
  "headline": "1 kalimat ringkasan strategis paling penting (maks 160 karakter)",
  "highlights": [
    {
      "type": "risk" | "opportunity" | "operations" | "supplier",
      "title": "Judul singkat 4-8 kata",
      "detail": "Penjelasan alasan lintas-sinyal + rekomendasi aksi konkret (maks 2 kalimat)",
      "impact": "Dampak angka singkat (misal: Modal Rp X / Kapasitas Y% / +Z hari telat)",
      "actionSku": "SKU terkait jika ada, atau null"
    }
  ]
}
Berikan tepat 3 sampai 4 item dalam highlights.`;

  for (const modelName of CANDIDATE_MODELS) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          maxOutputTokens: 700,
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      });
      const result = await model.generateContent(prompt);
      const rawText = result.response.text().trim();
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed.headline === 'string' && Array.isArray(parsed.highlights) && parsed.highlights.length > 0) {
        return {
          source: 'gemini',
          model: modelName,
          generatedAt: new Date().toISOString(),
          headline: parsed.headline.trim(),
          highlights: parsed.highlights.slice(0, 4).map((h) => ({
            type: ['risk', 'opportunity', 'operations', 'supplier'].includes(h.type) ? h.type : 'operations',
            title: String(h.title || '').trim(),
            detail: String(h.detail || '').trim(),
            impact: String(h.impact || '').trim(),
            actionSku: h.actionSku ? String(h.actionSku).trim() : null,
          })),
        };
      }
    } catch (_) {
      // Lanjut ke kandidat model berikutnya
    }
  }
  return null;
}

exports.getBriefing = async (req, res) => {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const horizon = Math.max(1, Math.min(60, Number(req.body?.horizon ?? req.query?.horizon) || 14));
    const lookback = Math.max(7, Math.min(90, Number(req.body?.lookback ?? req.query?.lookback) || 90));
    const forceRefresh = Boolean(req.body?.refresh || req.query?.refresh === '1' || req.query?.refresh === 'true');
    const cacheKey = `${tenantId}:${horizon}:${lookback}`;

    const cached = briefingCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return res.status(200).json({ success: true, cached: true, ...cached.data });
    }

    const forecastPayload = await computeForecastPayload({
      tenantId,
      horizon,
      lookbackDays: lookback,
      forceRefresh,
    });
    const llmBriefing = await synthesizeWithGemini(forecastPayload);
    const data = llmBriefing || buildDeterministicBriefing(forecastPayload);

    briefingCache.set(cacheKey, { ts: Date.now(), data });
    return res.status(200).json({
      success: true,
      cached: false,
      engineMeta: forecastPayload.engineMeta || null,
      ...data,
    });
  } catch (err) {
    console.error('AI briefing error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal menyusun AI Executive Briefing.',
      error: err.message,
    });
  }
};

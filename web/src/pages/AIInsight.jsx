import { typeOf } from "../utils/productTypes.js";
import React, { useEffect, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import MetricCard from "../components/MetricCard.jsx";
import { buildInventoryInsights } from "../utils/aiInsights.js";
import { aiApi } from "../utils/api.js";
import { isActiveInventoryItem } from "../data/inventory.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/aiInsight.css";

function AIInsight({ manager, warehouse, items, movements = [], onReview, onCreatePO, onNavigate, onSignOut }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [remoteForecast, setRemoteForecast] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(true);
  const [horizon, setHorizon] = useState(14);
  const [lookback, setLookback] = useState(90);
  const [matrixFilter, setMatrixFilter] = useState("ALL");
  const [showAllMatrix, setShowAllMatrix] = useState(false);
  const [showAllPayday, setShowAllPayday] = useState(false);
  const [showAllWeekend, setShowAllWeekend] = useState(false);
  const [expandedSku, setExpandedSku] = useState(null);
  const [insightTab, setInsightTab] = useState("anomalies");
  const [selectedChartSku, setSelectedChartSku] = useState("ALL");
  const [whatIfMultiplier, setWhatIfMultiplier] = useState(1);
  const [hoveredPoint, setHoveredPoint] = useState(null);

  useEffect(() => {
    let active = true;
    setForecastLoading(true);
    aiApi
      .getForecast(horizon, lookback)
      .then((res) => {
        if (active && res?.success) setRemoteForecast(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setForecastLoading(false);
      });
    return () => {
      active = false;
    };
  }, [items?.length, movements?.length, horizon, lookback]);

  const activeItems = (items || []).filter(isActiveInventoryItem);
  const localData = buildInventoryInsights(activeItems, movements);
  const data = remoteForecast?.success
    ? {
        atRisk: Array.isArray(remoteForecast.atRisk) ? remoteForecast.atRisk : localData.atRisk,
        forecast: Array.isArray(remoteForecast.forecast) && remoteForecast.forecast.length > 0 ? remoteForecast.forecast : localData.forecast,
        modeledProducts: Array.isArray(remoteForecast.modeledProducts) ? remoteForecast.modeledProducts : localData.modeled,
        forecastAccuracy: remoteForecast.summary?.forecastAccuracy ?? null,
        timesfmActive: Boolean(remoteForecast.timesfmActive),
        modelId: remoteForecast.modelId || "TimesFM",
        executiveSummary: remoteForecast.executiveSummary || "",
        demandTimeline: remoteForecast.demandTimeline || null,
        managerInsights: remoteForecast.managerInsights || null,
      }
    : {
        ...localData,
        modeledProducts: localData.modeled || [],
        forecastAccuracy: null,
        timesfmActive: false,
        modelId: "Heuristik Lokal",
        executiveSummary: "",
        demandTimeline: null,
        managerInsights: null,
      };

  const mi = data.managerInsights;
  const formatRp = (val) => `Rp ${Math.round(Number(val) || 0).toLocaleString("id-ID")}`;
  const warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const date = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date());

  const horizonLabel = horizon === 7 ? "1 Minggu" : horizon === 14 ? "2 Minggu" : horizon === 30 ? "1 Bulan" : `${horizon} Hari`;
  const lookbackLabel = lookback === 90 ? "3 Bulan Terakhir" : lookback === 30 ? "1 Bulan Terakhir" : "2 Minggu Terakhir";

  const formatShortDate = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(`${iso}T00:00:00`));
  };

  const addDaysIso = (days) => {
    const base = new Date(
      new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date()) +
        "T00:00:00+07:00"
    );
    const dt = new Date(base.getTime() + Math.max(0, days) * 86400000);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  };

  // Hitung ulang seluruh matriks keputusan SKU secara reaktif terhadap skenario What-If
  const baseAlertRows = mi?.netStockAlerts?.length ? mi.netStockAlerts : data.modeledProducts;
  const simMatrixRows = baseAlertRows
    .map((row) => {
      const modeledRef = data.modeledProducts.find((m) => m.sku === row.sku);
      const baseDaily = Number(row.dailyUsage ?? modeledRef?.dailyUsage ?? 0);
      const simDaily = Number((baseDaily * whatIfMultiplier).toFixed(2));
      const leadTimeDays = Number(row.leadTimeDays ?? modeledRef?.leadTimeDays ?? 3);
      const current = Number(row.current ?? 0);
      const incomingQty = Number(row.incomingQty ?? 0);
      const reservedQty = Number(row.reservedQty ?? 0);
      const netStock = row.netStock !== undefined ? Number(row.netStock) : current + incomingQty - reservedQty;
      const reorder = Number(row.reorder ?? 15);
      const costPrice = Number(row.costPrice ?? modeledRef?.costPrice ?? 0);
      const sellPrice = Number(row.sellPrice ?? modeledRef?.sellPrice ?? 0);
      const simSafety = Math.max(reorder, Math.ceil(simDaily * (leadTimeDays + 5)));
      const simTarget = Math.max(simSafety, Math.ceil(simDaily * (horizon + leadTimeDays)));
      const simOrderQty = Math.max(0, simTarget - netStock);
      const simDaysLeft = simDaily > 0 ? Math.max(0, Math.round(netStock / simDaily)) : row.daysLeft ?? null;
      const simOrderByDays = simDaysLeft !== null ? Math.max(0, simDaysLeft - leadTimeDays) : null;
      const simOrderByDate = simOrderByDays !== null && simOrderQty > 0 ? addDaysIso(simOrderByDays) : null;

      const isCritical = netStock <= reorder || (simDaysLeft !== null && simDaysLeft <= leadTimeDays + 2);
      const isReorderSoon = !isCritical && simOrderQty > 0 && simDaysLeft !== null && simDaysLeft <= horizon + leadTimeDays;
      const isOverstock = !isCritical && !isReorderSoon && simDaysLeft !== null && simDaysLeft > 45 && netStock > simTarget * 1.4;
      const stockHealth = isCritical ? "critical" : isReorderSoon ? "reorder_soon" : isOverstock ? "overstock" : "healthy";
      const overstockUnits = isOverstock ? Math.max(0, netStock - Math.ceil(simDaily * 45)) : 0;

      return {
        ...row,
        abcClass: row.abcClass || modeledRef?.abcClass || "C",
        rack: row.rack || modeledRef?.rack || "Unassigned",
        unit: row.unit || modeledRef?.unit || "pcs",
        supplierName: row.supplierName || modeledRef?.supplierName || "-",
        peakTrigger: row.peakTrigger || modeledRef?.peakTrigger || "Stabil",
        confidence: row.confidence ?? modeledRef?.confidence ?? null,
        category: row.category || modeledRef?.category || typeOf(row),
        leadTimeDays,
        current,
        incomingQty,
        reservedQty,
        netStock,
        reorder,
        costPrice,
        sellPrice,
        simDaily,
        simSafety,
        simTarget,
        simOrderQty,
        simDaysLeft,
        simOrderByDays,
        simOrderByDate,
        stockHealth,
        simEstimatedCost: simOrderQty * costPrice,
        simPotentialRevenue: simOrderQty * sellPrice,
        simOverstockCapital: overstockUnits * costPrice,
      };
    })
    .sort((a, b) => {
      const rank = { critical: 0, reorder_soon: 1, healthy: 2, overstock: 3 };
      return (rank[a.stockHealth] ?? 4) - (rank[b.stockHealth] ?? 4) || (a.simDaysLeft ?? 999) - (b.simDaysLeft ?? 999);
    });

  const simCriticalRows = simMatrixRows.filter((r) => r.stockHealth === "critical");
  const simNeedsPoRows = simMatrixRows.filter((r) => r.stockHealth === "critical" || r.stockHealth === "reorder_soon");
  const simOverstockRows = simMatrixRows.filter((r) => r.stockHealth === "overstock");
  const simClassARows = simMatrixRows.filter((r) => r.abcClass === "A");
  const simTotalBudget = simMatrixRows.filter((r) => r.simOrderQty > 0).reduce((s, r) => s + r.simEstimatedCost, 0);
  const simTotalPotentialRev = simMatrixRows.filter((r) => r.simOrderQty > 0).reduce((s, r) => s + r.simPotentialRevenue, 0);
  const simOverstockCapital = simOverstockRows.reduce((s, r) => s + r.simOverstockCapital, 0);

  // Kelompokkan saran PO per supplier (reaktif terhadap What-If)
  const simPoBySupplier = (() => {
    const map = new Map();
    for (const r of simMatrixRows) {
      if (r.simOrderQty <= 0 || !r.supplierName || r.supplierName === "-") continue;
      if (!map.has(r.supplierName)) {
        map.set(r.supplierName, {
          supplierName: r.supplierName,
          leadTimeDays: r.leadTimeDays,
          totalCost: 0,
          urgentCount: 0,
          items: [],
        });
      }
      const grp = map.get(r.supplierName);
      grp.totalCost += r.simEstimatedCost;
      if (r.stockHealth === "critical") grp.urgentCount++;
      grp.items.push({
        sku: r.sku,
        name: r.name,
        quantity: r.simOrderQty,
        unitPrice: r.costPrice,
        unit: r.unit,
        stockHealth: r.stockHealth,
        orderByDate: r.simOrderByDate,
      });
    }
    return Array.from(map.values()).sort((a, b) => b.urgentCount - a.urgentCount || b.totalCost - a.totalCost);
  })();

  // Antrean Keputusan Hari Ini (reaktif terhadap What-If)
  const simDecisionQueue = [
    ...simNeedsPoRows.map((r) => ({
      id: `po-${r.sku}`,
      severity: r.stockHealth === "critical" ? "critical" : "warning",
      category: r.stockHealth === "critical" ? "Wajib PO Segera" : "Jadwalkan PO",
      sku: r.sku,
      title: `${r.name} (${r.sku})`,
      reason:
        r.simDaysLeft !== null
          ? `Stok bersih ${r.netStock} ${r.unit} habis dalam ${r.simDaysLeft} hari (lead time ${r.leadTimeDays}h). Pesan maks ${formatShortDate(r.simOrderByDate) || "hari ini"}.`
          : `Stok bersih ${r.netStock} ${r.unit} di bawah batas aman (${r.simSafety}).`,
      actionLabel: `Buat PO +${r.simOrderQty}`,
      actionType: "create_po",
      poPrefill: {
        supplier: r.supplierName !== "-" ? r.supplierName : "",
        notes: `Rekomendasi AI Forecast (${horizonLabel}${whatIfMultiplier > 1 ? `, skenario +${Math.round((whatIfMultiplier - 1) * 100)}%` : ""}): ${r.sku}.`,
        products: [{ sku: r.sku, name: r.name, quantity: r.simOrderQty, unitPrice: r.costPrice, unit: r.unit }],
      },
    })),
    ...simOverstockRows.slice(0, 3).map((ov) => ({
      id: `over-${ov.sku}`,
      severity: "info",
      category: "Overstock / Modal Mengendap",
      sku: ov.sku,
      title: `${ov.name} (${ov.sku})`,
      reason: `Stok ${ov.netStock} ${ov.unit} cukup ${ov.simDaysLeft} hari. Modal mengendap ~${formatRp(ov.simOverstockCapital)}; tunda PO baru.`,
      actionLabel: "Cek Rak & Stok",
      actionType: "inspect_inventory",
    })),
    ...(mi?.supplierReliability || [])
      .filter((s) => s.score < 85)
      .slice(0, 2)
      .map((sup) => ({
        id: `sup-${sup.supplierId}`,
        severity: "warning",
        category: "Risiko Pemasok",
        sku: null,
        title: sup.name,
        reason: `Skor reliabilitas ${sup.score}/100 (telat rata-rata ${sup.avgDelayDays}h, defect ${sup.defectRatePercent}%).`,
        actionLabel: "Evaluasi Pemasok",
        actionType: "open_suppliers",
      })),
  ].slice(0, 8);

  const filteredMatrix = simMatrixRows.filter((row) => {
    const q = query.trim().toLowerCase();
    const matchText = !q || `${row.name} ${row.sku} ${row.rack} ${row.supplierName}`.toLowerCase().includes(q);
    if (!matchText) return false;
    if (matrixFilter === "PO") return row.stockHealth === "critical" || row.stockHealth === "reorder_soon";
    if (matrixFilter === "OVERSTOCK") return row.stockHealth === "overstock";
    if (matrixFilter === "CLASS_A") return row.abcClass === "A";
    return true;
  });
  const visibleMatrix = showAllMatrix ? filteredMatrix : filteredMatrix.slice(0, 8);

  // Data grafik time-series (histori + proyeksi AI + pita P10-P90)
  const selectedProd = selectedChartSku !== "ALL" ? data.modeledProducts.find((p) => p.sku === selectedChartSku) : null;
  const rawHistorySeries = selectedProd
    ? (selectedProd.recentHistory || []).map((val, idx) => ({
        date: data.demandTimeline?.historyDays?.[idx]?.date || `H-${lookback - idx}`,
        actual: Number(val) || 0,
      }))
    : data.demandTimeline?.historyDays || [];
  const rawForecastSeries = selectedProd
    ? (selectedProd.pointForecast || []).map((val, idx) => {
        const baseMeta = data.demandTimeline?.forecastDays?.[idx] || {};
        const pred = Number(val) || 0;
        const low = Number(selectedProd.lowerBand?.[idx] ?? pred * 0.78);
        const high = Number(selectedProd.upperBand?.[idx] ?? pred * 1.22);
        return {
          date: baseMeta.date || `+${idx + 1}h`,
          predicted: Number((pred * whatIfMultiplier).toFixed(1)),
          lower: Number((low * whatIfMultiplier).toFixed(1)),
          upper: Number((high * whatIfMultiplier).toFixed(1)),
          isWeekend: Boolean(baseMeta.isWeekend),
          isPayday: Boolean(baseMeta.isPayday),
        };
      })
    : (data.demandTimeline?.forecastDays || []).map((d) => ({
        ...d,
        predicted: Number((d.predicted * whatIfMultiplier).toFixed(1)),
        lower: Number((d.lower * whatIfMultiplier).toFixed(1)),
        upper: Number((d.upper * whatIfMultiplier).toFixed(1)),
      }));

  const chartSeries = [
    ...rawHistorySeries.map((d, i) => ({ ...d, kind: "actual", idx: i })),
    ...rawForecastSeries.map((d, i) => ({ ...d, kind: "forecast", idx: rawHistorySeries.length + i })),
  ];
  const chartMaxVal = Math.max(5, ...chartSeries.map((d) => (d.kind === "actual" ? d.actual : d.upper || d.predicted || 0)));
  const yCeiling = Math.ceil(chartMaxVal * 1.15);
  const plotLeft = 52;
  const plotWidth = 720;
  const plotBottom = 225;
  const plotHeight = 170;
  const totalCols = Math.max(2, chartSeries.length);
  const xAt = (i) => plotLeft + (i / (totalCols - 1)) * plotWidth;
  const yAt = (v) => plotBottom - (Math.max(0, v) / yCeiling) * plotHeight;
  const splitIdx = Math.max(0, rawHistorySeries.length - 1);

  const actualPoints = rawHistorySeries.map((d, i) => `${xAt(i)},${yAt(d.actual)}`).join(" ");
  const forecastPointsArr = rawForecastSeries.map((d, i) => [xAt(rawHistorySeries.length + i), yAt(d.predicted)]);
  const anchorPoint = rawHistorySeries.length > 0 ? [[xAt(splitIdx), yAt(rawHistorySeries[splitIdx].actual)]] : [];
  const forecastLine = [...anchorPoint, ...forecastPointsArr].map(([x, y]) => `${x},${y}`).join(" ");
  const bandPolygon =
    rawForecastSeries.length > 0
      ? [
          ...rawForecastSeries.map((d, i) => `${xAt(rawHistorySeries.length + i)},${yAt(d.upper)}`),
          ...[...rawForecastSeries].reverse().map((d, i) => `${xAt(rawHistorySeries.length + rawForecastSeries.length - 1 - i)},${yAt(d.lower)}`),
        ].join(" ")
      : "";

  function handleDecisionAction(dec) {
    if (dec.actionType === "create_po" && dec.poPrefill && typeof onCreatePO === "function") {
      onCreatePO(dec.poPrefill);
      return;
    }
    if (dec.actionType === "open_suppliers") {
      onNavigate?.("suppliers");
      return;
    }
    if (dec.sku) {
      onReview?.({ sku: dec.sku, kind: "restock" });
    }
  }

  function handleCreateSinglePO(row) {
    if (typeof onCreatePO === "function") {
      onCreatePO({
        supplier: row.supplierName !== "-" ? row.supplierName : "",
        notes: `Rekomendasi AI Forecast (${horizonLabel}): ${row.sku} (Kelas ${row.abcClass}, estimasi habis ${row.simDaysLeft ?? "-"} hari).`,
        products: [
          {
            sku: row.sku,
            name: row.name,
            quantity: Math.max(1, row.simOrderQty || row.simSafety - row.netStock || 10),
            unitPrice: row.costPrice,
            unit: row.unit,
          },
        ],
      });
    } else if (row.sku) {
      onReview?.({ sku: row.sku, kind: "restock" });
    }
  }

  function navigate(label) {
    if (label === "Warehouse Layout") {
      onNavigate?.("warehouse-layout");
      return;
    }
    if (label === "Suppliers") {
      onNavigate("suppliers");
      return;
    }
    if (label === "Staff Management" || label === "Settings") {
      onNavigate(label === "Settings" ? "settings" : "staff-management");
      return;
    }
    const routes = {
      Dashboard: "dashboard",
      Inventory: "inventory",
      Inbound: "inbound",
      Outbound: "outbound",
      "AI Insight": "ai-insight",
      "Purchase Orders": "purchase-orders",
      Suppliers: "suppliers",
      Buyers: "buyers",
      Reports: "reports",
      "Audit Trail": "audit-trail",
    };
    if (label === "AI Insight") {
      setQuery("");
      setMatrixFilter("ALL");
      setNotice("");
    } else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label}`);
  }

  const healthMeta = {
    critical: { label: "Wajib PO", cls: "is-bad" },
    reorder_soon: { label: "Segera PO", cls: "is-warn" },
    overstock: { label: "Overstock", cls: "is-blue" },
    healthy: { label: "Aman", cls: "is-good" },
  };

  return (
    <div className="dashboard-layout">
      <DashboardSidebar
        activePage="AI Insight"
        warehouseName={warehouseName}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={navigate}
      />
      <div className="dashboard-main">
        <WarehouseHeader
          onViewProfile={() => onNavigate("settings-profile")}
          manager={manager}
          search={query}
          onSearch={setQuery}
          onMenu={() => setNavOpen(true)}
          onSignOut={onSignOut}
          onAlerts={() => setMatrixFilter("PO")}
        />
        <main className="dashboard-content ai-insight-content">
          <div className="dashboard-intro">
            <div>
              <p>WAREHOUSE DECISION INTELLIGENCE</p>
              <h1>{t("ai.title")}</h1>
              <p className="ai-description">
                Proyeksi kebutuhan stok, batas waktu pemesanan (lead time), anggaran PO, dan deteksi anomali untuk keputusan cepat manajer.
              </p>
            </div>
            <div className="dashboard-date">
              <p>{date}</p>
              <p>{warehouseName}</p>
            </div>
          </div>

          {data.executiveSummary && (
            <div className="ai-exec-banner" role="status">
              <span className={`ai-score-pill ${data.timesfmActive ? "is-good" : "is-blue"}`}>
                {data.timesfmActive ? "TimesFM 2.5 Aktif" : "Analisis Statistik"}
              </span>
              <p>
                {data.executiveSummary}
                {whatIfMultiplier > 1
                  ? ` (Simulasi What-If +${Math.round((whatIfMultiplier - 1) * 100)}% aktif: ${simNeedsPoRows.length} SKU perlu PO dengan estimasi modal ${formatRp(simTotalBudget)}.)`
                  : ""}
              </p>
            </div>
          )}

          <section className="susuno-metrics" aria-label="KPI Keputusan Manajer">
            {[
              [
                formatRp(simTotalBudget),
                `Modal Restock (${horizonLabel})`,
                `${simNeedsPoRows.length} SKU perlu dijadwalkan PO`,
                simNeedsPoRows.length > 0 ? "sand" : "green",
                "chart",
              ],
              [
                simCriticalRows.length,
                "SKU Wajib PO Segera",
                whatIfMultiplier > 1
                  ? `Skenario lonjakan +${Math.round((whatIfMultiplier - 1) * 100)}%`
                  : "Stok di bawah batas aman / lead time",
                simCriticalRows.length > 0 ? "rose" : "green",
                "warning",
              ],
              [
                formatRp(simOverstockCapital),
                "Modal Mengendap (Overstock)",
                `${simOverstockRows.length} SKU stok > 45 hari`,
                simOverstockRows.length > 0 ? "neutral" : "green",
                "box",
              ],
              [
                mi?.capacity ? `${mi.capacity.utilizationPercent}%` : data.forecastAccuracy != null ? `${data.forecastAccuracy}%` : "-",
                "Utilitas Rak & Akurasi",
                mi?.capacity
                  ? `${mi.capacity.freeSlots} slot kosong · Akurasi ${data.forecastAccuracy ?? "-"}%`
                  : forecastLoading
                  ? "Memuat model..."
                  : "Backtest historis",
                "green",
                "bell",
              ],
            ].map(([value, label, caption, tone, icon]) => (
              <MetricCard key={label} label={label} value={value} icon={icon} tone={tone} caption={caption} />
            ))}
          </section>

          <div className="ai-insight-grid">
            <section className="dashboard-card ai-forecast">
              <div className="ai-card-heading ai-demand-heading">
                <div>
                  <h2>Proyeksi Permintaan Barang ({horizonLabel})</h2>
                  <p>
                    Histori aktual {lookbackLabel.toLowerCase()} vs prediksi AI ({horizonLabel.toLowerCase()}) + rentang keyakinan (P10–P90).
                  </p>
                </div>
                <div className="ai-chart-controls">
                  <select
                    className="ai-sku-select"
                    aria-label="Filter produk grafik"
                    value={selectedChartSku}
                    onChange={(e) => {
                      setSelectedChartSku(e.target.value);
                      setHoveredPoint(null);
                    }}
                  >
                    <option value="ALL">Semua Produk (Agregat)</option>
                    {data.modeledProducts.map((p) => (
                      <option key={p.sku} value={p.sku}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="ai-horizon-group" role="group" aria-label="Pilih rentang prediksi">
                    {[
                      [7, "1 Minggu"],
                      [14, "2 Minggu"],
                      [30, "1 Bulan"],
                    ].map(([days, label]) => (
                      <button
                        key={days}
                        type="button"
                        className={`ai-horizon-btn${horizon === days ? " is-active" : ""}`}
                        aria-pressed={horizon === days}
                        onClick={() => setHorizon(days)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="ai-horizon-group" role="group" aria-label="Pilih histori aktual">
                    {[
                      [14, "2 Mgg"],
                      [30, "1 Bln"],
                      [90, "3 Bln"],
                    ].map(([days, label]) => (
                      <button
                        key={days}
                        type="button"
                        className={`ai-horizon-btn${lookback === days ? " is-active" : ""}`}
                        aria-pressed={lookback === days}
                        onClick={() => setLookback(days)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="ai-horizon-group" role="group" aria-label="Simulasi skenario lonjakan">
                    {[
                      [1, "Normal"],
                      [1.25, "+25%"],
                      [1.5, "+50%"],
                      [2, "+100%"],
                    ].map(([mult, lbl]) => (
                      <button
                        key={mult}
                        type="button"
                        className={`ai-horizon-btn${whatIfMultiplier === mult ? " is-active" : ""}`}
                        onClick={() => setWhatIfMultiplier(mult)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="ai-legend">
                <span>
                  <i style={{ background: "#286b5c" }} />
                  Aktual Historis
                </span>
                <span>
                  <i style={{ background: "#3b6998" }} />
                  Prediksi AI
                </span>
                <span>
                  <i style={{ background: "#bfdbfe" }} />
                  Rentang Keyakinan (P10–P90)
                </span>
              </div>

              <div className="ai-chart-wrap">
                <svg viewBox="0 0 800 275" role="img" aria-label="Grafik Proyeksi Permintaan AI">
                  {[0, 0.33, 0.66, 1].map((frac) => {
                    const val = Math.round(yCeiling * frac);
                    const yPos = yAt(val);
                    return (
                      <g key={frac}>
                        <line x1={plotLeft} x2={plotLeft + plotWidth} y1={yPos} y2={yPos} stroke="#e1e6de" strokeDasharray="4 5" />
                        <text x={plotLeft - 8} y={yPos + 4} textAnchor="end">
                          {val}
                        </text>
                      </g>
                    );
                  })}
                  {rawHistorySeries.length > 0 && (
                    <line x1={xAt(splitIdx)} x2={xAt(splitIdx)} y1={plotBottom - plotHeight} y2={plotBottom} stroke="#94a3b8" strokeDasharray="3 3" />
                  )}
                  {rawHistorySeries.length > 0 && (
                    <text x={xAt(splitIdx)} y={plotBottom - plotHeight - 8} textAnchor="middle" fill="#64748b" fontSize="11" fontWeight="700">
                      Hari Ini
                    </text>
                  )}
                  {bandPolygon && <polygon points={bandPolygon} fill="rgba(59, 105, 152, 0.16)" />}
                  {actualPoints && (
                    <polyline
                      points={actualPoints}
                      fill="none"
                      stroke="#286b5c"
                      strokeWidth={chartSeries.length > 45 ? "2" : "3"}
                      strokeLinejoin="round"
                    />
                  )}
                  {forecastLine && (
                    <polyline
                      points={forecastLine}
                      fill="none"
                      stroke="#3b6998"
                      strokeWidth={chartSeries.length > 45 ? "2.2" : "3"}
                      strokeDasharray="6 4"
                      strokeLinejoin="round"
                    />
                  )}
                  {chartSeries.map((pt) => {
                    const cx = xAt(pt.idx);
                    const cy = yAt(pt.kind === "actual" ? pt.actual : pt.predicted);
                    const isPeak = pt.isPayday || pt.isWeekend;
                    const baseR = chartSeries.length > 45 ? (isPeak ? 3 : 2) : isPeak ? 4.5 : 3;
                    return (
                      <g
                        key={`${pt.kind}-${pt.idx}`}
                        onMouseEnter={() => setHoveredPoint(pt)}
                        onClick={() => setHoveredPoint(pt)}
                        style={{ cursor: "pointer" }}
                      >
                        <circle
                          cx={cx}
                          cy={cy}
                          r={hoveredPoint?.idx === pt.idx ? 5.5 : baseR}
                          fill={pt.kind === "actual" ? "#286b5c" : pt.isPayday ? "#b47b2b" : "#3b6998"}
                          stroke="#ffffff"
                          strokeWidth={chartSeries.length > 45 ? "1" : "1.5"}
                        />
                        <circle cx={cx} cy={cy} r="10" fill="transparent" />
                      </g>
                    );
                  })}
                  {chartSeries.length > 0 &&
                    [0, Math.floor(chartSeries.length * 0.25), splitIdx, Math.floor((splitIdx + chartSeries.length - 1) * 0.75), chartSeries.length - 1]
                      .filter((v, i, arr) => arr.indexOf(v) === i && chartSeries[v])
                      .map((idx) => (
                        <text
                          key={`lbl-${idx}`}
                          x={xAt(idx)}
                          y="252"
                          textAnchor={idx === 0 ? "start" : idx === chartSeries.length - 1 ? "end" : "middle"}
                        >
                          {formatShortDate(chartSeries[idx].date)}
                        </text>
                      ))}
                </svg>
              </div>
              {hoveredPoint ? (
                <div className="ai-chart-tooltip">
                  <strong>{formatShortDate(hoveredPoint.date)}</strong>
                  <span>
                    {hoveredPoint.kind === "actual"
                      ? `Aktual Keluar: ${hoveredPoint.actual} unit`
                      : `Prediksi AI: ${hoveredPoint.predicted} unit (Rentang P10–P90: ${hoveredPoint.lower}–${hoveredPoint.upper})`}
                  </span>
                  {hoveredPoint.isPayday && <span className="ai-score-pill is-warn">Payday</span>}
                  {hoveredPoint.isPrePayday && <span className="ai-score-pill is-warn">Pra-Payday</span>}
                  {hoveredPoint.isLongHoliday && <span className="ai-score-pill is-bad">Libur Panjang</span>}
                  {hoveredPoint.isWeekend && <span className="ai-score-pill is-blue">Weekend</span>}
                </div>
              ) : (
                <p className="ai-method">
                  {data.timesfmActive
                    ? `Model aktif: ${data.modelId} (Zero-Shot Time-Series)`
                    : "Arahkan kursor / klik titik grafik untuk melihat angka detail harian."}
                </p>
              )}
            </section>

            <section className="dashboard-card ai-priorities" aria-label="Antrean Keputusan Hari Ini">
              <h2>Antrean Keputusan Hari Ini</h2>
              <p>Tindakan prioritas berdasarkan lead time supplier, batas aman, dan modal mengendap.</p>
              <div className="ai-decision-list">
                {simDecisionQueue.map((dec) => (
                  <div key={dec.id} className={`ai-decision-card is-${dec.severity}`}>
                    <div className="ai-decision-head">
                      <span className={`ai-score-pill ${dec.severity === "critical" ? "is-bad" : dec.severity === "warning" ? "is-warn" : "is-blue"}`}>
                        {dec.category}
                      </span>
                      <button
                        type="button"
                        className={dec.severity === "critical" ? "ai-review-primary" : "ai-review-secondary"}
                        onClick={() => handleDecisionAction(dec)}
                      >
                        {dec.actionLabel}
                      </button>
                    </div>
                    <strong>{dec.title}</strong>
                    <small>{dec.reason}</small>
                  </div>
                ))}
                {simDecisionQueue.length === 0 && (
                  <p className="ai-empty">Seluruh stok, pemasok, dan kapasitas berada pada kondisi sehat.</p>
                )}
              </div>
            </section>
          </div>

          <section className="dashboard-card ai-risk-products ai-timesfm-table" aria-label="Matriks Keputusan Produk">
            <div className="ai-card-heading ai-demand-heading">
              <div>
                <h2>Matriks Keputusan Stok & Restock ({horizonLabel})</h2>
                <p>
                  Gabungan stok bersih, kecepatan keluar, batas waktu pesan, kelas ABC, dan tombol 1-klik Buat PO.
                </p>
              </div>
              <div className="ai-demand-controls">
                <div className="ai-horizon-group" role="group" aria-label="Filter matriks produk">
                  {[
                    ["ALL", `Semua (${simMatrixRows.length})`],
                    ["PO", `Wajib PO (${simNeedsPoRows.length})`],
                    ["OVERSTOCK", `Overstock (${simOverstockRows.length})`],
                    ["CLASS_A", `Kelas A (${simClassARows.length})`],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`ai-horizon-btn${matrixFilter === key ? " is-active" : ""}`}
                      onClick={() => setMatrixFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {filteredMatrix.length > 8 && (
                  <button
                    type="button"
                    className="dashboard-link"
                    onClick={() => setShowAllMatrix((v) => !v)}
                    aria-expanded={showAllMatrix}
                  >
                    {showAllMatrix ? "Tampilkan 8" : `Lihat Semua (${filteredMatrix.length})`} ›
                  </button>
                )}
              </div>
            </div>

            <div className="inventory-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>Stok Bersih</th>
                    <th>Keluar / Hari</th>
                    <th>Estimasi Habis & Batas PO</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMatrix.map((item) => {
                    const isOpen = expandedSku === item.sku;
                    const toggleRow = () => setExpandedSku((prev) => (prev === item.sku ? null : item.sku));
                    const hm = healthMeta[item.stockHealth] || healthMeta.healthy;
                    return (
                      <React.Fragment key={`mx-${item.sku}`}>
                        <tr className={`ai-forecast-row${isOpen ? " is-open" : ""}`} onClick={toggleRow}>
                          <td>
                            <strong>{item.name}</strong>
                            <small>
                              {item.sku} · Kelas {item.abcClass} · {item.supplierName}
                            </small>
                          </td>
                          <td>
                            <strong>{item.netStock}</strong>
                            <small>
                              Fisik {item.current}
                              {item.incomingQty > 0 ? ` +${item.incomingQty}` : ""}
                              {item.reservedQty > 0 ? ` -${item.reservedQty}` : ""}
                            </small>
                          </td>
                          <td>{item.simDaily > 0 ? `${item.simDaily}/hari` : "-"}</td>
                          <td className={item.simDaysLeft !== null && item.simDaysLeft <= item.leadTimeDays + 2 ? "critical-text" : ""}>
                            <strong>{item.simDaysLeft === null ? "-" : `${item.simDaysLeft} hari`}</strong>
                            <small>{item.simOrderByDate ? `Pesan maks ${formatShortDate(item.simOrderByDate)}` : `Lead ${item.leadTimeDays}h`}</small>
                          </td>
                          <td>
                            <span className={`ai-score-pill ${hm.cls}`}>{hm.label}</span>
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div className="ai-row-actions">
                              {item.simOrderQty > 0 ? (
                                <button
                                  type="button"
                                  className={item.stockHealth === "critical" ? "ai-review-primary" : "ai-review-secondary"}
                                  onClick={() => handleCreateSinglePO(item)}
                                >
                                  Buat PO +{item.simOrderQty}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="ai-detail-toggle-btn"
                                  onClick={() => onReview?.({ sku: item.sku, kind: "report" })}
                                >
                                  Cek Stok
                                </button>
                              )}
                              <button
                                type="button"
                                className="ai-detail-toggle-btn"
                                aria-expanded={isOpen}
                                onClick={toggleRow}
                              >
                                <span className={`ai-forecast-arrow${isOpen ? " is-open" : ""}`} aria-hidden="true">
                                  ›
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="ai-forecast-detail-row">
                            <td colSpan="6">
                              <dl className="ai-forecast-detail-grid">
                                <div>
                                  <dt>Safety Stock (Statis vs Saran AI)</dt>
                                  <dd>
                                    {item.reorder} unit → Saran: <strong>{item.simSafety} unit</strong>
                                  </dd>
                                </div>
                                <div>
                                  <dt>Estimasi Modal PO ({horizonLabel})</dt>
                                  <dd>{item.simOrderQty > 0 ? `${formatRp(item.simEstimatedCost)} (${item.simOrderQty} ${item.unit})` : "Belum perlu PO"}</dd>
                                </div>
                                <div>
                                  <dt>Pola Lonjakan & Keyakinan</dt>
                                  <dd>
                                    {item.peakTrigger} · Akurasi {item.confidence != null ? `${item.confidence}%` : "-"}
                                  </dd>
                                </div>
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  {visibleMatrix.length === 0 && (
                    <tr>
                      <td colSpan="6" className="ai-empty">
                        Tidak ada produk yang cocok dengan filter ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {mi && (
            <section className="dashboard-card ai-manager-section" aria-label="Ringkasan Keputusan Manajer">
              <div className="ai-card-heading ai-demand-heading">
                <div>
                  <h2>Analitik & Proyeksi Operasional Manajer</h2>
                  <p>Anomali transaksi, PO gabungan per supplier, kapasitas rak, reliabilitas pemasok, dan pelanggan aktif.</p>
                </div>
                <div className="ai-horizon-group" role="tablist" aria-label="Kategori analitik manajer">
                  {[
                    ["anomalies", "Anomali & Musiman"],
                    ["procurement", "Anggaran & PO Supplier"],
                    ["capacity", "Kapasitas & Beban Dok"],
                    ["partners", "Supplier & Pelanggan"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={insightTab === key}
                      className={`ai-horizon-btn${insightTab === key ? " is-active" : ""}`}
                      onClick={() => setInsightTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {insightTab === "anomalies" && (
                <>
                  <div className="ai-seasonal-summary">
                    <div className="ai-kpi-box">
                      <span>Hari Akhir Pekan (Sabtu–Minggu) dalam {horizonLabel} ke depan</span>
                      <strong>{mi.seasonalPatterns?.upcomingWeekendDays || 0} hari</strong>
                    </div>
                    <div className="ai-kpi-box">
                      <span>Hari Periode Payday (Tgl 25–5 & 10) dalam {horizonLabel} ke depan</span>
                      <strong>{mi.seasonalPatterns?.upcomingPaydayDays || 0} hari</strong>
                    </div>
                  </div>

                  <div className="ai-subpanel" style={{ marginTop: 16 }}>
                    <h3>Anomali Lonjakan Transaksi Terbaru (Z-Score)</h3>
                    <p className="ai-subpanel-desc">
                      Hari dengan volume keluar jauh di atas rata-rata normal 3 bulan terakhir — cek apakah ada promo atau order besar mendadak.
                    </p>
                    {(mi.anomalies || []).length > 0 ? (
                      <div className="ai-anomaly-grid">
                        {mi.anomalies.map((an) => (
                          <div key={`${an.sku}-${an.date}`} className="ai-partner-row">
                            <div>
                              <strong>{an.name}</strong>
                              <small>
                                {formatShortDate(an.date)} · Aktual {an.actual} unit vs normal {an.normalAvg}/hari
                                {an.seasonContext ? ` · ${an.seasonContext}` : ""}
                              </small>
                            </div>
                            <span className="ai-score-pill is-warn">{an.zScore}σ</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Tidak terdeteksi anomali lonjakan ekstrem dalam 14 hari terakhir.</p>
                    )}
                  </div>

                  <div className="ai-manager-grid">
                    <div className="ai-subpanel">
                      <div className="ai-subpanel-head">
                        <div>
                          <h3>Produk Naik saat Payday (Tgl 25–5 & 10)</h3>
                          <p className="ai-subpanel-desc">Kenaikan permintaan rata-rata di minggu gajian dibanding hari reguler.</p>
                        </div>
                        {(mi.seasonalPatterns?.paydaySpikes || []).length > 5 && (
                          <button
                            type="button"
                            className="dashboard-link"
                            aria-expanded={showAllPayday}
                            onClick={() => setShowAllPayday((v) => !v)}
                          >
                            {showAllPayday ? "Tampilkan 5" : `Lihat Detail (${mi.seasonalPatterns.paydaySpikes.length})`} ›
                          </button>
                        )}
                      </div>
                      <div className="ai-partner-list">
                        {(showAllPayday ? mi.seasonalPatterns?.paydaySpikes || [] : (mi.seasonalPatterns?.paydaySpikes || []).slice(0, 5)).map((item) => (
                          <div key={`pd-${item.sku}`} className="ai-partner-row">
                            <div>
                              <strong>{item.name}</strong>
                              <small>
                                {item.sku} · Stok: {item.current} · {item.dailyUsage}/hari
                              </small>
                            </div>
                            <span className="ai-score-pill is-warn">+{item.liftPercent}%</span>
                          </div>
                        ))}
                        {(mi.seasonalPatterns?.paydaySpikes || []).length === 0 && (
                          <p className="ai-subpanel-desc">Belum ada lonjakan signifikan di periode Payday.</p>
                        )}
                      </div>
                    </div>

                    <div className="ai-subpanel">
                      <div className="ai-subpanel-head">
                        <div>
                          <h3>Produk Naik saat Weekend (Sab–Min)</h3>
                          <p className="ai-subpanel-desc">Kenaikan permintaan rata-rata di akhir pekan dibanding hari kerja.</p>
                        </div>
                        {(mi.seasonalPatterns?.weekendSpikes || []).length > 5 && (
                          <button
                            type="button"
                            className="dashboard-link"
                            aria-expanded={showAllWeekend}
                            onClick={() => setShowAllWeekend((v) => !v)}
                          >
                            {showAllWeekend ? "Tampilkan 5" : `Lihat Detail (${mi.seasonalPatterns.weekendSpikes.length})`} ›
                          </button>
                        )}
                      </div>
                      <div className="ai-partner-list">
                        {(showAllWeekend ? mi.seasonalPatterns?.weekendSpikes || [] : (mi.seasonalPatterns?.weekendSpikes || []).slice(0, 5)).map((item) => (
                          <div key={`wk-${item.sku}`} className="ai-partner-row">
                            <div>
                              <strong>{item.name}</strong>
                              <small>
                                {item.sku} · Stok: {item.current} · {item.dailyUsage}/hari
                              </small>
                            </div>
                            <span className="ai-score-pill is-blue">+{item.liftPercent}%</span>
                          </div>
                        ))}
                        {(mi.seasonalPatterns?.weekendSpikes || []).length === 0 && (
                          <p className="ai-subpanel-desc">Belum ada lonjakan signifikan di akhir pekan.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {insightTab === "procurement" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>Buat PO Gabungan per Supplier ({horizonLabel})</h3>
                    <p className="ai-subpanel-desc">
                      Kelompokkan SKU yang perlu dipesan ke supplier yang sama agar hemat ongkir dan proses administrasi.
                    </p>
                    {simPoBySupplier.length > 0 ? (
                      <div className="ai-partner-list">
                        {simPoBySupplier.map((grp) => (
                          <div key={grp.supplierName} className="ai-partner-row">
                            <div>
                              <strong>{grp.supplierName}</strong>
                              <small>
                                {grp.items.length} SKU ({grp.items.map((x) => `${x.sku} +${x.quantity}`).join(", ")}) · Est. {formatRp(grp.totalCost)}
                              </small>
                            </div>
                            <button
                              type="button"
                              className={grp.urgentCount > 0 ? "ai-review-primary" : "ai-review-secondary"}
                              onClick={() =>
                                onCreatePO?.({
                                  supplier: grp.supplierName,
                                  notes: `PO Gabungan AI Forecast (${horizonLabel}) untuk ${grp.items.length} SKU.`,
                                  products: grp.items,
                                })
                              }
                            >
                              Buat PO ({grp.items.length} Item)
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Tidak ada kebutuhan PO mendesak pada horizon dan skenario ini.</p>
                    )}
                  </div>

                  <div className="ai-subpanel">
                    <h3>Proyeksi Anggaran Pengadaan ({horizonLabel})</h3>
                    <p className="ai-subpanel-desc">Estimasi kebutuhan modal beli berdasarkan harga pokok & prediksi permintaan.</p>
                    <div className="ai-kpi-stack">
                      <div className="ai-kpi-box">
                        <span>Estimasi Modal Restock ({simMatrixRows.filter((r) => r.simOrderQty > 0).length} SKU)</span>
                        <strong>{formatRp(simTotalBudget)}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Potensi Omzet Penjualan</span>
                        <strong className="positive-text">{formatRp(simTotalPotentialRev)}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Modal Mengendap Overstock ({simOverstockRows.length} SKU)</span>
                        <strong>{formatRp(simOverstockCapital)}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>PO Aktif Berjalan ({mi.procurement?.openPoCount || 0} PO)</span>
                        <strong>{formatRp(mi.procurement?.openPoTotal)}</strong>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {insightTab === "capacity" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>Proyeksi Kapasitas Rak</h3>
                    <p className="ai-subpanel-desc">Perbandingan slot terpakai dan arus unit terjadwal masuk/keluar.</p>
                    <div className="ai-cap-bar-wrap">
                      <div className="ai-cap-bar-meta">
                        <span>
                          Terpakai:{" "}
                          <strong>
                            {mi.capacity?.usedSlots || 0} / {mi.capacity?.totalSlots || 0} slot
                          </strong>
                        </span>
                        <strong>{mi.capacity?.utilizationPercent || 0}%</strong>
                      </div>
                      <div className="ai-cap-track">
                        <div className="ai-cap-fill" style={{ width: `${Math.min(100, mi.capacity?.utilizationPercent || 0)}%` }} />
                      </div>
                    </div>
                    <div className="ai-kpi-stack">
                      <div className="ai-kpi-box">
                        <span>Slot Tersedia</span>
                        <strong>{mi.capacity?.freeSlots || 0} slot</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Jadwal Masuk vs Keluar</span>
                        <strong>
                          +{mi.capacity?.scheduledIncomingUnits || 0} / -{mi.capacity?.scheduledOutboundUnits || 0} unit
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="ai-subpanel">
                    <h3>Beban Kerja Dok & Shift</h3>
                    <p className="ai-subpanel-desc">Estimasi kepadatan dok dan kecepatan kerja inspeksi staf lapangan.</p>
                    <div className="ai-kpi-stack">
                      <div className="ai-kpi-box">
                        <span>Rata-rata Durasi Inspeksi Staf</span>
                        <strong>{mi.workload?.avgStaffMinutesPerShipment != null ? `${mi.workload.avgStaffMinutesPerShipment} menit / tugas` : "-"}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Total Unit Terjadwal di Dok</span>
                        <strong>
                          {mi.workload?.scheduledDockUnits || 0} unit ({mi.workload?.activeShiftsCount || 0} jadwal shift hari ini)
                        </strong>
                      </div>
                    </div>
                    {(mi.workload?.dockBreakdown || []).length > 0 && (
                      <div className="ai-dock-list">
                        {mi.workload.dockBreakdown.map((d) => (
                          <div key={d.dock} className="ai-dock-chip">
                            <strong>{d.dock}</strong>
                            <span>
                              {d.shipmentCount} pengiriman · {d.totalUnits} unit
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {insightTab === "partners" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>Reliabilitas & Risiko Pemasok</h3>
                    <p className="ai-subpanel-desc">Evaluasi ketepatan jadwal kirim dan tingkat kerusakan barang per supplier.</p>
                    <div className="inventory-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Supplier</th>
                            <th>Lead Time</th>
                            <th>Telat Rata-rata</th>
                            <th>Rusak</th>
                            <th>Skor</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(mi.supplierReliability || []).map((sup) => (
                            <tr key={sup.supplierId}>
                              <td>
                                <strong>{sup.name}</strong>
                                <small>{sup.shipmentsCount} pengiriman</small>
                              </td>
                              <td>{sup.leadTimeDays} hari</td>
                              <td>{sup.avgDelayDays > 0 ? `+${sup.avgDelayDays} hari` : "Tepat waktu"}</td>
                              <td>{sup.defectRatePercent}%</td>
                              <td>
                                <span className={`ai-score-pill ${sup.score >= 85 ? "is-good" : sup.score >= 70 ? "is-warn" : "is-bad"}`}>
                                  {sup.score}/100
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="ai-subpanel">
                    <h3>Top Buyer & Dead Stock</h3>
                    <p className="ai-subpanel-desc">Pelanggan dengan repeat order tertinggi dan stok yang belum bergerak.</p>
                    <h4 className="ai-mini-heading">Pelanggan Teraktif</h4>
                    <div className="ai-partner-list">
                      {(mi.demandAndBuyers?.topBuyers || []).slice(0, 4).map((b) => (
                        <div key={b.name} className="ai-partner-row">
                          <div>
                            <strong>{b.name}</strong>
                            <small>{b.buyerType}</small>
                          </div>
                          <span>
                            {b.orderCount}x order · {b.totalUnits} unit
                          </span>
                        </div>
                      ))}
                    </div>
                    <h4 className="ai-mini-heading" style={{ marginTop: 14 }}>
                      Dead Stock (Belum Keluar)
                    </h4>
                    {(mi.demandAndBuyers?.deadStock || []).length > 0 ? (
                      <div className="ai-partner-list">
                        {mi.demandAndBuyers.deadStock.map((d) => (
                          <div key={d.sku} className="ai-partner-row">
                            <div>
                              <strong>{d.name}</strong>
                              <small>
                                {d.sku} · {d.stock} unit
                              </small>
                            </div>
                            <span>{formatRp(d.lockedCapital)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Seluruh produk berstok aktif bergerak.</p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {notice && (
            <p role="status" className="form-notice">
              {notice}
            </p>
          )}
        </main>
      </div>
    </div>
  );
}

export default AIInsight;

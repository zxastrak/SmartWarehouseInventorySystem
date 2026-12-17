import { typeOf } from "../utils/productTypes.js";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import MetricCard from "../components/MetricCard.jsx";
import AIBriefingCard from "../components/ai-insight/AIBriefingCard.jsx";
import ForecastStudioChart from "../components/ai-insight/ForecastStudioChart.jsx";
import { buildInventoryInsights } from "../utils/aiInsights.js";
import { aiApi } from "../utils/api.js";
import { isActiveInventoryItem } from "../data/inventory.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/aiInsight.css";

const LOOKBACK_DAYS = 90;

function AIInsight({ manager, warehouse, items, movements = [], onReview, onCreatePO, onNavigate, onSignOut }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [remoteForecast, setRemoteForecast] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(true);
  const [forecastError, setForecastError] = useState("");
  const [briefing, setBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(true);
  const [briefingError, setBriefingError] = useState("");
  const [briefingCollapsed, setBriefingCollapsed] = useState(true);

  // Hanya 2 kontrol global yang sederhana & mudah dipahami manajer
  const [horizon, setHorizon] = useState(14);
  const [bufferMode, setBufferMode] = useState("standard"); // "standard" (P80) | "safe" (P90)

  const [chartMode, setChartMode] = useState("demand");
  const [selectedChartSku, setSelectedChartSku] = useState("ALL");
  const [expandedSku, setExpandedSku] = useState(null);
  const [insightTab, setInsightTab] = useState("po_suppliers");

  const studioRef = useRef(null);
  const serviceLevel = bufferMode === "safe" ? "p90" : "p80";

  const askAi = (prompt) => {
    window.dispatchEvent(new CustomEvent("susuno:ask-ai", { detail: { prompt } }));
  };

  const loadInsightBundle = useCallback(
    async ({ refresh = false } = {}) => {
      setForecastLoading(true);
      setForecastError("");
      setBriefingLoading(true);
      setBriefingError("");

      const [fcSettled, brSettled] = await Promise.allSettled([
        aiApi.getForecast(horizon, LOOKBACK_DAYS, refresh),
        aiApi.getBriefing({ horizon, lookback: LOOKBACK_DAYS, refresh }),
      ]);

      if (fcSettled.status === "fulfilled" && fcSettled.value?.success) {
        setRemoteForecast(fcSettled.value);
      } else {
        setForecastError(
          (fcSettled.status === "fulfilled" ? fcSettled.value?.message : fcSettled.reason?.message) ||
            "Layanan prediksi tidak merespons."
        );
      }
      setForecastLoading(false);

      if (brSettled.status === "fulfilled" && brSettled.value?.success) {
        setBriefing(brSettled.value);
      } else {
        setBriefingError(
          (brSettled.status === "fulfilled" ? brSettled.value?.message : brSettled.reason?.message) ||
            "Ringkasan AI belum tersedia."
        );
      }
      setBriefingLoading(false);
    },
    [horizon]
  );

  useEffect(() => {
    loadInsightBundle({ refresh: false });
  }, [loadInsightBundle]);

  const localData = useMemo(() => {
    if (remoteForecast?.success) return { atRisk: [], forecast: [], modeled: [] };
    const activeItems = (items || []).filter(isActiveInventoryItem);
    return buildInventoryInsights(activeItems, movements);
  }, [remoteForecast?.success, items, movements]);

  const data = useMemo(
    () =>
      remoteForecast?.success
        ? {
            modeledProducts: Array.isArray(remoteForecast.modeledProducts) ? remoteForecast.modeledProducts : [],
            forecastAccuracy: remoteForecast.summary?.forecastAccuracy ?? null,
            timesfmActive: Boolean(remoteForecast.timesfmActive),
            engineMeta: remoteForecast.engineMeta || null,
            demandTimeline: remoteForecast.demandTimeline || null,
            managerInsights: remoteForecast.managerInsights || null,
          }
        : {
            modeledProducts: localData.modeled || [],
            forecastAccuracy: null,
            timesfmActive: false,
            engineMeta: null,
            demandTimeline: null,
            managerInsights: null,
          },
    [remoteForecast, localData]
  );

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

  const horizonLabel = `${horizon} Hari`;
  const bufferLabel = bufferMode === "safe" ? "Ekstra Aman" : "Standar";

  const formatShortDate = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(`${iso}T00:00:00`));
  };

  // Matriks produk digerakkan langsung oleh paket kuantil TimesFM (Standar = P80, Ekstra Aman = P90)
  const simMatrixRows = useMemo(() => {
    const baseAlertRows = mi?.netStockAlerts?.length ? mi.netStockAlerts : data.modeledProducts;
    return baseAlertRows
      .map((row) => {
        const modeledRef = data.modeledProducts.find((m) => m.sku === row.sku);
        const dailyUsage = Number(row.dailyUsage ?? modeledRef?.dailyUsage ?? 0);
        const leadTimeDays = Number(row.leadTimeDays ?? modeledRef?.leadTimeDays ?? 3);
        const current = Number(row.current ?? 0);
        const incomingQty = Number(row.incomingQty ?? 0);
        const reservedQty = Number(row.reservedQty ?? 0);
        const netStock = row.netStock !== undefined ? Number(row.netStock) : current + incomingQty - reservedQty;
        const reorder = Number(row.reorder ?? 15);
        const costPrice = Number(row.costPrice ?? modeledRef?.costPrice ?? 0);
        const sellPrice = Number(row.sellPrice ?? modeledRef?.sellPrice ?? 0);

        const slPkg = row.serviceLevels?.[serviceLevel];
        const simSafety = slPkg?.safetyStock ?? row.recommendedSafetyStock ?? Math.max(reorder, Math.ceil(dailyUsage * (leadTimeDays + 2)));
        const simOrderQty = slPkg?.orderQty ?? row.recommendedOrderQty ?? Math.max(0, Math.ceil(dailyUsage * (horizon + leadTimeDays)) - netStock);
        const simDaysLeft = row.daysLeftP50 ?? row.daysLeft ?? (dailyUsage > 0 ? Math.max(0, Math.round(netStock / dailyUsage)) : null);
        const daysLeftP90 = row.daysLeftP90 ?? simDaysLeft;
        const daysLeftP50 = row.daysLeftP50 ?? simDaysLeft;
        const stockoutProbability = row.stockoutProbability ?? null;

        const isCritical =
          netStock <= reorder ||
          (simDaysLeft !== null && simDaysLeft <= leadTimeDays + 2) ||
          (stockoutProbability !== null && stockoutProbability >= 70);
        const isReorderSoon = !isCritical && simOrderQty > 0 && simDaysLeft !== null && simDaysLeft <= horizon + leadTimeDays;
        const isOverstock = !isCritical && !isReorderSoon && simDaysLeft !== null && simDaysLeft > 45;
        const stockHealth = isCritical ? "critical" : isReorderSoon ? "reorder_soon" : isOverstock ? "overstock" : "healthy";

        return {
          ...row,
          rack: row.rack || modeledRef?.rack || "Unassigned",
          unit: row.unit || modeledRef?.unit || "pcs",
          supplierName: row.supplierName || modeledRef?.supplierName || "-",
          peakTrigger: row.peakTrigger || modeledRef?.peakTrigger || "Stabil",
          category: row.category || modeledRef?.category || typeOf(row),
          drivers: Array.isArray(row.drivers) && row.drivers.length > 0 ? row.drivers : modeledRef?.drivers || [],
          leadTimeDays,
          current,
          incomingQty,
          reservedQty,
          netStock,
          reorder,
          costPrice,
          sellPrice,
          dailyUsage,
          simSafety,
          simOrderQty,
          simDaysLeft,
          daysLeftP90,
          daysLeftP50,
          stockoutProbability,
          stockHealth,
          simEstimatedCost: simOrderQty * costPrice,
        };
      })
      .sort((a, b) => {
        const rank = { critical: 0, reorder_soon: 1, healthy: 2, overstock: 3 };
        return (
          (rank[a.stockHealth] ?? 4) - (rank[b.stockHealth] ?? 4) ||
          (b.stockoutProbability ?? 0) - (a.stockoutProbability ?? 0) ||
          (a.simDaysLeft ?? 999) - (b.simDaysLeft ?? 999)
        );
      });
  }, [mi?.netStockAlerts, data.modeledProducts, serviceLevel, horizon]);

  const simCriticalRows = useMemo(() => simMatrixRows.filter((r) => r.stockHealth === "critical"), [simMatrixRows]);
  const simNeedsPoRows = useMemo(
    () => simMatrixRows.filter((r) => r.stockHealth === "critical" || r.stockHealth === "reorder_soon"),
    [simMatrixRows]
  );
  const simTotalBudget = useMemo(
    () => simMatrixRows.filter((r) => r.simOrderQty > 0).reduce((s, r) => s + r.simEstimatedCost, 0),
    [simMatrixRows]
  );

  const simPoBySupplier = useMemo(() => {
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
      });
    }
    return Array.from(map.values()).sort((a, b) => b.urgentCount - a.urgentCount || b.totalCost - a.totalCost);
  }, [simMatrixRows]);

  const simDecisionQueue = useMemo(
    () =>
      [
        ...simNeedsPoRows.map((r) => ({
          id: `po-${r.sku}`,
          severity: r.stockHealth === "critical" ? "critical" : "warning",
          category: r.stockHealth === "critical" ? "Wajib PO Segera" : "Jadwalkan PO",
          sku: r.sku,
          title: r.name,
          reason:
            r.simDaysLeft !== null
              ? `Sisa ${r.netStock} ${r.unit}, perkiraan habis dalam ${r.daysLeftP90 ?? r.simDaysLeft}-${r.daysLeftP50 ?? r.simDaysLeft} hari (lead time ${r.leadTimeDays}h).`
              : `Stok bersih ${r.netStock} ${r.unit} di bawah batas aman (${r.simSafety} ${r.unit}).`,
          actionLabel: `Buat PO +${r.simOrderQty}`,
          actionType: "create_po",
          poPrefill: {
            supplier: r.supplierName !== "-" ? r.supplierName : "",
            notes: `Rekomendasi Wawasan AI (${horizonLabel}, Buffer ${bufferLabel}): ${r.sku}.`,
            products: [{ sku: r.sku, name: r.name, quantity: r.simOrderQty, unitPrice: r.costPrice, unit: r.unit }],
          },
        })),
        ...(mi?.supplierReliability || [])
          .filter((s) => s.score < 85)
          .slice(0, 2)
          .map((sup) => ({
            id: `sup-${sup.supplierId}`,
            severity: "warning",
            category: "Pemasok Sering Telat",
            sku: null,
            title: sup.name,
            reason: `Skor ${sup.score}/100 (rata-rata telat +${sup.avgDelayDays} hari, rusak ${sup.defectRatePercent}%). Pesan lebih awal.`,
            actionLabel: "Cek Pemasok",
            actionType: "open_suppliers",
          })),
      ].slice(0, 6),
    [simNeedsPoRows, mi?.supplierReliability, horizonLabel, bufferLabel]
  );

  const filteredMatrix = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return simMatrixRows;
    return simMatrixRows.filter((row) =>
      `${row.name} ${row.sku} ${row.rack} ${row.supplierName} ${row.unit}`.toLowerCase().includes(q)
    );
  }, [simMatrixRows, query]);

  const focusSkuInStudio = (sku) => {
    setSelectedChartSku(sku);
    setChartMode("runway");
    setExpandedSku(sku);
    studioRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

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
        notes: `Rekomendasi Wawasan AI (${horizonLabel}, Buffer ${bufferLabel}): ${row.sku}.`,
        products: [
          {
            sku: row.sku,
            name: row.name,
            quantity: Math.max(15, row.simOrderQty || 15),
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
      "Warehouse Layout": "warehouse-layout",
      "Staff Management": "staff-management",
      Settings: "settings",
    };
    if (label === "AI Insight") {
      setQuery("");
      setNotice("");
    } else if (routes[label]) {
      onNavigate?.(routes[label]);
    } else {
      setNotice(`${label}`);
    }
  }

  const healthMeta = {
    critical: { label: "Wajib PO", cls: "is-bad" },
    reorder_soon: { label: "Segera PO", cls: "is-warn" },
    overstock: { label: "Overstock", cls: "is-blue" },
    healthy: { label: "Aman", cls: "is-good" },
  };

  const accTrack = mi?.accuracyTracking;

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
          onAlerts={() => studioRef.current?.scrollIntoView({ behavior: "smooth" })}
        />
        <main className="dashboard-content ai-insight-content">
          <div className="dashboard-intro">
            <div>
              <p>PREDIKSI STOK & PENGADAAN</p>
              <h1>{t("ai.title")}</h1>
              <p className="ai-description">
                Prediksi kebutuhan stok berbasis TimesFM 2.5 untuk menentukan produk yang perlu segera dipesan.
              </p>
            </div>
            <div className="dashboard-date">
              <p>{date}</p>
              <p>{warehouseName}</p>
            </div>
          </div>

          <section className="dashboard-card ai-cockpit-toolbar" aria-label="Pengaturan Prediksi AI">
            <div className="ai-engine-status-wrap">
              <span className={`ai-score-pill ${data.timesfmActive ? "is-good" : "is-warn"}`}>
                {data.timesfmActive ? "TimesFM 2.5 Aktif" : "Mode Statistik (TimesFM Offline)"}
              </span>
              {forecastError && <span className="ai-briefing-meta is-error">{forecastError}</span>}
            </div>

            <div className="ai-scenario-controls">
              <div className="ai-control-block">
                <span className="ai-control-label">Prediksi</span>
                <div className="ai-horizon-group" role="group" aria-label="Rentang prediksi">
                  {[
                    [7, "7 Hari"],
                    [14, "14 Hari"],
                    [30, "30 Hari"],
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
              </div>

              <div className="ai-control-block">
                <span className="ai-control-label">Buffer Stok</span>
                <div className="ai-horizon-group" role="group" aria-label="Tingkat pengamanan stok">
                  {[
                    ["standard", "Standar"],
                    ["safe", "Ekstra Aman"],
                  ].map(([key, lbl]) => (
                    <button
                      key={key}
                      type="button"
                      className={`ai-horizon-btn${bufferMode === key ? " is-active" : ""}`}
                      aria-pressed={bufferMode === key}
                      onClick={() => setBufferMode(key)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="ai-detail-toggle-btn"
                onClick={() => loadInsightBundle({ refresh: true })}
                disabled={forecastLoading}
              >
                {forecastLoading ? "Memperbarui..." : "Perbarui"}
              </button>
            </div>
          </section>

          <AIBriefingCard
            briefing={briefing}
            loading={briefingLoading}
            error={briefingError}
            collapsed={briefingCollapsed}
            onToggleCollapse={() => setBriefingCollapsed((v) => !v)}
            onAskAi={askAi}
            onActionSku={focusSkuInStudio}
          />

          <section className="susuno-metrics ai-metrics-3" aria-label="Ringkasan Utama AI">
            {[
              [
                formatRp(simTotalBudget),
                `Estimasi Modal PO (${horizonLabel})`,
                `${simNeedsPoRows.length} produk perlu dipesan · Buffer ${bufferLabel}`,
                simNeedsPoRows.length > 0 ? "sand" : "green",
                "chart",
              ],
              [
                `${simCriticalRows.length} Produk`,
                "Stok Kritis (Wajib PO)",
                simCriticalRows.length > 0
                  ? `Paling mendesak: ${simCriticalRows[0].sku} (${simCriticalRows[0].netStock} ${simCriticalRows[0].unit})`
                  : "Tidak ada produk yang kritis saat ini",
                simCriticalRows.length > 0 ? "rose" : "green",
                "warning",
              ],
              [
                accTrack?.realAccuracyPercent != null ? `${accTrack.realAccuracyPercent}%` : data.forecastAccuracy != null ? `${data.forecastAccuracy}%` : "-",
                data.timesfmActive ? "Akurasi TimesFM 2.5" : "Akurasi Estimasi",
                accTrack?.baselineAccuracyPercent != null
                  ? `Rata-rata biasa: ${accTrack.baselineAccuracyPercent}%${accTrack.accuracyLiftPercent > 0 ? ` (+${accTrack.accuracyLiftPercent} poin lebih akurat)` : ""}`
                  : "Evaluasi 7 hari terakhir",
                "green",
                "bell",
              ],
            ].map(([value, label, caption, tone, icon]) => (
              <MetricCard key={label} label={label} value={value} icon={icon} tone={tone} caption={caption} />
            ))}
          </section>

          <div className="ai-insight-grid" ref={studioRef}>
            <ForecastStudioChart
              mode={chartMode}
              onModeChange={setChartMode}
              selectedSku={selectedChartSku}
              onSelectSku={setSelectedChartSku}
              modeledProducts={data.modeledProducts}
              simMatrixRows={simMatrixRows}
              demandTimeline={data.demandTimeline}
              anomalies={mi?.anomalies || []}
              horizon={horizon}
              bufferMode={bufferMode}
              timesfmActive={data.timesfmActive}
              formatShortDate={formatShortDate}
              onAskAi={askAi}
            />

            <section className="dashboard-card ai-priorities" aria-label="Prioritas Aksi Hari Ini">
              <h2>Prioritas Aksi Hari Ini</h2>
              <p>Daftar tindakan paling mendesak berdasarkan stok bersih dan kecepatan keluar.</p>
              <div className="ai-decision-list">
                {simDecisionQueue.map((dec) => (
                  <div key={dec.id} className={`ai-decision-card is-${dec.severity}`}>
                    <div className="ai-decision-head">
                      <span className={`ai-score-pill ${dec.severity === "critical" ? "is-bad" : "is-warn"}`}>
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
                    <div className="ai-decision-foot">
                      {dec.sku && (
                        <button type="button" className="ai-ask-inline-btn" onClick={() => focusSkuInStudio(dec.sku)}>
                          Lihat Grafik
                        </button>
                      )}
                      <button
                        type="button"
                        className="ai-ask-inline-btn"
                        onClick={() =>
                          askAi(
                            dec.sku
                              ? `Jelaskan singkat kenapa ${dec.title} (${dec.sku}) berstatus ${dec.category} dan jumlah PO yang aman.`
                              : `Jelaskan risiko pemasok ${dec.title} dan langkah amannya.`
                          )
                        }
                      >
                        Tanya AI
                      </button>
                    </div>
                  </div>
                ))}
                {simDecisionQueue.length === 0 && (
                  <p className="ai-empty">Semua produk dan pemasok dalam kondisi aman.</p>
                )}
              </div>
            </section>
          </div>

          <section className="dashboard-card ai-risk-products ai-timesfm-table" aria-label="Rekomendasi Pesanan per Produk">
            <div className="ai-card-heading ai-demand-heading">
              <div>
                <h2>Rekomendasi Stok & PO ({horizonLabel})</h2>
                <p>Klik baris produk untuk melihat rincian batas aman, biaya PO, dan grafik sisa stok.</p>
              </div>
            </div>

            <div className="inventory-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Produk</th>
                    <th>Stok Bersih</th>
                    <th>Keluar / Hari</th>
                    <th>Perkiraan Habis</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMatrix.map((item) => {
                    const isOpen = expandedSku === item.sku;
                    const toggleRow = () => setExpandedSku((prev) => (prev === item.sku ? null : item.sku));
                    const hm = healthMeta[item.stockHealth] || healthMeta.healthy;
                    const rangeDays =
                      item.daysLeftP90 != null && item.daysLeftP50 != null && item.daysLeftP90 !== item.daysLeftP50
                        ? `${item.daysLeftP90} - ${item.daysLeftP50} hari`
                        : item.simDaysLeft === null
                        ? "-"
                        : `${item.simDaysLeft} hari`;
                    return (
                      <React.Fragment key={`mx-${item.sku}`}>
                        <tr className={`ai-forecast-row${isOpen ? " is-open" : ""}`} onClick={toggleRow}>
                          <td>
                            <strong>{item.name}</strong>
                            <small>
                              {item.sku} · {item.supplierName}
                            </small>
                          </td>
                          <td>
                            <strong>
                              {item.netStock} {item.unit}
                            </strong>
                            <small>
                              Fisik {item.current}
                              {item.incomingQty > 0 ? ` +${item.incomingQty}` : ""}
                              {item.reservedQty > 0 ? ` -${item.reservedQty}` : ""}
                            </small>
                          </td>
                          <td>
                            {item.dailyUsage > 0 ? `${item.dailyUsage} ${item.unit}/h` : "-"}
                            <small>{item.peakTrigger}</small>
                          </td>
                          <td className={item.stockHealth === "critical" ? "critical-text" : ""}>
                            <strong>{rangeDays}</strong>
                            <small>
                              {item.orderByDate ? `Pesan maks ${formatShortDate(item.orderByDate)}` : `Lead time ${item.leadTimeDays}h`}
                            </small>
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
                                  onClick={() => focusSkuInStudio(item.sku)}
                                >
                                  Lihat Grafik
                                </button>
                              )}
                              <button
                                type="button"
                                className="ai-detail-toggle-btn"
                                aria-label={`Detail ${item.name}`}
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
                                  <dt>Batas Aman (Sekarang vs Saran AI)</dt>
                                  <dd>
                                    {item.reorder} {item.unit} menjadi <strong>{item.simSafety} {item.unit}</strong>
                                  </dd>
                                </div>
                                <div>
                                  <dt>Estimasi Biaya PO ({horizonLabel})</dt>
                                  <dd>
                                    {item.simOrderQty > 0
                                      ? `${formatRp(item.simEstimatedCost)} (${item.simOrderQty} ${item.unit})`
                                      : "Belum perlu PO"}
                                  </dd>
                                </div>
                                <div className="is-full ai-detail-drivers-row">
                                  <div>
                                    <dt>Alasan Rekomendasi</dt>
                                    <dd className="ai-driver-chips">
                                      {(item.drivers || []).length > 0 ? (
                                        item.drivers.map((drv) => (
                                          <span key={drv} className="ai-driver-chip">
                                            {drv}
                                          </span>
                                        ))
                                      ) : (
                                        <span>Permintaan stabil mengikuti pola historis</span>
                                      )}
                                    </dd>
                                  </div>
                                  <div className="ai-row-actions">
                                    <button
                                      type="button"
                                      className="ai-detail-toggle-btn"
                                      onClick={() => focusSkuInStudio(item.sku)}
                                    >
                                      Lihat Kapan Stok Habis
                                    </button>
                                    <button
                                      type="button"
                                      className="ai-detail-toggle-btn"
                                      onClick={() =>
                                        askAi(
                                          `Analisis produk ${item.name} (${item.sku}): kenapa statusnya ${hm.label} dan berapa jumlah PO terbaik untuk ${horizonLabel}?`
                                        )
                                      }
                                    >
                                      Tanya AI
                                    </button>
                                  </div>
                                </div>
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  {filteredMatrix.length === 0 && (
                    <tr>
                      <td colSpan="6" className="ai-empty">
                        Tidak ada produk yang cocok dengan pencarian ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {mi && (
            <section className="dashboard-card ai-manager-section" aria-label="Detail Analitik Pendukung">
              <div className="ai-card-heading ai-demand-heading">
                <div>
                  <h2>Analitik Pendukung</h2>
                  <p>PO gabungan per pemasok, pola lonjakan musiman, dan bukti akurasi model TimesFM.</p>
                </div>
                <div className="ai-horizon-group" role="tablist" aria-label="Kategori analitik">
                  {[
                    ["po_suppliers", "PO & Pemasok"],
                    ["patterns", "Pola & Anomali"],
                    ["accuracy", "Akurasi TimesFM"],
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

              {insightTab === "po_suppliers" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>PO Gabungan per Pemasok ({horizonLabel})</h3>
                    <p className="ai-subpanel-desc">Gabungkan produk dari pemasok yang sama ke dalam 1 dokumen PO.</p>
                    {simPoBySupplier.length > 0 ? (
                      <div className="ai-partner-list">
                        {simPoBySupplier.map((grp) => (
                          <div key={grp.supplierName} className="ai-partner-row">
                            <div>
                              <strong>{grp.supplierName}</strong>
                              <small>
                                {grp.items.map((x) => `${x.sku} +${x.quantity} ${x.unit}`).join(", ")} · {formatRp(grp.totalCost)}
                              </small>
                            </div>
                            <button
                              type="button"
                              className={grp.urgentCount > 0 ? "ai-review-primary" : "ai-review-secondary"}
                              onClick={() =>
                                onCreatePO?.({
                                  supplier: grp.supplierName,
                                  notes: `PO Gabungan Wawasan AI (${horizonLabel}, Buffer ${bufferLabel}).`,
                                  products: grp.items,
                                })
                              }
                            >
                              Buat PO ({grp.items.length})
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Belum ada kebutuhan PO pada periode ini.</p>
                    )}
                  </div>

                  <div className="ai-subpanel">
                    <h3>Kinerja Pemasok</h3>
                    <p className="ai-subpanel-desc">Riwayat keterlambatan kirim dan tingkat kerusakan barang per pemasok.</p>
                    <div className="inventory-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Pemasok</th>
                            <th>Lead Time</th>
                            <th>Rata-rata Telat</th>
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
                </div>
              )}

              {insightTab === "patterns" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>Lonjakan & Penurunan Tidak Biasa</h3>
                    <p className="ai-subpanel-desc">Transaksi harian yang menyimpang jauh dari pola normal TimesFM.</p>
                    {(mi.anomalies || []).length > 0 ? (
                      <div className="ai-partner-list">
                        {mi.anomalies.slice(0, 5).map((an) => (
                          <div key={`${an.sku}-${an.date}-${an.type}`} className="ai-partner-row">
                            <div>
                              <strong>{an.name}</strong>
                              <small>
                                {formatShortDate(an.date)} · Aktual {an.actual} vs normal {an.expected ?? an.normalAvg}/hari
                              </small>
                            </div>
                            <span className={`ai-score-pill ${an.type === "drop" ? "is-blue" : "is-warn"}`}>
                              {an.type === "drop" ? "Turun" : "Lonjakan"}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Tidak ada penyimpangan ekstrem dalam 7 hari terakhir.</p>
                    )}
                  </div>

                  <div className="ai-subpanel">
                    <h3>Produk Paling Naik saat Payday</h3>
                    <p className="ai-subpanel-desc">
                      Terdapat {mi.seasonalPatterns?.upcomingPaydayDays || 0} hari Payday dan{" "}
                      {mi.seasonalPatterns?.upcomingWeekendDays || 0} hari Akhir Pekan dalam {horizonLabel} ke depan.
                    </p>
                    <div className="ai-partner-list">
                      {(mi.seasonalPatterns?.paydaySpikes || []).slice(0, 5).map((item) => (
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
                        <p className="ai-subpanel-desc">Belum terdeteksi kenaikan khusus saat Payday.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {insightTab === "accuracy" && (
                <div className="ai-manager-grid">
                  <div className="ai-subpanel">
                    <h3>Uji Akurasi TimesFM vs Rata-rata Biasa</h3>
                    <p className="ai-subpanel-desc">
                      Evaluasi 7 hari terakhir dengan membandingkan hasil prediksi TimesFM terhadap metode rata-rata sederhana.
                    </p>
                    <div className="ai-kpi-stack">
                      <div className="ai-kpi-box">
                        <span>Akurasi Prediksi AI</span>
                        <strong>{accTrack?.realAccuracyPercent != null ? `${accTrack.realAccuracyPercent}%` : "-"}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Akurasi Rata-rata Biasa</span>
                        <strong>{accTrack?.baselineAccuracyPercent != null ? `${accTrack.baselineAccuracyPercent}%` : "-"}</strong>
                      </div>
                      <div className="ai-kpi-box">
                        <span>Selisih Keunggulan AI</span>
                        <strong className={accTrack?.accuracyLiftPercent > 0 ? "positive-text" : ""}>
                          {accTrack?.accuracyLiftPercent != null
                            ? `${accTrack.accuracyLiftPercent >= 0 ? "+" : ""}${accTrack.accuracyLiftPercent} poin`
                            : "-"}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="ai-subpanel">
                    <h3>Perbandingan Harian (7 Hari Terakhir)</h3>
                    <p className="ai-subpanel-desc">Prediksi AI dibanding total barang keluar aktual setiap hari.</p>
                    {(accTrack?.points || []).length > 0 ? (
                      <div className="inventory-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Tanggal</th>
                              <th>Prediksi AI</th>
                              <th>Rata-rata Biasa</th>
                              <th>Aktual</th>
                              <th>Selisih</th>
                            </tr>
                          </thead>
                          <tbody>
                            {accTrack.points.map((pt) => (
                              <tr key={pt.date}>
                                <td>
                                  <strong>{formatShortDate(pt.date)}</strong>
                                </td>
                                <td>{pt.predicted}</td>
                                <td>{pt.baseline != null ? pt.baseline : "-"}</td>
                                <td>{pt.actual}</td>
                                <td>
                                  <span className={`ai-score-pill ${pt.errorPercent <= 15 ? "is-good" : pt.errorPercent <= 30 ? "is-warn" : "is-bad"}`}>
                                    ±{pt.errorPercent}%
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="ai-subpanel-desc">Belum cukup histori harian untuk evaluasi akurasi.</p>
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

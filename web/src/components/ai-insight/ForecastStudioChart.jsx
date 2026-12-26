import React, { useMemo, useState } from "react";

export default React.memo(function ForecastStudioChart({
  mode,
  onModeChange,
  selectedSku,
  onSelectSku,
  modeledProducts,
  simMatrixRows,
  demandTimeline,
  anomalies = [],
  horizon,
  bufferMode,
  timesfmActive,
  formatShortDate,
  onAskAi,
}) {
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [pinnedPoint, setPinnedPoint] = useState(null);
  const activePoint = pinnedPoint || hoveredPoint;
  const upperQuantileKey = bufferMode === "safe" ? "p90" : "p80";

  const buildDemandAskPrompt = (pt) => {
    const scopeName = selectedProd ? `${selectedProd.name} (${selectedProd.sku})` : "seluruh produk gudang";
    const unit = selectedProd?.unit || "unit";
    const dateLabel = formatShortDate(pt.date);
    const tags = [
      pt.isHoliday ? "Hari Libur Nasional" : null,
      pt.isPreHoliday ? `menjelang libur (H-${pt.preHolidayDaysAway || 1})` : null,
      pt.isPayday ? "periode Payday" : null,
      pt.isSunday ? "Hari Minggu" : pt.isWeekend ? "akhir pekan (Sabtu)" : null,
      ...(pt.dayAnomalies || []).map((a) => (a.type === "drop" ? `penurunan pada ${a.sku}` : `lonjakan pada ${a.sku}`)),
    ].filter(Boolean);
    const tagText = tags.length > 0 ? ` (${tags.join(", ")})` : "";
    if (pt.kind === "forecast") {
      const directionWord = pt.isHoliday || pt.isSunday ? "rendah" : "tinggi";
      return `Mengapa prediksi barang keluar untuk ${scopeName} pada tanggal ${dateLabel} ${directionWord} di angka ${pt.predicted} ${unit} (kisaran ${pt.lower}-${pt.upper} ${unit})${tagText}? Jelaskan penyebab utamanya dan langkah antisipasi stok yang disarankan.`;
    }
    return `Mengapa realisasi barang keluar untuk ${scopeName} pada tanggal ${dateLabel} berada di angka ${pt.actual} ${unit}${tagText}? Jelaskan faktor pendorongnya dan apakah perlu penyesuaian stok.`;
  };

  const selectedProd = useMemo(() => {
    if (selectedSku !== "ALL") {
      return modeledProducts.find((p) => p.sku === selectedSku) || modeledProducts[0] || null;
    }
    return null;
  }, [selectedSku, modeledProducts]);

  const runwaySkuRow = useMemo(() => {
    if (selectedSku !== "ALL") {
      return simMatrixRows.find((r) => r.sku === selectedSku) || simMatrixRows[0] || null;
    }
    return simMatrixRows.find((r) => r.stockHealth === "critical") || simMatrixRows[0] || null;
  }, [selectedSku, simMatrixRows]);

  const runwayProd = useMemo(() => {
    if (!runwaySkuRow) return null;
    return modeledProducts.find((p) => p.sku === runwaySkuRow.sku) || null;
  }, [runwaySkuRow, modeledProducts]);

  const anomalyByDate = useMemo(() => {
    const map = new Map();
    for (const an of anomalies) {
      if (selectedSku !== "ALL" && an.sku !== selectedSku) continue;
      if (!map.has(an.date)) map.set(an.date, []);
      map.get(an.date).push(an);
    }
    return map;
  }, [anomalies, selectedSku]);

  // Tampilkan 30 hari histori terakhir pada grafik agar garis prediksi terlihat jelas dan tidak terlalu rapat
  const rawHistorySeries = useMemo(() => {
    const allHist = selectedProd
      ? (selectedProd.recentHistory || []).map((val, idx) => ({
          date: demandTimeline?.historyDays?.[idx]?.date || `H-${idx + 1}`,
          actual: Number(val) || 0,
        }))
      : demandTimeline?.historyDays || [];
    return allHist.slice(-30);
  }, [selectedProd, demandTimeline]);

  const rawForecastSeries = useMemo(() => {
    if (selectedProd) {
      const series = selectedProd.quantiles?.p50 || selectedProd.pointForecast || [];
      return series.map((val, idx) => {
        const baseMeta = demandTimeline?.forecastDays?.[idx] || {};
        const pred = Number(val) || 0;
        const low = Number(selectedProd.quantiles?.p10?.[idx] ?? selectedProd.lowerBand?.[idx] ?? pred * 0.72) || 0;
        const high = Number(selectedProd.quantiles?.[upperQuantileKey]?.[idx] ?? selectedProd.quantiles?.p90?.[idx] ?? selectedProd.upperBand?.[idx] ?? pred * 1.25) || 0;
        return {
          date: baseMeta.date || `+${idx + 1}h`,
          predicted: Number(pred.toFixed(1)),
          lower: Number(low.toFixed(1)),
          upper: Number(Math.max(pred, high).toFixed(1)),
          isSunday: Boolean(baseMeta.isSunday),
          isWeekend: Boolean(baseMeta.isWeekend),
          isPayday: Boolean(baseMeta.isPayday),
          isHoliday: Boolean(baseMeta.isHoliday),
          isPreHoliday: Boolean(baseMeta.isPreHoliday),
          preHolidayDaysAway: baseMeta.preHolidayDaysAway ?? null,
        };
      });
    }
    return (demandTimeline?.forecastDays || []).map((d) => {
      const pred = Number(d?.p50 ?? d?.predicted) || 0;
      const low = Number(d?.p10 ?? d?.lower) || 0;
      const high = Number(d?.[upperQuantileKey] ?? d?.p90 ?? d?.upper) || 0;
      return {
        ...d,
        predicted: Number(pred.toFixed(1)),
        lower: Number(low.toFixed(1)),
        upper: Number(Math.max(pred, high).toFixed(1)),
      };
    });
  }, [selectedProd, demandTimeline, upperQuantileKey]);

  const runwaySeries = useMemo(() => {
    if (!runwaySkuRow) return [];
    const baseDaily = Number(runwaySkuRow.dailyUsage || runwayProd?.dailyUsage || 10);
    const normalArr = runwayProd?.quantiles?.p50 || Array.from({ length: horizon }, () => baseDaily);
    const highArr = runwayProd?.quantiles?.p90 || normalArr.map((v) => v * 1.3);
    const startStock = Number(runwaySkuRow.netStock ?? runwaySkuRow.current ?? 0);
    const leadDays = Math.max(1, Number(runwaySkuRow.leadTimeDays || 3));
    const poQty = Math.max(0, Number(runwaySkuRow.simOrderQty || 0));

    let curNormal = startStock;
    let curHigh = startStock;
    let curWithPo = startStock;
    const rows = [
      {
        day: 0,
        date: "Hari Ini",
        normalStock: Number(curNormal.toFixed(1)),
        highStock: Number(curHigh.toFixed(1)),
        withPoStock: Number(curWithPo.toFixed(1)),
      },
    ];
    for (let i = 0; i < horizon; i++) {
      const dNorm = Number(normalArr[i] ?? baseDaily);
      const dHigh = Number(highArr[i] ?? baseDaily * 1.3);
      curNormal = Math.max(0, curNormal - dNorm);
      curHigh = Math.max(0, curHigh - dHigh);
      if (i + 1 === leadDays && poQty > 0) {
        curWithPo += poQty;
      }
      curWithPo = Math.max(0, curWithPo - dNorm);
      rows.push({
        day: i + 1,
        date: demandTimeline?.forecastDays?.[i]?.date || `+${i + 1}h`,
        normalStock: Number(curNormal.toFixed(1)),
        highStock: Number(curHigh.toFixed(1)),
        withPoStock: Number(curWithPo.toFixed(1)),
      });
    }
    return rows;
  }, [runwaySkuRow, runwayProd, horizon, demandTimeline]);

  const plotLeft = 52;
  const plotWidth = 720;
  const plotBottom = 225;
  const plotHeight = 170;

  const renderDemandChart = () => {
    const chartSeries = [
      ...rawHistorySeries.map((d, i) => ({
        ...d,
        actual: Number(d?.actual) || 0,
        kind: "actual",
        idx: i,
        dayAnomalies: anomalyByDate.get(d.date) || [],
      })),
      ...rawForecastSeries.map((d, i) => ({
        ...d,
        kind: "forecast",
        idx: rawHistorySeries.length + i,
        dayAnomalies: [],
      })),
    ];

    const chartMaxVal = Math.max(
      5,
      ...chartSeries.map((d) => {
        const v = d.kind === "actual" ? Number(d.actual) : Number(d.upper || d.predicted || 0);
        return Number.isFinite(v) ? v : 0;
      })
    );
    const yCeiling = Math.max(5, Math.ceil(chartMaxVal * 1.15));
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
            ...[...rawForecastSeries]
              .reverse()
              .map((d, i) => `${xAt(rawHistorySeries.length + rawForecastSeries.length - 1 - i)},${yAt(d.lower)}`),
          ].join(" ")
        : "";

    return (
      <>
        <div className="ai-legend">
          <span>
            <i style={{ background: "#286b5c" }} />
            Aktual Keluar
          </span>
          <span>
            <i style={{ background: "#3b6998" }} />
            Prediksi TimesFM
          </span>
          <span>
            <i style={{ background: "#bfdbfe" }} />
            Rentang Prediksi
          </span>
          <span>
            <i style={{ background: "#dc2626" }} />
            Lonjakan Tidak Biasa
          </span>
        </div>

        <div className="ai-chart-wrap">
          <svg viewBox="0 0 800 275" role="img" aria-label="Grafik Prediksi Barang Keluar">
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
              <>
                <line x1={xAt(splitIdx)} x2={xAt(splitIdx)} y1={plotBottom - plotHeight} y2={plotBottom} stroke="#94a3b8" strokeDasharray="3 3" />
                <text x={xAt(splitIdx)} y={plotBottom - plotHeight - 8} textAnchor="middle" fill="#64748b" fontSize="11" fontWeight="700">
                  Mulai Prediksi
                </text>
              </>
            )}
            {bandPolygon && <polygon points={bandPolygon} fill="rgba(59, 105, 152, 0.16)" />}
            {actualPoints && (
              <polyline points={actualPoints} fill="none" stroke="#286b5c" strokeWidth="2.5" strokeLinejoin="round" />
            )}
            {forecastLine && (
              <polyline points={forecastLine} fill="none" stroke="#3b6998" strokeWidth="2.8" strokeDasharray="6 4" strokeLinejoin="round" />
            )}
            {chartSeries.map((pt) => {
              const cx = xAt(pt.idx);
              const cy = yAt(pt.kind === "actual" ? pt.actual : pt.predicted);
              const hasAnom = pt.dayAnomalies.length > 0;
              const isDrop = pt.dayAnomalies.some((a) => a.type === "drop");
              const baseR = hasAnom ? 5 : pt.isPreHoliday || pt.isHoliday || pt.isPayday ? 4 : 2.8;
              const fill = hasAnom
                ? isDrop
                  ? "#0e7490"
                  : "#dc2626"
                : pt.kind === "actual"
                ? "#286b5c"
                : pt.isHoliday
                ? "#64748b"
                : pt.isPreHoliday
                ? "#d97706"
                : pt.isPayday
                ? "#b47b2b"
                : "#3b6998";
              return (
                <g
                  key={`${pt.kind}-${pt.idx}`}
                  onMouseEnter={() => {
                    if (!pinnedPoint) setHoveredPoint({ mode: "demand", pt });
                  }}
                  onClick={() => {
                    const next = { mode: "demand", pt };
                    setPinnedPoint((prev) => (prev?.mode === "demand" && prev?.pt?.idx === pt.idx ? null : next));
                    setHoveredPoint(next);
                  }}
                  style={{ cursor: "pointer" }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={activePoint?.mode === "demand" && activePoint?.pt?.idx === pt.idx ? 6 : baseR}
                    fill={fill}
                    stroke="#ffffff"
                    strokeWidth="1.5"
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

        {activePoint?.mode === "demand" && activePoint.pt ? (
          <div className="ai-chart-tooltip">
            <strong>{formatShortDate(activePoint.pt.date)}</strong>
            <span>
              {activePoint.pt.kind === "actual"
                ? `Aktual keluar: ${activePoint.pt.actual} ${selectedProd?.unit || "unit"}`
                : `Prediksi: ${activePoint.pt.predicted} (kisaran ${activePoint.pt.lower} - ${activePoint.pt.upper} ${selectedProd?.unit || "unit"})`}
            </span>
            {activePoint.pt.isHoliday && (
              <button
                type="button"
                className="ai-score-pill is-blue ai-pill-btn"
                title="Hari Libur Nasional (operasional/ekspedisi sepi)"
                onClick={() => onAskAi?.(buildDemandAskPrompt(activePoint.pt))}
              >
                Hari Libur Nasional
              </button>
            )}
            {activePoint.pt.isPreHoliday && (
              <button
                type="button"
                className="ai-score-pill is-warn ai-pill-btn"
                title="Klik untuk tanya AI penyebab lonjakan menjelang libur"
                onClick={() => onAskAi?.(buildDemandAskPrompt(activePoint.pt))}
              >
                Menjelang Libur (H-{activePoint.pt.preHolidayDaysAway || 1})
              </button>
            )}
            {activePoint.pt.isPayday && (
              <button
                type="button"
                className="ai-score-pill is-warn ai-pill-btn"
                title="Klik untuk tanya AI penyebab lonjakan Payday"
                onClick={() => onAskAi?.(buildDemandAskPrompt(activePoint.pt))}
              >
                Payday
              </button>
            )}
            {activePoint.pt.isWeekend && (
              <button
                type="button"
                className="ai-score-pill is-blue ai-pill-btn"
                title="Klik untuk tanya AI pola akhir pekan"
                onClick={() => onAskAi?.(buildDemandAskPrompt(activePoint.pt))}
              >
                {activePoint.pt.isSunday ? "Hari Minggu" : "Akhir Pekan"}
              </button>
            )}
            {activePoint.pt.dayAnomalies?.map((a, idx) => (
              <button
                key={idx}
                type="button"
                className={`ai-score-pill ${a.type === "drop" ? "is-blue" : "is-bad"} ai-pill-btn`}
                onClick={() => onAskAi?.(buildDemandAskPrompt(activePoint.pt))}
              >
                {a.type === "drop" ? `Turun ${a.sku}` : `Lonjakan ${a.sku}`}
              </button>
            ))}
            {onAskAi && (
              <button
                type="button"
                className="ai-detail-toggle-btn ai-tooltip-ask-btn"
                onClick={() => onAskAi(buildDemandAskPrompt(activePoint.pt))}
              >
                Tanya AI kenapa di sini{" "}
                {activePoint.pt.isHoliday ||
                activePoint.pt.isSunday ||
                activePoint.pt.dayAnomalies?.some((a) => a.type === "drop")
                  ? "turun"
                  : "tinggi"}
              </button>
            )}
          </div>
        ) : (
          <p className="ai-method">
            {timesfmActive
              ? "Klik titik grafik untuk mengunci tanggal lalu tanya AI penyebab lonjakan atau penurunannya."
              : "Server TimesFM belum menyala; klik titik grafik untuk cek detail atau tanya AI."}
          </p>
        )}
      </>
    );
  };

  const renderRunwayChart = () => {
    if (!runwaySkuRow || runwaySeries.length === 0) {
      return <p className="ai-empty">Pilih produk untuk melihat simulasi kapan stok habis.</p>;
    }
    const maxVal = Math.max(
      10,
      runwaySkuRow.reorder || 0,
      ...runwaySeries.map((r) => Math.max(r.normalStock, r.highStock, r.withPoStock))
    );
    const yCeiling = Math.max(10, Math.ceil(maxVal * 1.15));
    const totalCols = Math.max(2, runwaySeries.length);
    const xAt = (i) => plotLeft + (i / (totalCols - 1)) * plotWidth;
    const yAt = (v) => plotBottom - (Math.max(0, v) / yCeiling) * plotHeight;
    const leadDays = Math.max(1, Number(runwaySkuRow.leadTimeDays || 3));

    const normalLine = runwaySeries.map((d, i) => `${xAt(i)},${yAt(d.normalStock)}`).join(" ");
    const highLine = runwaySeries.map((d, i) => `${xAt(i)},${yAt(d.highStock)}`).join(" ");
    const poLine = runwaySeries.map((d, i) => `${xAt(i)},${yAt(d.withPoStock)}`).join(" ");
    const reorderY = yAt(runwaySkuRow.reorder || 0);

    return (
      <>
        <div className="ai-legend">
          <span>
            <i style={{ background: "#3b6998" }} />
            Sisa Stok Normal
          </span>
          <span>
            <i style={{ background: "#dc2626" }} />
            Jika Permintaan Ramai
          </span>
          {runwaySkuRow.simOrderQty > 0 && (
            <span>
              <i style={{ background: "#16a34a" }} />
              Jika PO +{runwaySkuRow.simOrderQty} {runwaySkuRow.unit} Hari Ini
            </span>
          )}
          <span>
            <i style={{ background: "#d97706" }} />
            Batas Aman ({runwaySkuRow.reorder} {runwaySkuRow.unit})
          </span>
        </div>

        <div className="ai-chart-wrap">
          <svg viewBox="0 0 800 275" role="img" aria-label={`Prediksi stok habis ${runwaySkuRow.name}`}>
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
            <line x1={plotLeft} x2={plotLeft + plotWidth} y1={reorderY} y2={reorderY} stroke="#d97706" strokeDasharray="5 4" strokeWidth="1.5" />
            {leadDays < runwaySeries.length && (
              <>
                <line x1={xAt(leadDays)} x2={xAt(leadDays)} y1={plotBottom - plotHeight} y2={plotBottom} stroke="#16a34a" strokeDasharray="3 3" />
                <text x={xAt(leadDays)} y={plotBottom - plotHeight - 8} textAnchor="middle" fill="#166534" fontSize="11" fontWeight="700">
                  PO Tiba (+{leadDays}h)
                </text>
              </>
            )}
            {runwaySkuRow.simOrderQty > 0 && (
              <polyline points={poLine} fill="none" stroke="#16a34a" strokeWidth="2.5" strokeDasharray="6 3" strokeLinejoin="round" />
            )}
            <polyline points={highLine} fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinejoin="round" />
            <polyline points={normalLine} fill="none" stroke="#3b6998" strokeWidth="3" strokeLinejoin="round" />
            {runwaySeries.map((pt, i) => (
              <g
                key={pt.day}
                onMouseEnter={() => {
                  if (!pinnedPoint) setHoveredPoint({ mode: "runway", pt });
                }}
                onClick={() => {
                  const next = { mode: "runway", pt };
                  setPinnedPoint((prev) => (prev?.mode === "runway" && prev?.pt?.day === pt.day ? null : next));
                  setHoveredPoint(next);
                }}
                style={{ cursor: "pointer" }}
              >
                <circle
                  cx={xAt(i)}
                  cy={yAt(pt.normalStock)}
                  r={activePoint?.mode === "runway" && activePoint?.pt?.day === pt.day ? 5.5 : 3}
                  fill="#3b6998"
                  stroke="#fff"
                  strokeWidth="1.5"
                />
                <circle cx={xAt(i)} cy={yAt(pt.normalStock)} r="10" fill="transparent" />
              </g>
            ))}
            {[0, Math.floor(runwaySeries.length * 0.33), Math.floor(runwaySeries.length * 0.66), runwaySeries.length - 1]
              .filter((v, i, a) => a.indexOf(v) === i && runwaySeries[v])
              .map((idx) => (
                <text key={idx} x={xAt(idx)} y="252" textAnchor={idx === 0 ? "start" : idx === runwaySeries.length - 1 ? "end" : "middle"}>
                  {idx === 0 ? "Hari Ini" : formatShortDate(runwaySeries[idx].date)}
                </text>
              ))}
          </svg>
        </div>

        <div className="ai-chart-tooltip">
          <strong>{runwaySkuRow.name}</strong>
          {activePoint?.mode === "runway" && activePoint.pt ? (
            <>
              <span>
                {activePoint.pt.day === 0 ? "Hari Ini" : formatShortDate(activePoint.pt.date)}: Sisa normal{" "}
                <strong>{activePoint.pt.normalStock}</strong> · Jika ramai <strong>{activePoint.pt.highStock}</strong>
                {runwaySkuRow.simOrderQty > 0 ? ` · Dengan PO: ${activePoint.pt.withPoStock}` : ""} {runwaySkuRow.unit}
              </span>
              {onAskAi && (
                <button
                  type="button"
                  className="ai-detail-toggle-btn ai-tooltip-ask-btn"
                  onClick={() =>
                    onAskAi(
                      `Jelaskan kondisi stok ${runwaySkuRow.name} (${runwaySkuRow.sku}) pada ${
                        activePoint.pt.day === 0 ? "hari ini" : formatShortDate(activePoint.pt.date)
                      } (sisa normal ${activePoint.pt.normalStock}, jika ramai ${activePoint.pt.highStock} ${runwaySkuRow.unit}) dan kapan sebaiknya PO dibuat.`
                    )
                  }
                >
                  Tanya AI tentang titik ini
                </button>
              )}
            </>
          ) : (
            <span>
              Stok bersih: <strong>{runwaySkuRow.netStock} {runwaySkuRow.unit}</strong> · Perkiraan habis:{" "}
              <strong>
                {runwaySkuRow.daysLeftP90 ?? runwaySkuRow.simDaysLeft ?? "-"} - {runwaySkuRow.daysLeftP50 ?? runwaySkuRow.simDaysLeft ?? "-"} hari
              </strong>
            </span>
          )}
        </div>
      </>
    );
  };

  return (
    <section className="dashboard-card ai-forecast" aria-label="Grafik Prediksi TimesFM">
      <div className="ai-card-heading ai-demand-heading">
        <div>
          <h2>{mode === "demand" ? "Prediksi Barang Keluar" : "Prediksi Kapan Stok Habis"}</h2>
          <p>
            {mode === "demand"
              ? `Histori 30 hari terakhir dibandingkan proyeksi TimesFM ${horizon} hari ke depan.`
              : "Simulasi sisa stok hingga batas aman dan kapan pesanan PO baru tiba di gudang."}
          </p>
        </div>
        <div className="ai-chart-controls">
          <div className="ai-horizon-group" role="tablist" aria-label="Pilih tampilan grafik">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "demand"}
              className={`ai-horizon-btn${mode === "demand" ? " is-active" : ""}`}
              onClick={() => {
                onModeChange("demand");
                setHoveredPoint(null);
                setPinnedPoint(null);
              }}
            >
              Prediksi Keluar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "runway"}
              className={`ai-horizon-btn${mode === "runway" ? " is-active" : ""}`}
              onClick={() => {
                onModeChange("runway");
                setHoveredPoint(null);
                setPinnedPoint(null);
              }}
            >
              Kapan Stok Habis
            </button>
          </div>

          <select
            className="ai-sku-select"
            aria-label="Pilih produk grafik"
            value={mode === "runway" && selectedSku === "ALL" ? runwaySkuRow?.sku || "" : selectedSku}
            onChange={(e) => {
              onSelectSku(e.target.value);
              setHoveredPoint(null);
              setPinnedPoint(null);
            }}
          >
            {mode === "demand" && <option value="ALL">Semua Produk</option>}
            {modeledProducts.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.name} ({p.unit})
              </option>
            ))}
          </select>
        </div>
      </div>

      {mode === "demand" ? renderDemandChart() : renderRunwayChart()}
    </section>
  );
});

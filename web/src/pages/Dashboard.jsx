import { typeOf } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import React, { useEffect, useRef, useState, useMemo } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import Icon from "../components/DashboardIcon.jsx";
import { stockStatus, isActiveInventoryItem } from "../data/inventory.js";
import { shiftsApi, staffConfigsApi, warehouseLayoutApi } from "../utils/api.js";
import { dateKey } from "../utils/reportData.js";
import { computeDailyUsageMap } from "../utils/aiInsights.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";

function StockFlow({ period, onPeriodChange, movements = [] }) {
  const { t, locale } = useI18n();
  const daysCount = period === "7" ? 7 : 14;
  const rows = useMemo(() => {
    if (!movements || movements.length === 0) return [];
    const today = new Date();
    const bucket = new Map();
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000);
      const key = dateKey(d.toISOString());
      const label = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(d);
      bucket.set(key, { key, day: label, incoming: 0, outgoing: 0 });
    }
    for (const m of movements) {
      const k = dateKey(m.date);
      const row = bucket.get(k);
      if (!row) continue;
      const ch = Number(m.change) || 0;
      if (ch > 0) row.incoming += ch;
      else if (ch < 0) row.outgoing += Math.abs(ch);
    }
    return Array.from(bucket.values());
  }, [movements, daysCount, locale]);
  const [selected, setSelected] = useState(null);

  if (!rows || rows.length === 0) {
    return (
      <section className="dashboard-card flow-card" aria-labelledby="stock-flow-title">
        <div className="card-heading">
          <div>
            <h2 id="stock-flow-title">{t("dashboard.stockFlow")}</h2>
            <p>{t("dashboard.stockFlowSubtitle")}</p>
          </div>
          <label>
            <span className="sr-only">Stock flow period</span>
            <select value={period} onChange={(event) => onPeriodChange(event.target.value)}>
              <option value="14">{t("dashboard.last14Days")}</option>
              <option value="7">7d</option>
            </select>
          </label>
        </div>
        <div style={{ padding: "3rem 1.5rem", textAlign: "center", color: "#737b6c" }}>
          <p>{t("dashboard.noStockFlow")}</p>
        </div>
      </section>
    );
  }

  const left = 48, right = 738, top = 32, bottom = 204;
  const maxVal = Math.max(100, ...rows.map((r) => Math.max(r.incoming || 0, r.outgoing || 0)));
  const point = (row, index, key) => [
    left + (index * (right - left)) / Math.max(1, rows.length - 1),
    bottom - ((row[key] || 0) / maxVal) * (bottom - top),
  ];
  const line = (key) => {
    const points = rows.map((row, index) => point(row, index, key));
    return points.reduce((path, current, index) => {
      if (!index) return `M${current.join(",")}`;
      const previous = points[index - 1],
        before = points[Math.max(0, index - 2)],
        after = points[Math.min(points.length - 1, index + 1)];
      const c1 = [previous[0] + (current[0] - before[0]) / 6, previous[1] + (current[1] - before[1]) / 6];
      const c2 = [current[0] - (after[0] - previous[0]) / 6, current[1] - (after[1] - previous[1]) / 6];
      return `${path} C${c1.join(",")} ${c2.join(",")} ${current.join(",")}`;
    }, "");
  };
  const area = (key) => `${line(key)} L${right},${bottom} L${left},${bottom} Z`;
  const peakIndex = rows.findIndex((row) => row.outgoing === Math.max(...rows.map((item) => item.outgoing || 0)));
  const activeIndex = selected === null ? (peakIndex >= 0 ? peakIndex : 0) : Math.min(selected, rows.length - 1);
  const active = rows[activeIndex] || { day: "Today", incoming: 0, outgoing: 0 };
  const [px, py] = point(active, activeIndex, "outgoing");

  return (
    <section className="dashboard-card flow-card" aria-labelledby="stock-flow-title">
      <div className="card-heading">
        <div>
          <h2 id="stock-flow-title">{t("dashboard.stockFlow")}</h2>
          <p>{t("dashboard.stockFlowSubtitle")}</p>
        </div>
        <label>
          <span className="sr-only">Stock flow period</span>
          <select
            value={period}
            onChange={(event) => {
              setSelected(null);
              onPeriodChange(event.target.value);
            }}
          >
            <option value="14">Last 14 days</option>
            <option value="7">Last 7 days</option>
          </select>
        </label>
      </div>
      <div className="flow-legend">
        <span><i className="in-dot" />In</span>
        <span><i className="out-dot" />Out</span>
      </div>
      <svg className="flow-chart" viewBox="0 0 780 240" role="img" aria-label="Stock movement">
        <defs>
          <linearGradient id="incoming-area" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#bcf0ba" stopOpacity=".8" />
            <stop offset="1" stopColor="#bcf0ba" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="outgoing-area" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#fef2f2" stopOpacity=".9" />
            <stop offset="1" stopColor="#fef2f2" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, Math.round(maxVal / 2), maxVal].map((value) => (
          <g key={value}>
            <line x1={left} x2={right} y1={bottom - (value / maxVal) * (bottom - top)} y2={bottom - (value / maxVal) * (bottom - top)} stroke="#e2e7dd" strokeDasharray="3 4" />
            <text x="25" y={bottom - (value / maxVal) * (bottom - top) + 4} textAnchor="end" fill="#737b6c" fontSize="10">
              {formatNumber(value)}
            </text>
          </g>
        ))}
        <path d={area("incoming")} fill="url(#incoming-area)" />
        <path d={area("outgoing")} fill="url(#outgoing-area)" />
        <path d={line("incoming")} fill="none" stroke="#449e8a" strokeWidth="2.3" strokeLinejoin="round" />
        <path d={line("outgoing")} fill="none" stroke="#dc2626" strokeWidth="2.3" strokeLinejoin="round" />
        <line x1={px} x2={px} y1={py} y2={bottom} stroke="#dc2626" strokeDasharray="4 4" />
        <circle cx={px} cy={py} r="5" fill="#dc2626" stroke="white" strokeWidth="2" />
        <g transform={`translate(${Math.max(50, Math.min(px - 60, 620))},${Math.max(0, py - 60)})`}>
          <rect width="120" height="40" rx="7" fill="#dc2626" />
          <text x="60" y="16" textAnchor="middle" fill="white" fontSize="10">
            {selected === null ? "Stock Flow" : `${active.day}: Out ${active.outgoing}`}
          </text>
          <text x="60" y="29" textAnchor="middle" fill="white" fontSize="10">
            {`In ${active.incoming} units`}
          </text>
        </g>
      </svg>
    </section>
  );
}

function Dashboard({ manager, warehouse, onSignOut, onNavigate, inventory = [], movements = [], shipments = [], regional }) {
  const { t, locale } = useI18n();
  const activeTimeZone = regional?.timeZone || "Asia/Jakarta";
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("14");
  const [navOpen, setNavOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const searchRef = useRef(null);
  const dialogRef = useRef(null);
  const displayName = manager?.fullName || manager?.name || "Manager";
  const firstName = displayName.trim().split(/\s+/)[0] || "Manager";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("dashboard.goodMorning") : hour < 18 ? t("dashboard.goodAfternoon") : t("dashboard.goodEvening");
  const warehouseName = warehouse?.warehouseName || "Main Warehouse";

  const todayStats = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const isToday = (s) => {
      const d = s.scheduledDate || s.arrivalDate || s.created_at || s.date || "";
      return typeof d === "string" && d.slice(0, 10) === todayKey;
    };
    const inboundToday = (shipments || []).filter(
      (s) => (!s.type || s.type === "inbound") && isToday(s)
    ).length;
    const outboundToday = (shipments || []).filter(
      (s) => s.type === "outbound" && isToday(s)
    ).length;
    const movedToday = (shipments || []).filter(
      (s) => (s.type === "transfer" || s.type === "putaway" || s.type === "mutation") && isToday(s)
    ).length;
    return [
      { label: t("inbound.title"), value: inboundToday, unit: "shipment", tone: "green", onClick: () => onNavigate?.("inbound") },
      { label: t("outbound.title"), value: outboundToday, unit: "shipment", tone: "primary", onClick: () => onNavigate?.("outbound") },
      { label: t("inventory.moveRack"), value: movedToday, unit: t("common.units"), tone: "neutral", onClick: () => onNavigate?.("inventory") },
    ];
  }, [shipments, onNavigate, t]);

  // Filter inventaris aktif: produk yang masih dalam proses Inbound (belum di-ACC / belum masuk rak)
  // TIDAK dihitung dalam stok inventaris aktif dashboard
  const activeInventory = useMemo(() => {
    return (inventory || []).filter(isActiveInventoryItem);
  }, [inventory]);

  const usageMap = useMemo(() => computeDailyUsageMap(movements), [movements]);

  // Dynamic live stock items based on REAL active inventory
  const liveStockItems = useMemo(() => {
    return activeInventory
      .filter((item) => (Number(item.current) || 0) < (Number(item.reorder) || 15))
      .map((item) => {
        const usage = usageMap[item.sku] || null;
        return {
          code: item.sku,
          name: item.name,
          category: item.category || "General",
          rack: item.rack || "Unassigned",
          current: Number(item.current) || 0,
          reorder: Number(item.reorder) || 15,
          days: item.current > 0 && usage ? Math.ceil(item.current / usage) : (item.current > 0 ? Math.ceil(item.current / 3) : 0),
          status: stockStatus(item),
        };
      });
  }, [activeInventory, usageMap]);

  const filtered = liveStockItems.filter((item) =>
    `${item.code} ${item.name} ${item.rack}`.toLowerCase().includes(search.toLowerCase().trim())
  );

  // Dynamic metrics calculated from REAL active inventory
  const liveMetrics = useMemo(() => {
    const totalItems = activeInventory.length;
    const inStock = activeInventory.filter((item) => (Number(item.current) || 0) >= (Number(item.reorder) || 15)).length;
    const lowStock = activeInventory.filter((item) => (Number(item.current) || 0) > 0 && (Number(item.current) || 0) < (Number(item.reorder) || 15)).length;
    const outOfStock = activeInventory.filter((item) => (Number(item.current) || 0) === 0).length;

    return [
      { label: t("dashboard.totalProducts"), value: formatNumber(totalItems), trend: t("dashboard.activeLabel"), icon: "box", tone: "green" },
      { label: t("dashboard.inStock"), value: formatNumber(inStock), trend: t("dashboard.healthyLabel"), icon: "box", tone: "green" },
      { label: t("dashboard.lowStock"), value: formatNumber(lowStock), trend: t("dashboard.reorderLabel"), icon: "warning", tone: "rose" },
      { label: t("dashboard.outOfStock"), value: formatNumber(outOfStock), trend: t("dashboard.emptyLabel"), icon: "close", tone: "rose" },
    ];
  }, [activeInventory, t]);

  const [layoutOccupiedCount, setLayoutOccupiedCount] = useState(null);

  useEffect(() => {
    const whId = warehouse?.id;
    if (!whId) {
      setLayoutOccupiedCount(null);
      return undefined;
    }
    let cancelled = false;
    warehouseLayoutApi.getLayout(whId).then((data) => {
      if (cancelled || !data) return;
      const slots = Array.isArray(data.occupied_slots) ? data.occupied_slots : [];
      const uniqueCodes = new Set(
        slots
          .map((s) =>
            String(
              s.location_code ||
                s.address_code ||
                s.code ||
                s.slot_code ||
                `${s.rack_id}:${s.bay_number}:${s.level_number}:${s.position_number}`
            )
              .trim()
              .toUpperCase()
          )
          .filter(Boolean)
      );
      setLayoutOccupiedCount(uniqueCodes.size);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [warehouse?.id]);

  // Capacity calculations based on occupied slots (1 occupied slot = full)
  const { usedSlots, totalSlots, usedPercent, availableSlots } = useMemo(() => {
    const occupied = new Set();
    activeInventory.forEach((item) => {
      if ((Number(item.current) || 0) > 0) {
        const rawSlot = item.slot || item.location_code || item.rack || item.id || item.sku;
        if (typeof rawSlot === "string" && rawSlot.includes(",")) {
          rawSlot
            .split(",")
            .map((t) => t.trim())
            .filter((t) => t && t.toUpperCase() !== "UNASSIGNED")
            .forEach((t) => occupied.add(t));
        } else {
          occupied.add(rawSlot);
        }
      }
    });
    const snapshotOccupied = Array.isArray(warehouse?.occupied_slots) ? warehouse.occupied_slots.length : null;
    const used =
      layoutOccupiedCount !== null
        ? layoutOccupiedCount
        : snapshotOccupied !== null
          ? snapshotOccupied
          : occupied.size;
    const racks = warehouse?.layout?.racks || warehouse?.racks || [];
    const layoutSlots = Array.isArray(racks)
      ? racks
          .filter((r) => !r.retired_at)
          .reduce((sum, r) => {
            const levels = Number(r.level_count ?? r.levels) || 0;
            const bays = Number(r.bay_count ?? r.bays) || 0;
            const isRot = Number(r.rotation) === 90 || Number(r.rotation) === 270;
            const rawLen = Number(r.length_mm) || 0;
            const rawDep = Number(r.depth_mm) || 0;
            const rw = isRot ? rawDep : rawLen;
            const rl = isRot ? rawLen : rawDep;
            const isVertical = Boolean(r.slot_rotated || isRot || rl > rw);
            const shortDim = isVertical ? rw : rl;
            const slotDepthSpan = Number(r.slot_depth_mm) || 500;
            const hasExplicitDepthUnit = Number(r.slot_depth_mm) > 0 || r.merge_slots !== undefined;
            const positionsPerBay = r.merge_slots
              ? 1
              : Number(r.positions_per_bay ?? r.positionsPerBay) ||
                (hasExplicitDepthUnit && shortDim > 0 ? Math.max(1, Math.round(shortDim / Math.max(100, slotDepthSpan))) : 1);
            return sum + (Number(r.slots?.length ?? r.totalSlots ?? (levels && bays ? levels * bays * positionsPerBay : 0)) || 0);
          }, 0)
      : 0;
    const total = Number(warehouse?.totalSlots || warehouse?.total_slots || layoutSlots) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
    return {
      usedSlots: used,
      totalSlots: total,
      usedPercent: pct,
      availableSlots: Math.max(0, total - used),
    };
  }, [activeInventory, warehouse, layoutOccupiedCount]);

  // Shift, team & attendance data sync
  const [shifts, setShifts] = useState([]);
  const [teamsList, setTeamsList] = useState([]);
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    shiftsApi.getAll().then((data) => {
      if (Array.isArray(data)) setShifts(data);
    }).catch(() => {});
    staffConfigsApi.getTeams().then((data) => {
      if (Array.isArray(data)) setTeamsList(data);
    }).catch(() => {});
    const timer = setInterval(() => setNowTick(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const { todayStr, yesterdayStr, curTotal } = useMemo(() => {
    const fmtDate = (d) => new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: activeTimeZone,
    }).format(d);
    const parts = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: activeTimeZone,
    }).formatToParts(nowTick);
    const hh = Number(parts.find((p) => p.type === "hour")?.value || 0);
    const mm = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return {
      todayStr: fmtDate(nowTick),
      yesterdayStr: fmtDate(new Date(nowTick.getTime() - 86400000)),
      curTotal: hh * 60 + mm,
    };
  }, [nowTick, activeTimeZone]);

  const activeShiftInfo = useMemo(() => {
    const todayShifts = shifts.filter((s) => {
      const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
      return sDate === todayStr;
    });

    const isShiftActive = (sh) => {
      const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
      const start = String(sh.start_time || "").slice(0, 5);
      const end = String(sh.end_time || "").slice(0, 5);
      if (!start || !end) return false;
      const [shH, shM] = start.split(":").map(Number);
      const [ehH, ehM] = end.split(":").map(Number);
      const startTotal = shH * 60 + shM;
      const endTotal = ehH * 60 + ehM;
      if (endTotal < startTotal) {
        if (sDate === todayStr) return curTotal >= startTotal;
        if (sDate === yesterdayStr) return curTotal < endTotal;
        return false;
      }
      return sDate === todayStr && curTotal >= startTotal && curTotal < endTotal;
    };

    const activeShiftsNow = shifts.filter(isShiftActive);
    const activeNow = activeShiftsNow[0] || null;

    const getTeamNames = (shiftArr) =>
      Array.from(
        new Set(
          shiftArr
            .flatMap((s) =>
              teamsList
                .filter((tm) => (tm.memberIds || []).some((id) => Number(id) === Number(s.user_id)))
                .map((tm) => tm.name)
            )
        )
      );

    const activeKey = activeNow
      ? `${String(activeNow.start_time).slice(0, 5)}-${String(activeNow.end_time).slice(0, 5)}`
      : null;
    const sameWindowActiveShifts = activeKey
      ? activeShiftsNow.filter(
          (s) => `${String(s.start_time).slice(0, 5)}-${String(s.end_time).slice(0, 5)}` === activeKey
        )
      : [];
    const activeTeams = getTeamNames(sameWindowActiveShifts);

    let nextShift = null;
    let nextStartMin = Infinity;
    for (const sh of todayShifts) {
      const start = String(sh.start_time || "").slice(0, 5);
      if (!start) continue;
      const [shH, shM] = start.split(":").map(Number);
      const startTotal = shH * 60 + shM;
      if (startTotal > curTotal && startTotal < nextStartMin) {
        nextStartMin = startTotal;
        nextShift = sh;
      }
    }
    const nextKey = nextShift
      ? `${String(nextShift.start_time).slice(0, 5)}-${String(nextShift.end_time).slice(0, 5)}`
      : null;
    const nextShifts = nextKey
      ? todayShifts.filter(
          (s) => `${String(s.start_time).slice(0, 5)}-${String(s.end_time).slice(0, 5)}` === nextKey
        )
      : [];
    const nextTeams = getTeamNames(nextShifts);

    return {
      todayCount: todayShifts.length,
      activeNow,
      activeCount: sameWindowActiveShifts.length,
      activeTeams,
      nextShift,
      nextTeams,
    };
  }, [shifts, teamsList, todayStr, yesterdayStr, curTotal]);

  useEffect(() => {
    if (dialog && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [dialog]);

  function preview(title, description = "") {
    if (title === "View Reports") {
      onNavigate?.("reports");
      return;
    }
    setDialog({ title, description });
  }

  function navigate(label) {
    if (label === "Warehouse Layout") {
      onNavigate?.("warehouse-layout");
      return;
    }
    if (label === "Suppliers") {
      onNavigate?.("suppliers");
      return;
    }
    if (label === "Buyers") {
      onNavigate?.("buyers");
      return;
    }
    if (label === "Staff Management" || label === "Settings") {
      onNavigate?.(label === "Settings" ? "settings" : "staff-management");
      return;
    }
    if (label === "Reports" || label === "Audit Trail") onNavigate?.(label === "Reports" ? "reports" : "audit-trail");
    else if (label === "Purchase Orders") onNavigate?.("purchase-orders");
    else if (label === "AI Insight") onNavigate?.("ai-insight");
    else if (label === "Inventory" || label === "Inbound" || label === "Outbound") onNavigate?.(label.toLowerCase());
    else if (label !== "Dashboard") preview(label);
  }

  const date = new Intl.DateTimeFormat(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date());

  return (
    <div className="dashboard-layout">
      <DashboardSidebar warehouseName={warehouseName} onNavigate={navigate} open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="dashboard-main">
        <WarehouseHeader
          onViewProfile={() => onNavigate("settings-profile")}
          manager={manager}
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          onMenu={() => setNavOpen(true)}
          onSignOut={onSignOut}
          onNavigate={onNavigate}
          shipments={shipments}
          regional={regional}
          onAlerts={() => preview("Inventory Alerts", liveStockItems.length ? `${liveStockItems.length} produk memerlukan restock.` : "Semua stok dalam kondisi optimal.")}
        />
        <main className="dashboard-content">
          <div className="dashboard-intro">
            <div>
              <p>{greeting}, {firstName.toUpperCase()}</p>
              <h1>{t("dashboard.headline")}</h1>
            </div>
            <div className="dashboard-date">
              <p>{date}</p>
              <p>{warehouseName}</p>
            </div>
          </div>
          <div className="dashboard-columns">
            <div className="dashboard-left-column">
              <section className="dashboard-metrics" aria-label="Stock summary">
                {liveMetrics.map((metric) => (
                  <div key={metric.label} className={`metric-card metric-${metric.tone}`}>
                    <Icon name={metric.icon} size={38} />
                    <div>
                      <h2>{metric.label}</h2>
                      <strong>{metric.value}</strong>
                      <p>{metric.trend}</p>
                    </div>
                  </div>
                ))}
              </section>
              <section className="dashboard-today-stats" aria-label="Statistik operasional hari ini">
                {todayStats.map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    className={`dashboard-card today-stat-card today-stat-${stat.tone}`}
                    onClick={stat.onClick}
                  >
                    <span className="today-stat-label">{stat.label}</span>
                    <div className="today-stat-value-row">
                      <strong>{stat.value}</strong>
                      <small>{stat.unit}</small>
                    </div>
                  </button>
                ))}
              </section>
              <StockFlow period={period} onPeriodChange={setPeriod} movements={movements} />
              <section className="dashboard-card low-stock-card" aria-labelledby="low-stock-title">
                <div className="card-heading">
                  <h2 id="low-stock-title">{t("dashboard.lowStockItems")}</h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    {t("common.viewAll")} <Icon name="arrow" size={20} />
                  </button>
                </div>
                <div className="stock-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {["SKU", t("inventory.productCol"), t("inventory.rackCol"), t("inventory.stockCol"), t("inventory.reorderCol"), t("ai.daysLeftCol"), t("common.status"), t("common.actions")].map((label) => (
                          <th key={label}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((item) => (
                        <tr key={item.code}>
                          <td>{item.code}</td>
                          <td>
                            {item.name}
                            <small>Type: {typeOf(item)}</small>
                          </td>
                          <td>{item.rack}</td>
                          <td className={item.current < 10 ? "critical-text" : ""}>{item.current}</td>
                          <td>{item.reorder}</td>
                          <td className={item.days < 5 ? "critical-text" : ""}>{item.days}</td>
                          <td>
                            <span className={`stock-status status-${item.status.toLowerCase().replace(/\s+/g, "-")}`}>
                              {item.status}
                            </span>
                          </td>
                          <td>
                            <button
                              className="dashboard-link"
                              onClick={() => onNavigate?.("inventory")}
                            >
                              {t("inbound.viewDetails")}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!filtered.length && (
                        <tr>
                          <td colSpan="8" className="empty-stock">
                            {t("dashboard.noLowStock")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <div className="dashboard-right-column">
              {/* Card Ringkasan Shift Operasional Hari Ini */}
              <section className="dashboard-card shift-summary-card">
                <div className="card-heading">
                  <div>
                    <h2 style={{ fontSize: "15px", margin: 0 }}>{t("dashboard.operationalShift")}</h2>
                    <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--susuno-muted, #596153)" }}>
                      {t("dashboard.operationalShiftSub")}
                    </p>
                  </div>
                  <button
                    className="dashboard-link"
                    onClick={() => {
                      try {
                        sessionStorage.setItem("susuno_staff_initial_tab", "operational");
                      } catch { /* ignore */ }
                      onNavigate?.("staff-management");
                    }}
                  >
                    {t("dashboard.manageShift")} <Icon name="arrow" size={16} />
                  </button>
                </div>
                <div style={{ padding: "12px 14px", background: "#f8f9f5", borderRadius: "10px", marginTop: "10px", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: activeShiftInfo.activeNow ? "#449e8a" : "#94a3b8", display: "inline-block" }} />
                      <strong style={{ fontSize: "13px", color: "#191d17" }}>
                        {activeShiftInfo.activeNow
                          ? `Shift Aktif (${String(activeShiftInfo.activeNow.start_time).slice(0, 5)}–${String(activeShiftInfo.activeNow.end_time).slice(0, 5)})`
                          : "Di Luar Jam Shift"}
                      </strong>
                    </div>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: "#2e5b32" }}>
                      {activeShiftInfo.activeNow
                        ? `${activeShiftInfo.activeCount} Staf Aktif`
                        : `${activeShiftInfo.todayCount} Terjadwal`}
                    </span>
                  </div>
                  {activeShiftInfo.activeTeams.length > 0 && (
                    <div style={{ fontSize: "12px", color: "#475569" }}>
                      Tim Bertugas: <strong>{activeShiftInfo.activeTeams.join(", ")}</strong>
                    </div>
                  )}
                  {activeShiftInfo.nextShift && (
                    <div style={{ fontSize: "11.5px", color: "#64748b", paddingTop: "4px", borderTop: "1px dashed #dfe4d9" }}>
                      Berikutnya: <strong>{String(activeShiftInfo.nextShift.start_time).slice(0, 5)}–{String(activeShiftInfo.nextShift.end_time).slice(0, 5)}</strong>
                      {activeShiftInfo.nextTeams.length > 0 ? ` · ${activeShiftInfo.nextTeams.join(", ")}` : ""}
                    </div>
                  )}
                </div>
              </section>

              <section className="dashboard-card action-card">
                <div className="card-heading">
                  <h2>
                    {t("dashboard.actionRequired")} <span className="action-count">{liveStockItems.length}</span>
                  </h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    {t("common.viewAll")} <Icon name="arrow" size={20} />
                  </button>
                </div>
                {liveStockItems.length > 0 ? (
                  liveStockItems.slice(0, 3).map((item) => (
                    <button
                      key={item.code}
                      className="action-row action-rose"
                      onClick={() => onNavigate?.("inventory")}
                    >
                      <Icon name="warning" size={34} />
                      <span>
                        <strong>{item.name}</strong>
                        <small>{t("inventory.stockCol")}: {item.current} (Min: {item.reorder})</small>
                      </span>
                      <Icon name="chevron" size={18} />
                    </button>
                  ))
                ) : (
                  <p style={{ color: "var(--susuno-muted, #596153)", fontSize: "0.85rem", padding: "1rem" }}>
                    {t("dashboard.allClear")}
                  </p>
                )}
              </section>
              <section className="dashboard-card capacity-card">
                <div className="card-heading">
                  <h2>{t("dashboard.warehouseCapacity")}</h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    {t("inventory.title")} <Icon name="arrow" size={16} />
                  </button>
                </div>
                <div className="capacity-value">
                  <progress value={usedSlots} max={totalSlots || 1} aria-label={t("dashboard.warehouseCapacity")} />
                  <strong>{usedPercent}%</strong>
                </div>
                <div className="capacity-details">
                  <span>
                    <i className="in-dot" />{t("dashboard.used")} <strong>{formatNumber(usedSlots)} slot</strong>
                  </span>
                  <span>
                    <i className="available-dot" />{t("dashboard.available")} <strong>{formatNumber(availableSlots)} slot</strong>
                  </span>
                  <span>{t("dashboard.total")} <strong>{formatNumber(totalSlots)} slot</strong></span>
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
      <dialog ref={dialogRef} className="dashboard-dialog" onCancel={() => setDialog(null)} onClose={() => setDialog(null)} aria-labelledby="dashboard-dialog-title">
        {dialog && (
          <>
            <h2 id="dashboard-dialog-title">{dialog.title}</h2>
            <p>{dialog.description}</p>
            <button
              className="continue-button"
              onClick={() => {
                dialogRef.current?.close();
                setDialog(null);
              }}
            >
              {t("common.close")}
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}

export { Dashboard as default };

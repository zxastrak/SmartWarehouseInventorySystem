import { typeOf } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import React, { useEffect, useRef, useState, useMemo } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import Icon from "../components/DashboardIcon.jsx";
import { stockStatus } from "../data/inventory.js";
import { stockHistory } from "../data/dashboard.js";
import { shiftsApi } from "../utils/api.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";

function StockFlow({ period, onPeriodChange }) {
  const { t } = useI18n();
  const rows = period === "7" ? stockHistory.slice(-7) : stockHistory;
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
          <h2 id="stock-flow-title">Stock Flow</h2>
          <p>Total inventory movement (in units)</p>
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

function Dashboard({ manager, warehouse, onSignOut, onNavigate, inventory = [], shipments = [] }) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("14");
  const [navOpen, setNavOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const searchRef = useRef(null);
  const dialogRef = useRef(null);
  const displayName = manager?.fullName || manager?.name || "Manager";
  const firstName = displayName.trim().split(/\s+/)[0] || "Manager";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "GOOD MORNING" : hour < 18 ? "GOOD AFTERNOON" : "GOOD EVENING";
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
      { label: "Inbound Hari Ini", value: inboundToday, unit: "shipment", tone: "green", onClick: () => onNavigate?.("inbound") },
      { label: "Outbound Hari Ini", value: outboundToday, unit: "shipment", tone: "primary", onClick: () => onNavigate?.("outbound") },
      { label: "Barang Dipindah", value: movedToday, unit: "aktivitas", tone: "neutral", onClick: () => onNavigate?.("inventory") },
    ];
  }, [shipments, onNavigate]);

  // Filter inventaris aktif: produk yang masih dalam proses Inbound (belum di-ACC / belum masuk rak)
  // TIDAK dihitung dalam stok inventaris aktif dashboard
  const activeInventory = useMemo(() => {
    return (inventory || []).filter(
      (item) => item.is_in_inventory !== false && (!item.pending_inbound || (Number(item.current) || 0) > 0)
    );
  }, [inventory]);

  // Dynamic live stock items based on REAL active inventory
  const liveStockItems = useMemo(() => {
    return activeInventory
      .filter((item) => (Number(item.current) || 0) < (Number(item.reorder) || 15))
      .map((item) => ({
        code: item.sku,
        name: item.name,
        category: item.category || "General",
        rack: item.rack || "A-01",
        current: Number(item.current) || 0,
        reorder: Number(item.reorder) || 15,
        days: item.current > 0 ? Math.ceil(item.current / 3) : 0,
        status: stockStatus(item),
      }));
  }, [activeInventory]);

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

  // Capacity calculations based on occupied slots (1 occupied slot = full)
  const { usedSlots, totalSlots, usedPercent, availableSlots } = useMemo(() => {
    const occupied = new Set();
    activeInventory.forEach((item) => {
      if ((Number(item.current) || 0) > 0) {
        occupied.add(item.slot || item.rack || item.id || item.sku);
      }
    });
    const used = occupied.size;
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
  }, [activeInventory, warehouse]);

  // Shift & attendance data sync
  const [shifts, setShifts] = useState([]);
  useEffect(() => {
    shiftsApi.getAll().then((data) => {
      if (Array.isArray(data)) setShifts(data);
    }).catch(() => {});
  }, []);

  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const activeShiftInfo = useMemo(() => {
    const now = new Date();
    const curH = now.getHours();
    const curM = now.getMinutes();
    const curTotal = curH * 60 + curM;

    const todayShifts = shifts.filter((s) => {
      const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
      return sDate === todayStr;
    });

    let activeNow = null;
    for (const sh of todayShifts) {
      const start = String(sh.start_time || "").slice(0, 5);
      const end = String(sh.end_time || "").slice(0, 5);
      if (!start || !end) continue;
      const [shH, shM] = start.split(":").map(Number);
      const [ehH, ehM] = end.split(":").map(Number);
      const startTotal = shH * 60 + shM;
      let endTotal = ehH * 60 + ehM;
      if (endTotal < startTotal) {
        if (curTotal >= startTotal || curTotal < endTotal) {
          activeNow = sh;
          break;
        }
      } else {
        if (curTotal >= startTotal && curTotal < endTotal) {
          activeNow = sh;
          break;
        }
      }
    }

    let teamsList = [];
    try {
      const savedTeams = localStorage.getItem("susuno_staff_teams_v1");
      teamsList = savedTeams ? JSON.parse(savedTeams) : [];
    } catch { /* ignore */ }
    const getTeamNames = (shiftArr) =>
      Array.from(
        new Set(
          shiftArr
            .flatMap((s) =>
              teamsList
                .filter((t) => (t.memberIds || []).some((id) => Number(id) === Number(s.user_id)))
                .map((t) => t.name)
            )
        )
      );

    const activeKey = activeNow
      ? `${String(activeNow.start_time).slice(0, 5)}-${String(activeNow.end_time).slice(0, 5)}`
      : null;
    const activeShiftsNow = activeKey
      ? todayShifts.filter(
          (s) => `${String(s.start_time).slice(0, 5)}-${String(s.end_time).slice(0, 5)}` === activeKey
        )
      : [];
    const activeTeams = getTeamNames(activeShiftsNow);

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
      activeCount: activeShiftsNow.length,
      activeTeams,
      nextShift,
      nextTeams,
    };
  }, [shifts, todayStr]);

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
              <StockFlow period={period} onPeriodChange={setPeriod} />
              <section className="dashboard-card low-stock-card" aria-labelledby="low-stock-title">
                <div className="card-heading">
                  <h2 id="low-stock-title">Low Stock Items</h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    View all <Icon name="arrow" size={20} />
                  </button>
                </div>
                <div className="stock-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {["Code", "Product Name", "Rack", "Current", "Reorder Level", "Days Left", "Status", "Action"].map((label) => (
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
                              Review
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!filtered.length && (
                        <tr>
                          <td colSpan="8" className="empty-stock">
                            {activeInventory.length === 0
                              ? "Belum ada produk yang didaftarkan dalam inventaris."
                              : "Tidak ada produk dengan stok menipis."}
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
                    <h2 style={{ fontSize: "15px", margin: 0 }}>Shift Operasional</h2>
                    <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#737b6c" }}>
                      Status jadwal & staf bertugas hari ini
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
                    Detail <Icon name="arrow" size={16} />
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
                    Action Required <span className="action-count">{liveStockItems.length}</span>
                  </h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    View all <Icon name="arrow" size={20} />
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
                        <small>Stok: {item.current} (Batas: {item.reorder})</small>
                      </span>
                      <Icon name="chevron" size={18} />
                    </button>
                  ))
                ) : (
                  <p style={{ color: "#737b6c", fontSize: "0.85rem", padding: "1rem" }}>
                    Semua operasional gudang berjalan lancar. Tidak ada tindakan mendesak.
                  </p>
                )}
              </section>
              <section className="dashboard-card capacity-card">
                <div className="card-heading">
                  <h2>Warehouse Capacity</h2>
                  <button className="dashboard-link" onClick={() => onNavigate?.("inventory")}>
                    Inventory <Icon name="arrow" size={16} />
                  </button>
                </div>
                <div className="capacity-value">
                  <progress value={usedSlots} max={totalSlots || 1} aria-label="Warehouse slot capacity used" />
                  <strong>{usedPercent}%</strong>
                </div>
                <div className="capacity-details">
                  <span>
                    <i className="in-dot" />Used <strong>{formatNumber(usedSlots)} slot</strong>
                  </span>
                  <span>
                    <i className="available-dot" />Available <strong>{formatNumber(availableSlots)} slot</strong>
                  </span>
                  <span>Total <strong>{formatNumber(totalSlots)} slot</strong></span>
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
              Close
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}

export { Dashboard as default };

import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import React, { useMemo, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import MetricCard from "../components/MetricCard.jsx";
import ReportExport from "../components/ReportExport.jsx";
import { inventoryReport, inventorySummary, movementSummary, movementChart, supplierReport, periodBounds, todayKey, dateKey } from "../utils/reportData.js";
import { isActiveInventoryItem } from "../data/inventory.js";
import { poMoney, poTotal } from "../utils/purchaseOrders.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
import "../styles/reportsAudit.css";
function Reports({ manager, warehouse, items, movements, orders, onNavigate, onSignOut, onMovements, onAudit }) {
  const { t, locale } = useI18n();
  const names = { overview: t("reports.title"), inventory: t("reports.inventoryValuation"), orders: t("po.title"), suppliers: t("suppliers.title") };
  const [view, setView] = useState("overview"), [query, setQuery] = useState(""), [category, setCategory] = useState("All Categories"), [status, setStatus] = useState("All Status"), [period, setPeriod] = useState("all"), [custom, setCustom] = useState({ start: todayKey(), end: todayKey() }), [location, setLocation] = useState("all"), [page, setPage] = useState(1), [navOpen, setNavOpen] = useState(false), [exporting, setExporting] = useState(null), [notice, setNotice] = useState("");
  const { start, end } = useMemo(() => periodBounds(period, movements, custom), [period, movements, custom]);
  const invalid = !start || !end || start > end, warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const inventory = useMemo(
    () => inventoryReport(items.filter((item) => isActiveInventoryItem(item) && matchesText(location, item.warehouse, "all"))),
    [items, location]
  );
  const inv = useMemo(() => inventorySummary(inventory), [inventory]);
  const filtered = useMemo(
    () =>
      inventory.filter(
        (item) =>
          `${item.name} ${item.sku} ${item.category} ${item.rack}`.toLowerCase().includes(query.toLowerCase()) &&
          matchesText(category, item.category, "All Categories") &&
          (status === "All Status" || item.status === status)
      ),
    [inventory, query, category, status]
  );
  const recorded = useMemo(
    () => (invalid ? [] : movements.filter((row) => dateKey(row.date) >= start && dateKey(row.date) <= end && matchesText(location, row.warehouse, "all"))),
    [invalid, movements, start, end, location]
  );
  const operational = useMemo(() => recorded.filter((row) => !row.reference?.startsWith("OPEN-")), [recorded]);
  const totals = useMemo(() => movementSummary(operational), [operational]);
  const chart = useMemo(() => movementChart(operational), [operational]);
  const max = useMemo(() => Math.max(1, ...chart.flatMap((row) => [row.inbound, row.outbound])), [chart]);
  const matchingOrders = useMemo(
    () =>
      orders.filter(
        (row) =>
          row.created >= start &&
          row.created <= end &&
          `${row.id} ${row.supplier}`.toLowerCase().includes(query.toLowerCase()) &&
          matchesText(location, row.deliverTo?.split(" \xB7 ")[0], "all")
      ),
    [orders, start, end, query, location]
  );
  const suppliers = useMemo(() => supplierReport(matchingOrders), [matchingOrders]);
  const overviewScope = `${start} to ${end} \xB7 ${location === "all" ? "All warehouses" : location}`, snapshotScope = `Current snapshot ${todayKey()} \xB7 ${location === "all" ? "All warehouses" : location}`;
  const inventoryCols = [["name", "Product"], ["sku", "SKU"], ["category", "Product Type"], ["current", "Current"], ["reorder", "Reorder"], ["value", "Value IDR"], ["status", "Status"], ["rack", "Rack"]], orderCols = [["id", "PO"], ["supplier", "Supplier"], ["status", "Status"], ["expected", "Expected"], ["currency", "Currency"], ["total", "Total"]], supplierCols = [["supplier", "Supplier"], ["orders", "Orders"], ["received", "Known accepted units"], ["ordered", "Known ordered units"], ["fulfilment", "Known fulfilment %"], ["completed", "Completed orders"], ["unknown", "Orders with unknown quantities"]];
  const invRows = filtered.map((row) => ({ ...row, value: row.value === null ? "Not provided" : row.value })), orderRows = matchingOrders.map((row) => ({ ...row, total: poTotal(row) }));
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
    const routes = { Dashboard: "dashboard", Inventory: "inventory", Inbound: "inbound", Outbound: "outbound", "AI Insight": "ai-insight", "Purchase Orders": "purchase-orders", Suppliers: "suppliers", Buyers: "buyers", Reports: "reports", "Audit Trail": "audit-trail" };
    if (label === "Reports") changeView("overview");
    else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label} will be connected after its design is implemented.`);
  }
  function changeView(next) {
    setView(next);
    setQuery("");
    setPage(1);
    setNotice("");
  }
  function exportReport(kind = view) {
    if (kind === "inventory") setExporting({ title: "Inventory Report", filename: "susuno-inventory-report", scope: snapshotScope, rows: invRows, groups: [{ id: "identity", label: "Product and SKU details", columns: inventoryCols.slice(0, 3).concat([inventoryCols[7]]) }, { id: "stock", label: "Current stock and reorder levels", columns: inventoryCols.slice(3, 5) }, { id: "value", label: "Inventory value and status", columns: inventoryCols.slice(5, 7) }], summary: [["Filtered products", filtered.length], ["Current units", filtered.reduce((sum, row) => sum + row.current, 0)], ["Valuation", "Not complete: unit costs not recorded for every SKU"]] });
    else if (kind === "orders") setExporting({ title: names.orders, filename: "susuno-purchase-orders-report", scope: overviewScope, rows: orderRows, columns: orderCols });
    else if (kind === "suppliers") setExporting({ title: names.suppliers, filename: "susuno-supplier-performance", scope: overviewScope, rows: suppliers, columns: supplierCols });
    else {
      const rows = [...inventory.map((row) => ({ section: "Inventory snapshot", record: row.sku, description: row.name, metric: "Current units", value: row.current, currency: "Units" })), ...recorded.map((row) => ({ section: "Stock movement", record: row.reference, description: `${row.sku} \xB7 ${row.type}`, metric: "Change", value: row.change, currency: "Units" })), ...matchingOrders.map((row) => ({ section: "Purchase order", record: row.id, description: row.supplier, metric: "Order value", value: poTotal(row), currency: row.currency })), ...suppliers.map((row) => ({ section: "Supplier", record: row.supplier, description: `${row.unknown} orders with unknown receipt quantities`, metric: "Known fulfilment", value: row.fulfilment ?? "Not provided", currency: "Percent" }))];
      setExporting({ title: "Reports Overview", filename: "susuno-reports-overview", scope: `${overviewScope}; inventory is current snapshot`, rows, columns: [["section", "Section"], ["record", "Reference"], ["description", "Description"], ["metric", "Metric"], ["value", "Value"], ["currency", "Unit / Currency"]] });
    }
  }
  const data = view === "inventory" ? invRows : view === "orders" ? orderRows : suppliers, columns = view === "inventory" ? inventoryCols : view === "orders" ? orderCols : supplierCols, pages = Math.max(1, Math.ceil(data.length / 6)), activePage = Math.min(page, pages), visible = data.slice((activePage - 1) * 6, activePage * 6);
  const table = (rows) => <table><thead><tr>{columns.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={row.sku || row.id || row.supplier || index}>{columns.map(([key]) => <td key={key}>{key === "name" ? <strong>{row[key]}</strong> : key === "status" ? <span className={"inventory-status status-" + String(row[key]).toLowerCase().replaceAll(" ", "-")}>{row[key]}</span> : row[key] ?? "Not provided"}</td>)}</tr>)}{!rows.length && <tr><td colSpan={columns.length}>No records match these filters.</td></tr>}</tbody></table>;
  const metricCards = view === "overview" ? [[t("reports.inventoryValuation"), inv.value === null ? "-" : poMoney(inv.value), t("common.units"), "green", "chart"], [t("reports.inboundOnly"), totals.inbound, t("common.units"), "green", "inbound"], [t("reports.outboundOnly"), totals.outbound, t("common.units"), "rose", "outbound"], [t("inventory.adjustStock"), totals.adjustment, `${totals.adjustmentRecords}`, "rose", "transfer"]] : [[t("dashboard.totalProducts"), inv.count, `${inv.categories}`, "green", "box"], [t("reports.inventoryValuation"), inv.value === null ? "-" : poMoney(inv.value), t("common.units"), "green", "chart"], [t("dashboard.lowStock"), inv.low, t("dashboard.reorderLabel"), "rose", "warning"], [t("dashboard.outOfStock"), inv.zero, t("dashboard.emptyLabel"), "rose", "close"]];
  const line = (kind) => chart.map((row, i) => `${45 + (chart.length < 2 ? 0 : i / (chart.length - 1) * 710)},${205 - row[kind] / max * 150}`).join(" ");
  return <div className="dashboard-layout"><DashboardSidebar activePage="Reports" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={(value) => {
    setQuery(value);
    setPage(1);
    if (view === "overview" && value) setView("inventory");
  }} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} /><main className="dashboard-content ra-content"><div className="dashboard-intro"><div><p>{view === "overview" ? "WAREHOUSE ANALYTICS" : "REPORTS / " + view.toUpperCase()}</p><h1>{names[view]}</h1><p className="ra-description">{t("reports.subtitle")}</p></div><div className="dashboard-date"><p>{new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date())}</p><p>{warehouseName}</p></div></div>{view !== "overview" && <button className="dashboard-link ra-back ra-screen-only" onClick={() => changeView("overview")}>‹ {t("common.back")}</button>}<section className="dashboard-card ra-toolbar ra-screen-only"><div><small>{view === "inventory" ? t("reports.inventoryValuation") : t("reports.stockMovement")}</small><strong>{view === "inventory" ? todayKey() : `${start} - ${end}`}</strong></div><select aria-label="Report type" value={view} onChange={(e) => changeView(e.target.value)}>{Object.entries(names).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>{view !== "inventory" && <select aria-label="Report period" value={period} onChange={(e) => {
    setPeriod(e.target.value);
    setPage(1);
  }}><option value="all">{t("common.all")}</option><option value="month">30d</option><option value="today">{t("common.today")}</option><option value="custom">Custom</option></select>}<input type="text" autoComplete="off" placeholder={t("common.search")} aria-label="Report warehouse" value={location === "All Warehouses" ? "" : location} onChange={(e) => {
    setLocation(e.target.value);
    setPage(1);
  }} />{view !== "overview" && <button className="inbound-secondary" onClick={() => {
    window.print();
    onAudit?.({ action: "Print requested", reference: names[view], status: "Requested", details: "Browser print dialog requested for filtered report" });
  }}>{t("common.print")}</button>}<button className="inbound-primary" onClick={() => exportReport()}>{t("reports.exportCsv")}</button></section>{period === "custom" && view !== "inventory" && <div className="ra-date-fields ra-screen-only"><label>From<input aria-label="Report from" type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></label><label>To<input aria-label="Report to" type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></label></div>}{invalid && view !== "inventory" && <p role="alert" className="field-error">Select both dates, with the start date on or before the end date.</p>}{["overview", "inventory"].includes(view) && <section className="susuno-metrics">{metricCards.map(([label, value, caption, tone, icon]) => <MetricCard key={label} label={label} value={typeof value === "number" ? value.toLocaleString("id-ID") : value} icon={icon} tone={tone} caption={caption} />)}</section>}
 {view === "overview" ? <><div className="ra-overview-grid"><section className="dashboard-card ra-chart-card"><div className="ra-card-heading"><div><h2>Stock Movement Summary</h2><p>Recorded inbound and outbound units during the selected period</p></div><div className="ra-legend"><span>● Inbound</span><span>● Outbound</span></div></div><svg viewBox="0 0 790 245" role="img" aria-label={`Stock movements: ${totals.inbound} inbound and ${totals.outbound} outbound units`}><line x1="45" x2="755" y1="205" y2="205" stroke="#dfe4d9" /><text x="18" y="209">0</text><text x="10" y="60">{max}</text>{chart.length > 0 && <><polyline points={line("inbound")} fill="none" stroke="#449e8a" strokeWidth="3" /><polyline points={line("outbound")} fill="none" stroke="#dc2626" strokeWidth="3" />{[.../* @__PURE__ */ new Set([0, Math.floor((chart.length - 1) / 2), chart.length - 1])].map((i) => <text key={i} x={45 + (chart.length < 2 ? 0 : i / (chart.length - 1) * 710)} y="232" textAnchor={i === 0 ? "start" : "end"}>{chart[i].date.slice(5)}</text>)}</>}{!chart.length && <text x="395" y="135" textAnchor="middle">No recorded operational movements in this period</text>}</svg></section><section className="dashboard-card ra-health"><h2>Stock Health</h2><p>Current condition of {inv.count} products</p><div className="ra-health-layout"><div className="ra-donut" style={{ background: `conic-gradient(#449e8a 0 ${inv.count ? inv.healthy / inv.count * 100 : 0}%,#dc2626 ${inv.count ? inv.healthy / inv.count * 100 : 0}% ${inv.count ? (inv.healthy + inv.low) / inv.count * 100 : 0}%,#d9dfd4 0)` }}><div><strong>{inv.count ? Math.round(inv.healthy / inv.count * 100) : 0}%</strong><small>healthy stock</small></div></div><dl>{[["In Stock", inv.healthy], ["Low / Critical", inv.low], ["Out of Stock", inv.zero]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div></section></div><section className="dashboard-card ra-library"><h2>Report Library</h2><div>{[["inventory", "Inventory Report", "Current quantities, reorder levels, and status"], ["movements", "Stock Movements", "Inbound, outbound, and adjustments"], ["orders", "Purchase Orders", "Order values separated by currency"], ["suppliers", "Supplier Performance", "Known accepted versus ordered quantities"]].map(([key, label, caption]) => <article key={key}><h3>{label}</h3><p>{caption}</p><button className="dashboard-link" aria-label={`View ${label} Report`} onClick={() => key === "movements" ? onMovements() : changeView(key)}>View Report ›</button></article>)}</div></section></> : <section className="dashboard-card ra-report-table"><h2>{view === "inventory" ? "Inventory Details" : names[view]}</h2><p className="ra-muted">{view === "inventory" ? snapshotScope : view === "suppliers" ? "Fulfilment uses only orders with known receipt quantities. Lead time and on-time rate are not inferred." : overviewScope}</p>{view === "inventory" && <div className="ra-table-filters ra-screen-only"><input aria-label="Search inventory report" placeholder="Search product, SKU, category, or rack..." value={query} onChange={(e) => {
    setQuery(e.target.value);
    setPage(1);
  }} /><input type="text" autoComplete="off" placeholder="Search product type..." aria-label="Inventory report category" value={category === "All Categories" ? "" : category} onChange={(e) => {
    setCategory(e.target.value);
    setPage(1);
  }} /><select aria-label="Inventory report status" value={status} onChange={(e) => {
    setStatus(e.target.value);
    setPage(1);
  }}>{["All Status", "Critical", "Low", "In Stock", "Out of Stock"].map((value) => <option key={value}>{value}</option>)}</select></div>}<div className="inventory-table-wrap ra-screen-only">{table(visible)}</div><div className="ra-print-table">{table(data)}</div><div className="inventory-pagination ra-screen-only"><span>Showing {data.length ? (activePage - 1) * 6 + 1 : 0}–{Math.min(activePage * 6, data.length)} of {data.length} filtered records</span><div>{Array.from({ length: pages }, (_, i) => <button key={i} className={activePage === i + 1 ? "active-page" : ""} aria-label={`Report page ${i + 1}`} onClick={() => setPage(i + 1)}>{i + 1}</button>)}</div></div></section>}{notice && <p role="status" className="form-notice">{notice}</p>}</main></div>{exporting && <ReportExport config={exporting} onClose={() => setExporting(null)} onAudit={onAudit} />}</div>;
}
export {
  Reports as default
};

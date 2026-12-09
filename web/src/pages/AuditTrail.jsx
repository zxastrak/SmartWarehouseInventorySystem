import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import React, { useEffect, useRef, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import ReportExport from "../components/ReportExport.jsx";
import { parseDate, dateKey, readableDate, periodBounds, todayKey } from "../utils/reportData.js";
import { auditSummary, auditExportRows } from "../utils/auditTrail.js";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
import "../styles/reportsAudit.css";
function AuditTrail({ manager, warehouse, events, onNavigate, onSignOut, onAudit, onOpenReference }) {
  const [query, setQuery] = useState(""), [module, setModule] = useState("All Modules"), [user, setUser] = useState("All Users"), [period, setPeriod] = useState("all"), [custom, setCustom] = useState({ start: todayKey(), end: todayKey() }), [page, setPage] = useState(1), [navOpen, setNavOpen] = useState(false), [event, setEvent] = useState(null), [exporting, setExporting] = useState(null), [notice, setNotice] = useState("");
  const warehouseName = warehouse?.warehouseName || "Main Warehouse", bounds = periodBounds(period, events, custom), invalid = !bounds.start || !bounds.end || bounds.start > bounds.end;
  const filtered = events.filter((row) => !invalid && dateKey(row.date) >= bounds.start && dateKey(row.date) <= bounds.end && `${row.user} ${row.action} ${row.reference} ${row.details}`.toLowerCase().includes(query.toLowerCase()) && (matchesText(module,row.module,"All Modules")) && matchesText(user, row.user, "All Users")).sort((a, b) => parseDate(b.date) - parseDate(a.date));
  const summary = auditSummary(filtered), pages = Math.max(1, Math.ceil(filtered.length / 6)), active = Math.min(page, pages), visible = filtered.slice((active - 1) * 6, active * 6);
  useEffect(() => setPage(1), [query, module, user, period, custom.start, custom.end]);
  useEffect(() => {
    if (!event) return undefined;
    setNavOpen(false);
    window.dispatchEvent(new CustomEvent("susuno:collapse-sidebar"));
    const onKeyDown = (e) => {
      if (e.key === "Escape") setEvent(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [event]);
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
    if (label === "Audit Trail") {
      setQuery("");
      setModule("All Modules");
      setUser("All Users");
      setPeriod("all");
    } else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label} will be connected after its design is implemented.`);
  }
  function exportLog() {
    setExporting({ title: "Audit Log", audit: true, filename: "susuno-audit-log", scope: `${bounds.start} to ${bounds.end} \xB7 ${module} \xB7 ${user}`, rows: auditExportRows(filtered), columns: [["id", "Audit ID"], ["date", "Date UTC/source"], ["user", "User"], ["action", "Action"], ["module", "Module"], ["reference", "Reference"], ["details", "Details"], ["status", "Status"], ["severity", "Severity"], ["source", "Source"], ["changes", "Change Summary"]] });
  }
  return <div className={`dashboard-layout${event ? " ra-sidebar-open" : ""}`}><DashboardSidebar activePage="Audit Trail" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} /><main className="dashboard-content ra-content"><div className="dashboard-intro"><div><p>SYSTEM GOVERNANCE</p><h1>Audit Trail</h1><p className="ra-description">Track user activity and important changes across the warehouse system.</p></div><div className="dashboard-date"><p>{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date())}</p><p>{warehouseName}</p></div></div><section className="ra-metrics">{[["Total Events", summary.total, "Filtered records", "green"], ["Active Users", summary.users, "Known actors in these records", "green"], ["Warnings", summary.warnings, "Requires monitoring", "rose"], ["Critical Events", summary.critical, "Repeated failed sign-ins", "rose"]].map(([label, value, caption, tone]) => <div className={"ra-metric metric-" + tone} key={label}><h2>{label}</h2><strong>{value}</strong><small>{caption}</small></div>)}</section><section className="dashboard-card ra-audit-table"><h2>Activity Log</h2><p className="ra-muted">Riwayat audit kepatuhan dan pencatatan aktivitas sistem gudang yang tersimpan di MySQL database.</p><div className="ra-audit-filters"><input aria-label="Search audit activity" placeholder="Search activity, user, module, or reference..." value={query} onChange={(e) => setQuery(e.target.value)} /><input type="text" autoComplete="off" placeholder="Search user..." aria-label="Audit user" value={user === "All users" ? "" : user} onChange={(e) => setUser(e.target.value)} /><select aria-label="Audit period" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">All recorded dates</option><option value="today">Today</option><option value="month">This Month</option><option value="custom">Custom dates</option></select><button className="inbound-primary" onClick={exportLog}>Export Audit Log</button></div>{period === "custom" && <div className="ra-date-fields"><label>From<input aria-label="Audit from" type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></label><label>To<input aria-label="Audit to" type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></label></div>}{invalid && <p role="alert" className="field-error">Select both dates, with the start date on or before the end date.</p>}<div className="inventory-table-wrap"><table><thead><tr>{["Date & Time", "User", "Action", "Module", "Details", "Status", "Action"].map((label, i) => <th key={i}>{label}</th>)}</tr></thead><tbody>{visible.map((row) => <tr key={row.id} className={event?.id === row.id ? "ra-row-active" : undefined}><td>{readableDate(row.date)}</td><td><strong>{row.user}</strong></td><td><strong>{row.action}</strong></td><td>{row.module}</td><td><div className="ra-audit-detail-preview">{row.details}</div></td><td><span className={"ra-audit-status tone-" + row.severity.toLowerCase()}>{row.status}</span></td><td><button className="dashboard-link" aria-label={`View event ${row.id}`} onClick={() => {
    setEvent(structuredClone(row));
    setNotice("");
  }}>View ›</button></td></tr>)}{!visible.length && <tr><td colSpan="7">No audit records match these filters.</td></tr>}</tbody></table></div><div className="inventory-pagination"><span>Showing {filtered.length ? (active - 1) * 6 + 1 : 0}–{Math.min(active * 6, filtered.length)} of {filtered.length} events</span><div>{(() => {
    const maxButtons = 5;
    const startPage = Math.max(1, Math.min(active - Math.floor(maxButtons / 2), pages - maxButtons + 1));
    const endPage = Math.min(pages, startPage + maxButtons - 1);
    const pageNumbers = Array.from({ length: Math.max(0, endPage - startPage + 1) }, (_, i) => startPage + i);
    return <>
      <button type="button" disabled={active <= 1} aria-label="Previous page" onClick={() => setPage(Math.max(1, active - 1))}>&lt;&lt;</button>
      {pageNumbers.map((p) => <button key={p} type="button" className={active === p ? "active-page" : ""} aria-label={`Audit page ${p}`} onClick={() => setPage(p)}>{p}</button>)}
      <button type="button" disabled={active >= pages} aria-label="Next page" onClick={() => setPage(Math.min(pages, active + 1))}>&gt;&gt;</button>
    </>;
  })()}</div></div></section>{notice && <p role="status" className="form-notice">{notice}</p>}</main></div>{event && <aside className="ra-event-sidebar" aria-labelledby="ra-event-title"><button className="inventory-close" aria-label="Close event details" onClick={() => setEvent(null)}>×</button><h2 id="ra-event-title">Event Details</h2><p className="ra-muted">Audit ID · {event.id}</p><section className={"ra-event-banner tone-" + event.severity.toLowerCase()}><span>{event.status === "Failure" ? "!" : "\u2713"}</span><div><h3>{event.action}</h3><p>{event.status} · {event.severity}</p></div></section><dl className="ra-event-info">{[["Date & time", readableDate(event.date)], ["Performed by", event.user], ["Module", event.module], ["Reference", event.reference || "Not recorded"], ["Warehouse", event.warehouse || warehouseName], ["Source", event.source]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="ra-muted">{event.details}</p>{event.barcodes && event.barcodes.length > 0 && <div style={{ margin: "14px 0" }}><strong style={{ fontSize: 12, display: "block", marginBottom: 6, color: "#191d17" }}>Barcode Fisik Unit Discan Staf ({event.barcodes.length} unit):</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{event.barcodes.map((bc, bIdx) => <span key={bIdx} style={{ fontFamily: "monospace", fontSize: 11, fontWeight: 700, background: "#f1f5f9", border: "1px solid #dfe4d9", borderRadius: 6, padding: "3px 8px", color: "#191d17" }}>║▌║ {bc}</span>)}</div></div>}<h3>Change Summary</h3><section className="ra-event-changes">{event.changes.length ? event.changes.map((change, i) => <div key={i}><span>{change.field}</span><strong>{String(change.before ?? "\u2014")} → {String(change.after ?? "\u2014")}</strong></div>) : <p>{event.details}</p>}</section><section className="ra-integrity"><strong>INTEGRITY</strong><p>This event is read-only in the application UI. Frontend state is not a tamper-proof audit store.</p></section>{event.reference && <button className="inbound-secondary" onClick={() => {
    if (onOpenReference(event)) setEvent(null);
    else setNotice("A matching current record is not available for this historical reference.");
  }}>Open Related Record</button>}{notice && <p role="status" className="form-notice">{notice}</p>}<button className="inbound-secondary" onClick={() => setEvent(null)}>Close Details</button></aside>}{exporting && <ReportExport config={exporting} onClose={() => setExporting(null)} onAudit={onAudit} />}</div>;
}
export {
  AuditTrail as default
};

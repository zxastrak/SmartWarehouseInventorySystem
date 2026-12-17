import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import MetricCard from "../components/MetricCard.jsx";
import ReportExport from "../components/ReportExport.jsx";
import { parseDate, dateKey, readableDate, periodBounds, todayKey } from "../utils/reportData.js";
import { auditSummary, auditExportRows } from "../utils/auditTrail.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
import "../styles/reportsAudit.css";
function AuditTrail({ manager, warehouse, events, loading = false, error = "", onReload, onNavigate, onSignOut, onAudit, onOpenReference }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState(""), [module, setModule] = useState("All Modules"), [user, setUser] = useState("All Users"), [period, setPeriod] = useState("all"), [custom, setCustom] = useState({ start: todayKey(), end: todayKey() }), [page, setPage] = useState(1), [navOpen, setNavOpen] = useState(false), [event, setEvent] = useState(null), [exporting, setExporting] = useState(null), [notice, setNotice] = useState("");
  const moduleOptions = useMemo(
    () => ["All Modules", ...Array.from(new Set((events || []).map((row) => row.module).filter(Boolean))).sort()],
    [events]
  );
  const warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const bounds = useMemo(() => periodBounds(period, events, custom), [period, events, custom]);
  const invalid = !bounds.start || !bounds.end || bounds.start > bounds.end;
  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return (events || [])
      .filter(
        (row) =>
          !invalid &&
          dateKey(row.date) >= bounds.start &&
          dateKey(row.date) <= bounds.end &&
          `${row.user} ${row.action} ${row.reference} ${row.details}`.toLowerCase().includes(q) &&
          matchesText(module, row.module, "All Modules") &&
          matchesText(user, row.user, "All Users")
      )
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [events, invalid, bounds.start, bounds.end, query, module, user]);
  const summary = useMemo(() => auditSummary(filtered), [filtered]);
  const pages = Math.max(1, Math.ceil(filtered.length / 6)), active = Math.min(page, pages), visible = filtered.slice((active - 1) * 6, active * 6);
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
  return <div className={`dashboard-layout${event ? " ra-sidebar-open" : ""}`}><DashboardSidebar activePage="Audit Trail" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} /><main className="dashboard-content ra-content"><div className="dashboard-intro"><div><p>SYSTEM GOVERNANCE</p><h1>{t("audit.title")}</h1><p className="ra-description">{t("audit.subtitle")}</p></div><div className="dashboard-date"><p>{new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date())}</p><p>{warehouseName}</p></div></div><section className="susuno-metrics">{[[t("audit.actionCol"), summary.total, t("audit.allModules"), "green", "history"], [t("audit.actorCol"), summary.users, t("audit.allUsers"), "green", "users"], [t("status.issue"), summary.warnings, t("audit.detailsCol"), "rose", "warning"], ["Critical", summary.critical, t("audit.referenceCol"), "rose", "close"]].map(([label, value, caption, tone, icon]) => <MetricCard key={label} label={label} value={value} icon={icon} tone={tone} caption={caption} />)}</section><section className="dashboard-card ra-audit-table"><h2>{t("audit.title")}</h2><p className="ra-muted">{t("audit.subtitle")}</p><div className="ra-audit-filters"><input aria-label={t("audit.searchPlaceholder")} placeholder={t("audit.searchPlaceholder")} value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label={t("audit.moduleCol")} value={module} onChange={(e) => setModule(e.target.value)}>{moduleOptions.map((opt) => <option key={opt} value={opt}>{opt === "All Modules" ? t("audit.allModules") : opt}</option>)}</select><input type="text" autoComplete="off" placeholder={t("audit.allUsers")} aria-label={t("audit.actorCol")} value={user === "All Users" ? "" : user} onChange={(e) => setUser(e.target.value || "All Users")} /><select aria-label="Audit period" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">{t("common.all")}</option><option value="today">{t("common.today")}</option><option value="month">30d</option><option value="custom">Custom</option></select><button className="inbound-primary" onClick={exportLog}>{t("reports.exportCsv")}</button></div>{period === "custom" && <div className="ra-date-fields"><label>From<input aria-label="Audit from" type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></label><label>To<input aria-label="Audit to" type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></label></div>}{loading && !events.length && <p role="status" className="ra-muted">{t("common.loading")}</p>}{error && <div role="alert" className="field-error" style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}><span>{error}</span>{onReload && <button type="button" className="inbound-secondary" onClick={onReload}>{t("common.reset")}</button>}</div>}{invalid && <p role="alert" className="field-error">{t("errors.UNKNOWN")}</p>}<div className="inventory-table-wrap"><table><thead><tr>{[t("audit.timestampCol"), t("audit.actorCol"), t("audit.actionCol"), t("audit.moduleCol"), t("audit.detailsCol"), t("common.status"), t("common.actions")].map((label, i) => <th key={i}>{label}</th>)}</tr></thead><tbody>{visible.map((row) => <tr key={row.id} className={event?.id === row.id ? "ra-row-active" : undefined}><td>{readableDate(row.date)}</td><td><strong>{row.user}</strong></td><td><strong>{row.action}</strong></td><td>{row.module}</td><td><div className="ra-audit-detail-preview">{row.details}</div></td><td><span className={"ra-audit-status tone-" + row.severity.toLowerCase()}>{row.status}</span></td><td><button className="dashboard-link" aria-label={`View event ${row.id}`} onClick={() => {
    setEvent(structuredClone(row));
    setNotice("");
  }}>{t("inbound.viewDetails")} ›</button></td></tr>)}{!visible.length && <tr><td colSpan="7">{t("audit.emptyMessage")}</td></tr>}</tbody></table></div><div className="inventory-pagination"><span>{filtered.length ? (active - 1) * 6 + 1 : 0}-{Math.min(active * 6, filtered.length)} / {filtered.length}</span><div>{(() => {
    const maxButtons = 5;
    const startPage = Math.max(1, Math.min(active - Math.floor(maxButtons / 2), pages - maxButtons + 1));
    const endPage = Math.min(pages, startPage + maxButtons - 1);
    const pageNumbers = Array.from({ length: Math.max(0, endPage - startPage + 1) }, (_, i) => startPage + i);
    return <>
      <button type="button" disabled={active <= 1} aria-label="Previous page" onClick={() => setPage(Math.max(1, active - 1))}>&lt;&lt;</button>
      {pageNumbers.map((p) => <button key={p} type="button" className={active === p ? "active-page" : ""} aria-label={`Audit page ${p}`} onClick={() => setPage(p)}>{p}</button>)}
      <button type="button" disabled={active >= pages} aria-label="Next page" onClick={() => setPage(Math.min(pages, active + 1))}>&gt;&gt;</button>
    </>;
  })()}</div></div></section>{notice && <p role="status" className="form-notice">{notice}</p>}</main></div>{event && <aside className="ra-event-sidebar" aria-labelledby="ra-event-title"><button className="inventory-close" aria-label={t("common.close")} onClick={() => setEvent(null)}>×</button><h2 id="ra-event-title">{t("inbound.viewDetails")}</h2><p className="ra-muted">ID · {event.id}</p><section className={"ra-event-banner tone-" + event.severity.toLowerCase()}><span>{event.status === "Failure" ? "!" : "\u2713"}</span><div><h3>{event.action}</h3><p>{event.status} · {event.severity}</p></div></section><dl className="ra-event-info">{[[t("audit.timestampCol"), readableDate(event.date)], [t("audit.actorCol"), event.user], [t("audit.moduleCol"), event.module], [t("audit.referenceCol"), event.reference || "-"], ["Warehouse", event.warehouse || warehouseName], ["Source", event.source]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="ra-muted">{event.details}</p>{event.barcodes && event.barcodes.length > 0 && <div style={{ margin: "14px 0" }}><strong style={{ fontSize: 12, display: "block", marginBottom: 6, color: "var(--susuno-ink, #191d17)" }}>Barcode ({event.barcodes.length} {t("common.units")}):</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{event.barcodes.map((bc, bIdx) => <span key={bIdx} className="barcode-badge-item">║▌║ {bc}</span>)}</div></div>}<h3>{t("audit.detailsCol")}</h3><section className="ra-event-changes">{event.changes.length ? event.changes.map((change, i) => <div key={i}><span>{change.field}</span><strong>{String(change.before ?? "-")} → {String(change.after ?? "-")}</strong></div>) : <p>{event.details}</p>}</section>{event.reference && <button className="inbound-secondary" onClick={() => {
    if (onOpenReference(event)) setEvent(null);
    else setNotice(t("audit.emptyMessage"));
  }}>{t("inbound.viewDetails")}</button>}{notice && <p role="status" className="form-notice">{notice}</p>}<button className="inbound-secondary" onClick={() => setEvent(null)}>{t("common.close")}</button></aside>}{exporting && <ReportExport config={exporting} onClose={() => setExporting(null)} onAudit={onAudit} />}</div>;
}
export {
  AuditTrail as default
};

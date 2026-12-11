import { typeOf } from "../utils/productTypes.js";
import React, { useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import { buildInventoryInsights } from "../utils/aiInsights.js";
import { isActiveInventoryItem } from "../data/inventory.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/aiInsight.css";
function AIInsight({ manager, warehouse, items, movements = [], onReview, onNavigate, onSignOut }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState(""), [all, setAll] = useState(false), [navOpen, setNavOpen] = useState(false), [notice, setNotice] = useState("");
  const activeItems = (items || []).filter(isActiveInventoryItem);
  const data = buildInventoryInsights(activeItems, movements), warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const matching = data.atRisk.filter((item) => `${item.name} ${item.sku} ${item.rack}`.toLowerCase().includes(query.trim().toLowerCase())), visible = all ? matching : matching.slice(0, 3), priorities = matching.slice(0, 3);
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date());
  const today = /* @__PURE__ */ new Date(new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date()) + "T00:00:00+07:00");
  const points = data.forecast.map((row) => [46 + row.day / 14 * 720, 230 - row.percent / 100 * 165]);
  const line = points.map(([x, y]) => `${x},${y}`).join(" "), area = `M ${points[0][0]} 230 L ${points.map(([x, y]) => `${x} ${y}`).join(" L ")} L 766 230 Z`, estimated = data.forecast.at(-1).stockouts;
  const actionLabelFor = (kind) => kind === "restock" ? t("ai.restockNow") : kind === "location" ? t("ai.reviewLocation") : t("ai.reviewReorder");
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
    if (label === "AI Insight") {
      setQuery("");
      setAll(false);
      setNotice("");
    } else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label}`);
  }
  function review(item) {
    onReview({ sku: item.sku, kind: item.kind });
  }
  function recommendation(item) {
    return item.kind === "location" ? `${item.rack} · ${item.current} ${t("common.units")}` : item.kind === "reorder" ? `${item.current} · Min ${item.reorder}` : `${item.current} · -${item.gap} ${t("common.units")}`;
  }
  return <div className="dashboard-layout"><DashboardSidebar activePage="AI Insight" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} onAlerts={() => {
    setAll(true);
    setNotice(`${data.critical}`);
  }} /><main className="dashboard-content ai-insight-content"><div className="dashboard-intro"><div><p>WAREHOUSE OPERATIONS</p><h1>{t("ai.title")}</h1><p className="ai-description">{t("ai.subtitle")}</p></div><div className="dashboard-date"><p>{date}</p><p>{warehouseName}</p></div></div><section className="ai-metrics" aria-label={t("ai.title")}>{[["-", "Forecast accuracy", "-", "green"], [data.critical, t("dashboard.lowStock"), t("dashboard.reorderLabel"), "rose"], ["-", t("ai.atRiskProducts"), "-", "neutral"], [data.actions, t("ai.priorityRecommendations"), t("dashboard.actionRequired"), "sand"]].map(([value, label, caption, tone]) => <div className={`ai-metric ai-tone-${tone}`} key={label}><strong>{value}</strong><div><h2>{label}</h2><p>{caption}</p></div></div>)}</section><div className="ai-insight-grid"><section className="dashboard-card ai-forecast"><div className="ai-card-heading"><div><h2>{t("ai.title")}</h2><p>{t("dashboard.last14Days")}</p></div><div className="ai-legend"><span><i />{t("dashboard.lowStock")}</span><span><i />{t("ai.reviewReorder")}</span></div></div><div className="ai-chart-wrap"><svg viewBox="0 0 800 275" role="img" aria-label={t("ai.title")}>{[0, 33, 66, 100].map((value) => <g key={value}><line x1="46" x2="766" y1={230 - value / 100 * 165} y2={230 - value / 100 * 165} stroke="#e1e6de" strokeDasharray="4 5" /><text x="39" y={234 - value / 100 * 165} textAnchor="end">{value}%</text></g>)}<path d={area} fill="#fef2f2" /><polyline points={line} fill="none" stroke="#dc2626" strokeWidth="3" strokeLinejoin="round" />{[0, 3, 6, 9, 12, 14].map((day) => {
    const d = new Date(today.getTime() + day * 864e5), label = day === 0 ? t("common.today") : new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "Asia/Jakarta" }).format(d);
    return <text key={day} x={46 + day / 14 * 720} y="256" textAnchor={day === 0 ? "start" : day === 14 ? "end" : "middle"}>{label}</text>;
  })}<g><rect x="504" y="22" width="262" height="45" rx="8" fill="#dc2626" /><text x="517" y="41" className="ai-chart-callout">{estimated} {t("dashboard.outOfStock")}</text><text x="517" y="57" className="ai-chart-callout-small">{data.modeled.length} SKU</text></g></svg></div><p className="ai-method">{t("ai.subtitle")}</p></section><section className="dashboard-card ai-priorities"><h2>{t("ai.priorityRecommendations")}</h2><p>{t("dashboard.actionRequired")}</p><div className="ai-recommendations">{priorities.map((item) => <button key={item.sku} className={`ai-recommendation ai-action-${item.kind}`} onClick={() => review(item)} aria-label={`${actionLabelFor(item.kind)} ${item.name}`}><span className="ai-action-icon">{item.kind === "restock" ? "!" : item.kind === "location" ? "\u2192" : "\u2197"}</span><span><strong>{item.name}</strong><small>{recommendation(item)}</small></span><span className="ai-chevron">›</span></button>)}{!priorities.length && <p className="ai-empty">{t("common.noData")}</p>}</div></section></div><section className="dashboard-card ai-risk-products"><div className="ai-card-heading"><div><h2>{t("ai.atRiskProducts")}</h2><p>{t("dashboard.reorderLabel")}</p></div><button className="dashboard-link" onClick={() => setAll((value) => !value)} aria-expanded={all}>{all ? t("common.showFewer") : t("common.viewAll")} ›</button></div><div className="inventory-table-wrap"><table><thead><tr>{[t("inventory.productCol"), t("inventory.stockCol"), t("inventory.reorderCol"), t("ai.daysLeftCol"), t("ai.confidenceCol"), t("common.actions")].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{visible.map((item) => <tr key={item.sku}><td><strong>{item.name}</strong><small>{typeOf(item)}</small><small>{item.sku} · {item.rack}</small></td><td className={item.current === 0 || item.daysLeft !== null && item.daysLeft <= 4 ? "critical-text" : ""}>{item.current}</td><td>{item.reorder}</td><td className={item.daysLeft !== null && item.daysLeft <= 4 ? "critical-text" : ""}>{item.daysLeft === null ? "-" : `${item.daysLeft}`}</td><td><span className="ai-confidence">-</span></td><td><button className={item.kind === "restock" ? "ai-review-primary" : "ai-review-secondary"} onClick={() => review(item)} aria-label={`${actionLabelFor(item.kind)} ${item.sku}`}>{actionLabelFor(item.kind)}</button></td></tr>)}{!visible.length && <tr><td colSpan="6" className="ai-empty">{t("common.noData")}</td></tr>}</tbody></table></div></section>{notice && <p role="status" className="form-notice">{notice}</p>}</main></div></div>;
}
export {
  AIInsight as default
};

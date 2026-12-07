import { typeOf } from "../utils/productTypes.js";
import React, { useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import { buildInventoryInsights, insightActionLabels } from "../utils/aiInsights.js";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/aiInsight.css";
function AIInsight({ manager, warehouse, items, onReview, onNavigate, onSignOut }) {
  const [query, setQuery] = useState(""), [all, setAll] = useState(false), [navOpen, setNavOpen] = useState(false), [notice, setNotice] = useState("");
  const data = buildInventoryInsights(items), warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const matching = data.atRisk.filter((item) => `${item.name} ${item.sku} ${item.rack}`.toLowerCase().includes(query.trim().toLowerCase())), visible = all ? matching : matching.slice(0, 3), priorities = matching.slice(0, 3);
  const date = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date());
  const today = /* @__PURE__ */ new Date(new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta" }).format(/* @__PURE__ */ new Date()) + "T00:00:00+07:00");
  const points = data.forecast.map((row) => [46 + row.day / 14 * 720, 230 - row.percent / 100 * 165]);
  const line = points.map(([x, y]) => `${x},${y}`).join(" "), area = `M ${points[0][0]} 230 L ${points.map(([x, y]) => `${x} ${y}`).join(" L ")} L 766 230 Z`, estimated = data.forecast.at(-1).stockouts;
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
    else setNotice(`${label} will be connected after its design is implemented.`);
  }
  function review(item) {
    onReview({ sku: item.sku, kind: item.kind });
  }
  function recommendation(item) {
    return item.kind === "location" ? `Review ${item.rack} \xB7 ${item.current} units available` : item.kind === "reorder" ? `Current stock ${item.current} \xB7 Reorder level ${item.reorder}` : `${item.current} available \xB7 ${item.gap} units below reorder level`;
  }
  return <div className="dashboard-layout"><DashboardSidebar activePage="AI Insight" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} onAlerts={() => {
    setAll(true);
    setNotice(`${data.critical} products need urgent stock review.`);
  }} /><main className="dashboard-content ai-insight-content"><div className="dashboard-intro"><div><p>WAREHOUSE OPERATIONS</p><h1>AI Insight</h1><p className="ai-description">Predict inventory risks, understand demand patterns, and review recommended actions.</p></div><div className="dashboard-date"><p>{date}</p><p>{warehouseName}</p></div></div><section className="ai-metrics" aria-label="AI insight summary">{[["\u2014", "Forecast accuracy", "Awaiting model validation", "green"], [data.critical, "Critical stock risks", "need stock review", "rose"], ["\u2014", "Demand spikes", "Demand history not connected", "neutral"], [data.actions, "Suggested actions", "ready for review", "sand"]].map(([value, label, caption, tone]) => <div className={`ai-metric ai-tone-${tone}`} key={label}><strong>{value}</strong><div><h2>{label}</h2><p>{caption}</p></div></div>)}</section><div className="ai-insight-grid"><section className="dashboard-card ai-forecast"><div className="ai-card-heading"><div><h2>Inventory risk forecast</h2><p>Estimated stockouts across the next 14 days</p></div><div className="ai-legend"><span><i />Stockout risk</span><span><i />Review stock</span></div></div><div className="ai-chart-wrap"><svg viewBox="0 0 800 275" role="img" aria-label={`Frontend usage scenario: ${estimated} of ${data.modeled.length} modeled products may reach zero stock within 14 days. This is an estimate, not a validated prediction.`}>{[0, 33, 66, 100].map((value) => <g key={value}><line x1="46" x2="766" y1={230 - value / 100 * 165} y2={230 - value / 100 * 165} stroke="#e1e6de" strokeDasharray="4 5" /><text x="39" y={234 - value / 100 * 165} textAnchor="end">{value}%</text></g>)}<path d={area} fill="#fef2f2" /><polyline points={line} fill="none" stroke="#dc2626" strokeWidth="3" strokeLinejoin="round" />{[0, 3, 6, 9, 12, 14].map((day) => {
    const d = new Date(today.getTime() + day * 864e5), label = day === 0 ? "Today" : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "Asia/Jakarta" }).format(d);
    return <text key={day} x={46 + day / 14 * 720} y="256" textAnchor={day === 0 ? "start" : day === 14 ? "end" : "middle"}>{label}</text>;
  })}<g><rect x="504" y="22" width="262" height="45" rx="8" fill="#dc2626" /><text x="517" y="41" className="ai-chart-callout">{estimated} stockout{estimated === 1 ? "" : "s"} estimated</text><text x="517" y="57" className="ai-chart-callout-small">Usage assumptions · {data.modeled.length} products modeled</text></g></svg></div><p className="ai-method">Estimasi risiko stok berdasarkan perbandingan stok aktual terhadap batas reorder level.</p></section><section className="dashboard-card ai-priorities"><h2>Priority recommendations</h2><p>Suggestions requiring review</p><div className="ai-recommendations">{priorities.map((item) => <button key={item.sku} className={`ai-recommendation ai-action-${item.kind}`} onClick={() => review(item)} aria-label={`${insightActionLabels[item.kind]} ${item.name}`}><span className="ai-action-icon">{item.kind === "restock" ? "!" : item.kind === "location" ? "\u2192" : "\u2197"}</span><span><strong>{item.kind === "restock" ? "Restock" : item.kind === "location" ? "Review location for" : "Review reorder level for"} {item.name}</strong><small>{recommendation(item)}</small></span><span className="ai-chevron">›</span></button>)}{!priorities.length && <p className="ai-empty">No stock risks match this search.</p>}</div></section></div><section className="dashboard-card ai-risk-products"><div className="ai-card-heading"><div><h2>At-risk products</h2><p>Products below reorder level</p></div><button className="dashboard-link" onClick={() => setAll((value) => !value)} aria-expanded={all}>{all ? "Show fewer" : "View all"} ›</button></div><div className="inventory-table-wrap"><table><thead><tr>{["Product", "Current", "Reorder", "Days left", "Confidence", "Recommended action"].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{visible.map((item) => <tr key={item.sku}><td><strong>{item.name}</strong><small>Type: {typeOf(item)}</small><small>{item.sku} · {item.rack}</small></td><td className={item.current === 0 || item.daysLeft !== null && item.daysLeft <= 4 ? "critical-text" : ""}>{item.current}</td><td>{item.reorder}</td><td className={item.daysLeft !== null && item.daysLeft <= 4 ? "critical-text" : ""}>{item.daysLeft === null ? "\u2014" : `${item.daysLeft}`}</td><td><span className="ai-confidence" title="Confidence requires validation of a forecasting model">—</span></td><td><button className={item.kind === "restock" ? "ai-review-primary" : "ai-review-secondary"} onClick={() => review(item)} aria-label={`${insightActionLabels[item.kind]} ${item.sku}`}>{insightActionLabels[item.kind]}</button></td></tr>)}{!visible.length && <tr><td colSpan="6" className="ai-empty">No products need review for this search.</td></tr>}</tbody></table></div></section>{notice && <p role="status" className="form-notice">{notice}</p>}<p className="dashboard-demo">Data analitik menggunakan stok dan reorder level terkini dari database inventaris.</p></main></div></div>;
}
export {
  AIInsight as default
};

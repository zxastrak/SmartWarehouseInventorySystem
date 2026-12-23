import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import InboundIssueReview from "../components/InboundIssueReview.jsx";
import CompletedReceiving from "../components/CompletedReceiving.jsx";
import ScheduledShipment from "../components/ScheduledShipment.jsx";
import InboundReceiving from "../components/InboundReceiving.jsx";
import React, { useEffect, useRef, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import Icon from "../components/DashboardIcon.jsx";
import MetricCard from "../components/MetricCard.jsx";
import CreateInbound, { DetailRows, ItemsTable } from "../components/CreateInbound.jsx";
import ActionToast from "../components/ActionToast.jsx";
import { inboundStatuses, inboundDate } from "../data/inbound.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
const stageNames = ["Create Inbound", "Create Inbound", "Review New Inbound", "Inbound Created"];
const stageDescriptions = ["Create an inbound shipment from an approved purchase order.", "Set the expected arrival and receiving assignment.", "Confirm the purchase order and delivery schedule before creating.", "The incoming shipment has been scheduled successfully."];
function Inbound({ manager, warehouse, shipments, inventory, racks, receivingDrafts, staffAccounts = [], onSaveDraft, onInspect, onCompleteReceiving, onResolveIssue, onUpdateStaff, onUpdateItemStaff, onCreate, onMarkArrived, onEditSchedule, onViewMovements, movements, onNavigate, onSignOut, purchaseOrders = [], initialShipmentId = null }) {
  const { t, locale } = useI18n();
  const actionNames = {
    Order: t("inbound.markArrived"),
    Scheduled: t("inbound.markArrived"),
    Arrived: "Inspect",
    Inspect: t("status.inspecting"),
    Inspecting: t("status.inspecting"),
    Review: t("inbound.reviewAcc"),
    Inspected: t("inbound.reviewAcc"),
    Complete: t("inbound.viewDetails"),
    Received: t("inbound.viewDetails"),
    Issue: t("status.issue"),
  };
  const [creating, setCreating] = useState(false), [stage, setStage] = useState(0), [query, setQuery] = useState(""), [status, setStatus] = useState("All Statuses"), [dateRange, setDateRange] = useState("all"), [sort, setSort] = useState("default"), [page, setPage] = useState(1), [navOpen, setNavOpen] = useState(false), [detail, setDetail] = useState(null), [notice, setNotice] = useState("");
  const [receivingId, setReceivingId] = useState(null), [receivingHeader, setReceivingHeader] = useState({ title: "Inspect Inbound Shipment", description: "Verify delivered quantities and condition before adding stock to inventory.", stage: "inspect" });
  const [issueId, setIssueId] = useState(null);
  const [saveToast, setSaveToast] = useState("");
  const issueShipment = shipments.find((row) => row.id === issueId);
  const [completedId, setCompletedId] = useState(null);
  const completedShipment = shipments.find((row) => row.id === completedId);
  const [scheduledId, setScheduledId] = useState(null);
  const scheduledShipment = shipments.find((row) => row.id === scheduledId);
  const receivingShipment = shipments.find((row) => row.id === receivingId);

  function openShipment(row) {
    setCompletedId(null);
    setIssueId(null);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/inbound?id=${encodeURIComponent(row.id)}`);
    }
    if (["Arrived", "Inspect", "Inspecting", "Review", "Inspected"].includes(row.status)) {
      setScheduledId(null);
      setReceivingId(row.id);
      setCreating(false);
      setQuery("");
      setNotice("");
      window.scrollTo(0, 0);
      return;
    }
    if (row.status === "Order" || row.status === "Scheduled") {
      setScheduledId(row.id);
      setReceivingId(null);
      setCreating(false);
      setQuery("");
      setNotice("");
      window.scrollTo(0, 0);
    } else if (row.status === "Complete" || row.status === "Received") {
      setCompletedId(row.id);
      setScheduledId(null);
      setReceivingId(null);
      setCreating(false);
      setQuery("");
      setNotice("");
      window.scrollTo(0, 0);
    } else if (row.status === "Issue") {
      setIssueId(row.id);
      setScheduledId(null);
      setReceivingId(null);
      setCreating(false);
      setQuery("");
      setNotice("");
      window.scrollTo(0, 0);
    } else setDetail(row);
  }
  useEffect(() => {
    if (initialShipmentId) {
      const row = shipments.find((row2) => row2.id === initialShipmentId);
      if (row) openShipment(row);
    }
  }, [initialShipmentId]);

  const activeInboundId = scheduledId || receivingId || completedId || issueId;
  useEffect(() => {
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (activeInboundId) {
        currentUrl.searchParams.set("id", activeInboundId);
      } else {
        currentUrl.searchParams.delete("id");
      }
      if (currentUrl.pathname === "/inbound") {
        window.history.replaceState(null, "", currentUrl.pathname + currentUrl.search);
      }
    }
  }, [activeInboundId]);
  const dialogRef = useRef(null), warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const eligibleOrders = purchaseOrders.filter((order) => order.status === "Approved" && !shipments.some((shipment) => shipment.po === order.id));
  const dates = shipments.map((row) => row.date).sort(), latestDate = dates.at(-1);
  const currentMonthPrefix = new Date().toISOString().slice(0, 7); // e.g. "2026-10"
  const currentMonthLabel = new Date().toLocaleString("id-ID", { month: "long", year: "numeric" }); // e.g. "Oktober 2026"
  const filtered = shipments
    .filter(
      (row) =>
        `${row.id} ${row.po} ${row.supplier}`.toLowerCase().includes(query.toLowerCase()) &&
        (status === "All Statuses" || row.status === status) &&
        (dateRange === "all" ||
          (dateRange === "latest" && row.date === latestDate) ||
          (dateRange === "thismonth" && row.date.startsWith(currentMonthPrefix)))
    )
    .sort((a, b) => {
      if (sort === "newest") {
        return (
          (b.backendId && a.backendId ? b.backendId - a.backendId : 0) ||
          (b.scheduledAt || "").localeCompare(a.scheduledAt || "") ||
          b.id.localeCompare(a.id, undefined, { numeric: true }) ||
          `${b.date}T${b.time || "00:00"}`.localeCompare(`${a.date}T${a.time || "00:00"}`)
        );
      }
      if (sort === "oldest") {
        return (
          (a.backendId && b.backendId ? a.backendId - b.backendId : 0) ||
          (a.scheduledAt || "").localeCompare(b.scheduledAt || "") ||
          a.id.localeCompare(b.id, undefined, { numeric: true }) ||
          `${a.date}T${a.time || "00:00"}`.localeCompare(`${b.date}T${b.time || "00:00"}`)
        );
      }
      if (sort === "earliest") {
        return `${a.date}T${a.time || "00:00"}`.localeCompare(`${b.date}T${b.time || "00:00"}`);
      }
      if (sort === "latest") {
        return `${b.date}T${b.time || "00:00"}`.localeCompare(`${a.date}T${a.time || "00:00"}`);
      }
      if (sort === "supplier") {
        return a.supplier.localeCompare(b.supplier);
      }
      return 0;
    });
  const pages = Math.max(1, Math.ceil(filtered.length / 6)), activePage = Math.min(page, pages), visible = filtered.slice((activePage - 1) * 6, activePage * 6);
  useEffect(() => setPage(1), [query, status, dateRange, sort]);
  useEffect(() => {
    if (detail) dialogRef.current?.showModal();
  }, [detail]);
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
    if (label === "Inbound") back();
    else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label} will be connected after its design is implemented.`);
  }
  function back() {
    setIssueId(null);
    setCompletedId(null);
    setScheduledId(null);
    setReceivingId(null);
    setCreating(false);
    setStage(0);
    setQuery("");
    window.scrollTo(0, 0);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/inbound');
    }
  }
  function start() {
    setIssueId(null);
    setCompletedId(null);
    setScheduledId(null);
    setCreating(true);
    setStage(0);
    setQuery("");
    setNotice("");
    window.scrollTo(0, 0);
  }
  function exportList() {
    const keys = ["id", "po", "supplier", "date", "time", "items", "units", "status"];
    const escape = (value) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const csv = "\uFEFF" + [keys, ...filtered.map((row) => keys.map((key) => row[key]))].map((row) => row.map(escape).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "susuno-inbound-list.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
    setNotice(`${filtered.length} matching shipments exported as CSV.`);
  }

  return (
    <div className="dashboard-layout"><ActionToast message={saveToast} onClose={() => setSaveToast("")} /><DashboardSidebar activePage="Inbound" warehouseName={warehouseName} open={navOpen} onClose={() => setNavOpen(false)} onNavigate={navigate} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} onNavigate={onNavigate} shipments={shipments} onAlerts={() => {
    back();
    setStatus("Arrived");
    setNotice("Showing arrivals waiting for inspection.");
  }} /><main className={`dashboard-content inbound-content${receivingShipment ? " receiving-page" : ""}`}><div className="dashboard-intro"><div><p>{issueShipment ? "INBOUND / REVIEW" : receivingShipment ? receivingHeader.stage === "inspect" ? "INBOUND / INSPECTION" : "INBOUND / INSPECTION / REVIEW" : scheduledShipment ? "INBOUND / DETAILS" : "WAREHOUSE OPERATIONS"}</p><h1>{issueShipment ? t("status.issue") : completedShipment ? t("status.received") : receivingShipment ? receivingHeader.title : scheduledShipment ? t("inbound.viewDetails") : creating ? stageNames[stage] : t("inbound.title")}</h1><p className="inbound-description">{issueShipment ? t("status.issue") : completedShipment ? t("inbound.readOnlyNote") : receivingShipment ? receivingHeader.description : scheduledShipment ? t("inbound.subtitle") : creating ? stageDescriptions[stage] : t("inbound.subtitle")}</p></div><div className="dashboard-date"><p>{new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(/* @__PURE__ */ new Date())}</p><p>{warehouseName}</p></div>{!creating && !receivingShipment && !scheduledShipment && !completedShipment && !issueShipment && <div className="dashboard-intro-actions"><button type="button" className="inbound-primary inbound-create-button" onClick={start}><span aria-hidden="true">+</span> {t("inbound.newShipment")}</button></div>}</div>
 {issueShipment ? <InboundIssueReview key={issueShipment.id} shipment={issueShipment} onResolve={onResolveIssue} onContinue={openShipment} onBack={back} /> : completedShipment ? <CompletedReceiving key={completedShipment.id} shipment={completedShipment} inventory={inventory} movements={movements} warehouseName={warehouseName} onBack={back} onViewMovements={onViewMovements} /> : receivingShipment ? <InboundReceiving key={receivingShipment.id} shipment={receivingShipment} inventory={inventory} racks={racks} staffAccounts={staffAccounts} initialDraft={receivingDrafts[receivingShipment.id]} onSaveDraft={async (draft) => { await onSaveDraft(receivingShipment.id, draft); setSaveToast("Perubahan Inbound berhasil disimpan!"); }} onInspect={onInspect} onUpdateStaff={onUpdateStaff} onUpdateItemStaff={onUpdateItemStaff} onComplete={async (draft) => { await onCompleteReceiving(receivingShipment.id, draft); setSaveToast("Penerimaan Inbound berhasil disimpan!"); }} onBack={back} onNavigate={onNavigate} warehouseName={warehouseName} onHeaderChange={setReceivingHeader} /> : scheduledShipment ? <ScheduledShipment key={scheduledShipment.id} shipment={scheduledShipment} inventory={inventory} staffAccounts={staffAccounts} warehouseName={warehouseName} onBack={back} onInspect={openShipment} onMarkArrived={onMarkArrived} onEditSchedule={async (...args) => { await onEditSchedule(...args); setSaveToast("Jadwal Inbound berhasil disimpan!"); }} onUpdateItemStaff={onUpdateItemStaff} /> : creating ? <CreateInbound orders={eligibleOrders} warehouseName={warehouseName} search={query} onSearch={setQuery} onCancel={back} onCreate={async (...args) => { const res = await onCreate(...args); setSaveToast("Jadwal Inbound berhasil disimpan!"); return res; }} onDetails={setDetail} onStageChange={setStage} /> : <>
{eligibleOrders.length > 0 && (
  <div style={{
    background: '#f0f7ff',
    border: '1px solid #c7ddff',
    borderRadius: '10px',
    padding: '12px 18px',
    marginBottom: '20px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '12px'
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
      <span style={{ fontSize: '24px' }}></span>
      <div>
        <strong style={{ display: 'block', fontSize: '14px', color: '#1e40af' }}>
          {eligibleOrders.length} Purchase Order Telah Disetujui Siap Dijadwalkan
        </strong>
        <span style={{ fontSize: '12px', color: '#3b82f6' }}>
          Pesanan pembelian telah disetujui, jadwalkan waktu kedatangan armada pengiriman ke dok gudang.
        </span>
      </div>
    </div>
    <button
      type="button"
      className="inbound-primary"
      style={{ padding: '6px 14px', fontSize: '12px', borderRadius: '6px', cursor: 'pointer' }}
      onClick={start}
    >
      + {t("inbound.newShipment")}
    </button>
  </div>
)}
<section className="susuno-metrics" aria-label={t("inbound.title")}>
  {[
    [t("status.scheduled"), shipments.filter((s) => ["Order", "Scheduled"].includes(s.status)).length, "inbound", t("inbound.scheduleCol"), "green"],
    [t("status.received"), shipments.filter((s) => ["Complete", "Received"].includes(s.status)).length, "check", t("status.received"), "green"],
    [t("inbound.reviewAcc"), shipments.filter((s) => ["Arrived", "Inspect", "Inspecting", "Review", "Inspected"].includes(s.status)).length, "warning", t("inbound.reviewStaffBanner"), "rose"],
    [t("status.issue"), shipments.filter((s) => s.status === "Issue").length, "close", t("status.issue"), "rose"],
  ].map(([label, value, icon, caption, tone]) => (
    <MetricCard
      key={label}
      label={label}
      value={formatNumber(value)}
      unit={t("common.units")}
      icon={icon}
      tone={tone}
      caption={caption}
    />
  ))}
</section><section className="dashboard-card inbound-shipments-card"><h2>{t("inbound.title")}</h2><p>{t("inbound.subtitle")}</p><div className="inbound-list-filters"><div className="inbound-search"><Icon name="search" /><input aria-label={t("inbound.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("inbound.searchPlaceholder")} /></div><select aria-label={t("inbound.statusCol")} value={status} onChange={(event) => setStatus(event.target.value)}><option value="All Statuses">{t("common.all")}</option>{inboundStatuses.map((value) => <option key={value}>{value}</option>)}</select><select aria-label="Inbound date range" value={dateRange} onChange={(event) => setDateRange(event.target.value)}><option value="all">{t("common.all")}</option><option value="latest">{t("common.today")}</option><option value="thismonth">{currentMonthLabel}</option></select><select aria-label="Sort inbound shipments" value={sort} onChange={(event) => setSort(event.target.value)}><option value="default">Sort</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="earliest">Earliest</option><option value="latest">Latest</option><option value="supplier">Supplier A-Z</option></select><button className="inbound-export-button" onClick={exportList}>{t("reports.exportCsv")}</button></div><div className="inbound-table-wrap inbound-list-table"><table><thead><tr>{[t("inbound.shipmentCol"), t("inbound.poCol"), t("inbound.supplierCol"), t("inbound.scheduleCol"), "Time", "SKU", t("inbound.unitsCol"), t("inbound.statusCol"), t("common.actions")].map((value) => <th key={value}>{value}</th>)}</tr></thead><tbody>{visible.map((row) => <tr key={row.id}><td><strong>{row.id}</strong></td><td>{row.po}</td><td><strong>{row.supplier}</strong></td><td>{inboundDate(row.date)}</td><td>{row.time || "-"}</td><td>{formatNumber(row.items)}</td><td>{formatNumber(row.units)}</td><td>{(() => {
  const timeStr = row.time ? String(row.time).slice(0, 5) : "23:59";
  const targetMs = row.date ? new Date(`${row.date}T${timeStr}:00+07:00`).getTime() : NaN;
  const isLate = ["Order", "Scheduled"].includes(row.status) && Number.isFinite(targetMs) && Date.now() > targetMs;
  return isLate ? (
    <span className="inbound-status" style={{ color: "#b91c1c", background: "#fdecec" }}>{row.status} · Terlambat</span>
  ) : (
    <span className={`inbound-status inbound-status-${row.status.toLowerCase()}`}>{row.status}</span>
  );
})()}</td><td><button className={`dashboard-link${row.status === "Issue" || row.status === "Issues" ? " critical-text" : ""}`} aria-label={`${actionNames[row.status] || "Details"} ${row.id}`} onClick={() => openShipment(row)}>{actionNames[row.status] || "Details"} ›</button></td></tr>)}{!visible.length && <tr><td colSpan="9" className="inventory-empty">No inbound shipments match these filters.</td></tr>}</tbody></table></div>
        <div className="inventory-pagination">
          <span>Showing {filtered.length ? (activePage - 1) * 6 + 1 : 0}–{Math.min(activePage * 6, filtered.length)} of {filtered.length} shipments</span>
          <div>
            {Array.from({ length: pages }, (_, index) => (
              <button key={index} className={activePage === index + 1 ? "active-page" : ""} aria-label={`Inbound page ${index + 1}`} onClick={() => setPage(index + 1)}>
                {index + 1}
              </button>
            ))}
            <button disabled={activePage === pages} aria-label="Next inbound page" onClick={() => setPage(activePage + 1)}>›</button>
          </div>
        </div>
      </section>
    </>}
  {notice && <p role="status" className="form-notice">{notice}</p>}
</main>
</div>
{detail && (
  <dialog ref={dialogRef} className="dashboard-dialog inbound-detail-dialog" aria-labelledby="inbound-detail-title" onCancel={() => setDetail(null)}>
    <h2 id="inbound-detail-title">{detail.id} · {detail.status}</h2>
    <DetailRows rows={[["PURCHASE ORDER", detail.po], ["SUPPLIER", detail.supplier], ["EXPECTED", `${inboundDate(detail.date, true)} \xB7 ${detail.time}`], ["DOCK", detail.dock], ["ASSIGNED TO", detail.staff], ["ITEMS / UNITS", `${formatNumber(detail.items)} / ${formatNumber(detail.units)}`], ...detail.carrier ? [["CARRIER", detail.carrier]] : [], ...detail.reference ? [["REFERENCE", detail.reference]] : []]} />
    {detail.receipt && (
      <div className="inbound-receipt-detail">
        <h3>Receiving completed</h3>
        <p>{formatNumber(detail.receipt.summary.accepted)} units accepted · {formatNumber(detail.receipt.summary.damaged + detail.receipt.summary.rejected + detail.receipt.summary.short)} issue units · PO {detail.poStatus}</p>
        <p>{detail.receipt.notes || "No issue notes"}</p>
      </div>
    )}
    {detail.products && <ItemsTable order={{ products: detail.products }} />}
    <p>Shipment detail preview. Inspect and Continue open the receiving flow for Arrived or Inspecting shipments. Issue review will be connected with its next design.</p>
    <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '16px' }}>
      <button className="continue-button" onClick={() => setDetail(null)}>Close</button>
      {['Arrived', 'Inspect', 'Inspecting', 'Review', 'Inspected'].includes(detail.status) && (
        <button
          className="inbound-primary"
          style={{ padding: '8px 18px', fontSize: '13px', borderRadius: '8px', cursor: 'pointer' }}
          onClick={() => {
            const target = detail;
            setDetail(null);
            openShipment(target);
          }}
        >
          {detail.status === 'Arrived' ? 'Inspect Items ›' : ['Review', 'Inspected'].includes(detail.status) ? 'Review & Receive ›' : 'Continue Inspection ›'}
        </button>
      )}
    </div>
  </dialog>
)}
</div>
);
}
export {
  Inbound as default
};

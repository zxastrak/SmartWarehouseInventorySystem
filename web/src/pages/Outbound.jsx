import { typeOf } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import React, { useEffect, useRef, useState } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import MetricCard from "../components/MetricCard.jsx";
import CreateOutbound from "../components/CreateOutbound.jsx";
import OutboundFulfillment from "../components/OutboundFulfillment.jsx";
import CompletedOutbound from "../components/CompletedOutbound.jsx";
import OutboundIssueReview from "../components/OutboundIssueReview.jsx";
import ActionToast from "../components/ActionToast.jsx";
import { outboundStatuses, outboundTypes, outboundDate } from "../data/outbound.js";
import { downloadOutboundList } from "../utils/outbound.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
import "../styles/outbound.css";

const titles = ["Create Outbound", "Picking", "Outbound Created"];
const descriptions = [
  "Create a customer shipment or warehouse transfer.",
  "Atur penugasan staf picking untuk setiap item sebelum outbound dibuat.",
  "Check the request before creating the scheduled outbound order.",
];

const actions = {
  Scheduled: "Detail & Penugasan",
  Arrived: "Sedang Dipicking Staf",
  Inspecting: "Sedang Dipicking Staf",
  Inspected: "Review & ACC",
  Shipped: "Details",
  Issue: "Review",
  Picking: "Sedang Dipicking Staf",
  "Ready to Ship": "Review & ACC",
};

function Outbound({
  initialShipmentId = null,
  manager,
  warehouse,
  shipments = [],
  inventory = [],
  onCreate,
  onStartPicking,
  drafts = {},
  onSaveDraft,
  onAdvance,
  onShip,
  onReportIssue,
  onResolveIssue,
  onViewMovements,
  onNavigate,
  onSignOut,
  onUpdateStaff,
  staffAccounts = [],
}) {
  const { t, locale } = useI18n();
  const [creating, setCreating] = useState(false);
  const [stage, setStage] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All Statuses");
  const [type, setType] = useState("All Types");
  const [range, setRange] = useState("all");
  const [sort, setSort] = useState("default");
  const [page, setPage] = useState(1);
  const [navOpen, setNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [created, setCreated] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [flowId, setFlowId] = useState(null);
  const [issueId, setIssueId] = useState(null);

  const issueShipment = shipments.find((row) => row.id === issueId);
  const flowShipment = shipments.find((row) => row.id === flowId);
  const detail = shipments.find((row) => row.id === detailId);
  const successRef = useRef(null);
  const detailRef = useRef(null);
  const warehouseName = warehouse?.warehouseName || "Main Warehouse";
  const latestDate = shipments.map((row) => row.date).sort().at(-1);

  const activeOutboundId = flowId || detailId || issueId;

  useEffect(() => {
    if (initialShipmentId && shipments.length > 0) {
      const row = shipments.find((r) => r.id === initialShipmentId);
      if (row) openShipment(row);
    }
  }, [initialShipmentId, shipments]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (activeOutboundId) {
        currentUrl.searchParams.set("id", activeOutboundId);
      } else {
        currentUrl.searchParams.delete("id");
      }
      if (currentUrl.pathname === "/outbound") {
        window.history.replaceState(null, "", currentUrl.pathname + currentUrl.search);
      }
    }
  }, [activeOutboundId]);

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const currentMonthLabel = new Date().toLocaleString("id-ID", { month: "long", year: "numeric" });

  const filtered = shipments
    .filter(
      (row) =>
        `${row.id} ${row.reference || ""} ${row.destination || ""}`.toLowerCase().includes(query.toLowerCase()) &&
        (status === "All Statuses" || row.status === status) &&
        (type === "All Types" || row.type === type) &&
        (range === "all" ||
          (range === "latest" && row.date === latestDate) ||
          (range === "thismonth" && row.date?.startsWith(currentMonthPrefix)))
    )
    .sort((a, b) =>
      sort === "earliest"
        ? `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`)
        : sort === "latest"
        ? `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`)
        : sort === "destination"
        ? (a.destination || "").localeCompare(b.destination || "")
        : 0
    );

  const pages = Math.max(1, Math.ceil(filtered.length / 6));
  const activePage = Math.min(page, pages);
  const visible = filtered.slice((activePage - 1) * 6, activePage * 6);

  useEffect(() => setPage(1), [query, status, type, range, sort]);

  useEffect(() => {
    if (created) successRef.current?.showModal();
  }, [created]);

  useEffect(() => {
    if (detail) detailRef.current?.showModal();
  }, [detailId]);

  function back() {
    setFlowId(null);
    setDetailId(null);
    setIssueId(null);
    setCreating(false);
    setStage(0);
    setQuery("");
    window.scrollTo(0, 0);
  }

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
    };
    if (label === "Outbound") back();
    else if (routes[label]) onNavigate(routes[label]);
    else setNotice(`${label} will be connected after its design is implemented.`);
  }

  async function create(draft) {
    const result = await onCreate(draft);
    if (result?.error) return result;
    back();
    setStatus("All Statuses");
    setType("All Types");
    setRange("all");
    setSort("default");
    setPage(1);
    setCreated(result?.shipment);
    return result;
  }

  function openShipment(row) {
    if (row.status === "Issue" && row.pickIssue) {
      setIssueId(row.id);
      return;
    }
    if (row.status === "Shipped" && row.dispatch) {
      setFlowId(row.id);
      setCreating(false);
      setQuery("");
      window.scrollTo(0, 0);
      return;
    }
    if (["Scheduled", "Arrived", "Inspecting", "Inspected", "Picking", "Packing", "Ready to Ship"].includes(row.status)) {
      setFlowId(row.id);
      setCreating(false);
      setQuery("");
      window.scrollTo(0, 0);
    } else {
      setDetailId(row.id);
    }
  }

  function closeSuccess() {
    setCreated(null);
  }
  const [saveToast, setSaveToast] = useState("");

  async function handleTableAction(row) {
    openShipment(row);
  }

  return (
    <div className="dashboard-layout">
      <ActionToast message={saveToast} onClose={() => setSaveToast("")} />
      <DashboardSidebar
        activePage="Outbound"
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
          onAlerts={() => {
            back();
            setStatus("Issue");
            setNotice("Showing outbound issues.");
          }}
        />
        <main className="dashboard-content outbound-content">
          <div className="dashboard-intro" hidden={Boolean(flowShipment)}>
            <div>
              <p>
                {creating
                  ? ["OUTBOUND / BUAT JADWAL", "OUTBOUND / PICKING", "OUTBOUND / SELESAI"][stage]
                  : "OPERASIONAL GUDANG"}
              </p>
              <h1>{creating ? titles[stage] : t("outbound.title")}</h1>
              <p className="inbound-description">
                {creating
                  ? descriptions[stage]
                  : t("outbound.subtitle")}
              </p>
            </div>
            <div className="dashboard-date">
              <p>
                {new Intl.DateTimeFormat(locale, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "Asia/Jakarta",
                }).format(new Date())}
              </p>
              <p>{warehouseName}</p>
            </div>
            {!creating && (
              <div className="dashboard-intro-actions">
                <button
                  type="button"
                  className="inbound-primary inbound-create-button"
                  onClick={() => {
                    setCreating(true);
                    setStage(0);
                    setQuery("");
                    setNotice("");
                  }}
                >
                  <span aria-hidden="true">+</span> {t("outbound.newShipment")}
                </button>
              </div>
            )}
          </div>

          {/* Sub-tampilan Outbound */}
          {flowShipment ? (
            <>
              <div className="fulfillment-date">
                <p>
                  {new Intl.DateTimeFormat("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "Asia/Jakarta",
                  }).format(new Date())}
                </p>
                <p>{warehouseName}</p>
              </div>

              {flowShipment.status === "Shipped" && flowShipment.dispatch ? (
                <CompletedOutbound
                  key={flowShipment.id}
                  shipment={flowShipment}
                  onDetails={() => setDetailId(flowShipment.id)}
                  onBack={back}
                />

              ) : (
                <OutboundFulfillment
                  key={flowShipment.id}
                  shipment={flowShipment}
                  inventory={inventory}
                  staffAccounts={staffAccounts}
                  onUpdateStaff={onUpdateStaff}
                  onShip={async (draft) => {
                    const res = await onShip(flowShipment.id, draft);
                    if (!res?.error) {
                      setSaveToast("Perubahan Outbound berhasil disimpan!");
                    }
                    return res;
                  }}
                  onBack={back}
                  warehouseName={warehouseName}
                />
              )}
            </>
          ) : creating ? (
            <CreateOutbound
              inventory={inventory}
              staffAccounts={staffAccounts}
              stage={stage}
              onStage={setStage}
              onCancel={back}
              onCreate={async (...args) => {
                const res = await create(...args);
                setSaveToast("Jadwal Outbound berhasil disimpan!");
                return res;
              }}
            />
          ) : (
            <>
              {/* Metrik Outbound */}
              <section className="susuno-metrics" aria-label="Outbound summary">
                {(() => {
                  const todayStr = new Intl.DateTimeFormat("en-CA", {
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                  }).format(new Date());
                  const dateOf = (s) =>
                    String(s.date || s.scheduledDate || s.scheduled_date || "").slice(0, 10);
                  const shippedDateOf = (s) =>
                    String(s.shippedAt || s.shipped_at || s.completedAt || s.completed_at || s.updated_at || s.date || "").slice(0, 10);

                  const plannedToday = shipments.filter((s) => dateOf(s) === todayStr).length;
                  const activePicking = shipments.filter(
                    (s) =>
                      s.status === "Picking" ||
                      s.status === "Arrived" ||
                      s.status === "Inspecting" ||
                      s.status === "Inspected" ||
                      s.status === "Ready to Ship"
                  ).length;
                  const shippedToday = shipments.filter(
                    (s) =>
                      (s.status === "Shipped" || s.status === "Complete") &&
                      shippedDateOf(s) === todayStr
                  ).length;
                  const issueCount = shipments.filter((s) => s.status === "Issue").length;

                  return [
                    [
                      "Rencana Outbound Hari Ini",
                      plannedToday,
                      "outbound",
                      "Jadwal pengiriman hari ini",
                      "green",
                      "rencana",
                    ],
                    [
                      "Sedang Diproses",
                      activePicking,
                      "history",
                      "Picking & menunggu ACC",
                      "rose",
                      "pengiriman",
                    ],
                    [
                      "Sudah Dikirim Hari Ini",
                      shippedToday,
                      "check",
                      "Selesai dikirim hari ini",
                      "green",
                      "terkirim",
                    ],
                    [
                      "Kendala / Tertunda",
                      issueCount,
                      "warning",
                      "Stok selisih atau ditahan",
                      "rose",
                      "kendala",
                    ],
                  ];
                })().map(([label, value, icon, caption, tone, unit]) => (
                  <MetricCard
                    key={label}
                    label={label}
                    value={formatNumber(value)}
                    unit={unit}
                    icon={icon}
                    tone={tone}
                    caption={caption}
                  />
                ))}
              </section>

              {/* Tabel Daftar Pengiriman Outbound */}
              <section className="dashboard-card inbound-shipments-card">
                <h2>{t("outbound.title")}</h2>
                <p>{t("outbound.subtitle")}</p>

                <div className="inbound-list-filters">
                  <input
                    aria-label={t("outbound.searchPlaceholder")}
                    placeholder={t("outbound.searchPlaceholder")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <select
                    aria-label={t("outbound.statusCol")}
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="All Statuses">{t("common.all")}</option>
                    {["Scheduled", "Arrived", "Inspecting", "Inspected", "Shipped", "Issue"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <select
                    aria-label={t("outbound.typeCol")}
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                  >
                    <option value="All Types">{t("common.all")}</option>
                    {outboundTypes.map((row) => (
                      <option key={row.name}>{row.name}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Outbound date range"
                    value={range}
                    onChange={(e) => setRange(e.target.value)}
                  >
                    <option value="all">{t("common.all")}</option>
                    <option value="latest">{t("common.today")}</option>
                    <option value="thismonth">{currentMonthLabel}</option>
                  </select>
                  <select
                    aria-label="Sort outbound shipments"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="default">Sort</option>
                    <option value="earliest">Earliest</option>
                    <option value="latest">Latest</option>
                    <option value="destination">A-Z</option>
                  </select>
                  <button
                    type="button"
                    className="inbound-export-button"
                    onClick={() => {
                      downloadOutboundList(filtered);
                      setNotice(`${filtered.length}`);
                    }}
                  >
                    {t("reports.exportCsv")}
                  </button>
                </div>

                <div className="inbound-table-wrap inbound-list-table">
                  <table>
                    <thead>
                      <tr>
                        {[
                          t("outbound.shipmentCol"),
                          "Ref / DO",
                          t("outbound.destinationCol"),
                          t("inbound.scheduleCol"),
                          t("outbound.dockCol"),
                          t("outbound.unitsCol"),
                          t("outbound.statusCol"),
                          t("outbound.staffCol"),
                          t("common.actions"),
                        ].map((label) => (
                          <th key={label}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((row) => {
                        const actionLabel = actions[row.status] || "Details";
                        const isInspecting = row.status === "Inspecting";
                        const isInspected = row.status === "Inspected";

                        return (
                          <tr key={row.id}>
                            <td>
                              <strong>{row.id}</strong>
                            </td>
                            <td>{row.reference || "-"}</td>
                            <td>
                              <strong>{row.destination}</strong>
                            </td>
                            <td>
                              {outboundDate(row.date)} · {row.time || "09:00"}
                            </td>
                            <td>
                              <span className="barcode-badge-item" style={{ background: "#f8fafc", borderColor: "#cbd5e1" }}>
                                Dok {row.dock || "1"}
                              </span>
                            </td>
                            <td>{formatNumber(row.units)}</td>
                            <td>
                              <span className={`outbound-status status-${row.status.toLowerCase().replaceAll(" ", "-")}`}>
                                {row.status}
                              </span>
                            </td>
                            <td>{row.staff || row.assigned_staff || "Staf Dok"}</td>
                            <td>
                              <button
                                type="button"
                                className={`dashboard-link${
                                  row.status === "Issue"
                                    ? " critical-text"
                                    : isInspected
                                    ? " positive-text"
                                    : ""
                                }`}
                                aria-label={`${actionLabel} ${row.id}`}
                                onClick={() => handleTableAction(row)}
                                style={
                                  isInspected
                                    ? { fontWeight: 800, color: "#047857" }
                                    : row.status === "Scheduled"
                                    ? { fontWeight: 700, color: "#2e5b32" }
                                    : {}
                                }
                              >
                                {actionLabel} ›
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!visible.length && (
                        <tr>
                          <td colSpan="9" className="inventory-empty">
                            Tidak ada pengiriman outbound yang sesuai dengan filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="inventory-pagination">
                  <span>
                    Menampilkan {filtered.length ? (activePage - 1) * 6 + 1 : 0}–
                    {Math.min(activePage * 6, filtered.length)} dari {filtered.length} pengiriman
                  </span>
                  <div>
                    {Array.from({ length: pages }, (_, index) => (
                      <button
                        type="button"
                        key={index}
                        className={activePage === index + 1 ? "active-page" : ""}
                        aria-label={`Outbound page ${index + 1}`}
                        onClick={() => setPage(index + 1)}
                      >
                        {index + 1}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={activePage === pages}
                      aria-label="Next outbound page"
                      onClick={() => setPage(activePage + 1)}
                    >
                      ›
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {notice && <p role="status" className="form-notice">{notice}</p>}
          
        </main>
      </div>

      {issueShipment && (
        <OutboundIssueReview
          key={issueShipment.id}
          shipment={issueShipment}
          inventory={inventory}
          onResolve={(values) => onResolveIssue(issueShipment.id, values)}
          onClose={() => setIssueId(null)}
        />
      )}

      {created && (
        <dialog
          ref={successRef}
          className="dashboard-dialog outbound-success"
          aria-labelledby="outbound-created-title"
          onCancel={closeSuccess}
        >
          <div className="outbound-success-check">✓</div>
          <h2 id="outbound-created-title">Jadwal Outbound Dibuat</h2>
          <dl className="outbound-summary-rows outbound-info">
            <div>
              <dt>Outbound ID</dt>
              <dd>{created.id}</dd>
            </div>
            <div>
              <dt>Tujuan</dt>
              <dd>{created.destination}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd className="positive-text">Scheduled</dd>
            </div>
          </dl>
          <button type="button" className="inbound-primary" onClick={closeSuccess}>
            Lihat Daftar Outbound
          </button>
        </dialog>
      )}

      {detail && (
        <dialog
          ref={detailRef}
          className="dashboard-dialog outbound-detail"
          aria-labelledby="outbound-detail-title"
          onCancel={() => setDetailId(null)}
        >
          <h2 id="outbound-detail-title">
            {detail.id} · {detail.status}
          </h2>
          <dl className="outbound-summary-rows">
            {[
              ["Tipe", detail.type],
              ["Tujuan", detail.destination],
              ["Referensi / DO", detail.reference],
              ["Jadwal Kirim", `${outboundDate(detail.date)} · ${detail.time}`],
              ["Prioritas", detail.priority],
              ["Petugas Dok", detail.staff],
              ["Items / Unit", `${formatNumber(detail.items)} / ${formatNumber(detail.units)}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="inbound-form-actions">
            <button type="button" className="inbound-secondary" onClick={() => setDetailId(null)}>
              Tutup
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

export default Outbound;

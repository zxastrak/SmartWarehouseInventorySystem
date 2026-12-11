import { typeOf } from "../utils/productTypes.js";
import React, { useEffect, useRef, useState } from "react";
import { inboundDate } from "../data/inbound.js";
import { shipmentProducts } from "../data/receiving.js";
import InboundItemQrDialog from "./InboundItemQrDialog.jsx";
import InboundItemDetailModal from "./InboundItemDetailModal.jsx";
import {
  LAYOUT_API_BASE_URL,
  getLayoutAuthToken,
} from "../features/warehouse-layout/utils/layoutApi.js";
import { shiftsApi } from "../utils/api.js";
import "../styles/scheduled.css";
const eventTime = (value) => value ? new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Jakarta"
}).format(new Date(value)) : "";
function ScheduledShipment({ shipment, inventory, warehouseName, staffAccounts = [], onBack, onInspect, onMarkArrived, onEditSchedule, onUpdateItemStaff }) {
  const [modal, setModal] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [schedule, setSchedule] = useState({});
  const [inboundQrSku, setInboundQrSku] = useState(null);
  const [selectedDetailItem, setSelectedDetailItem] = useState(null);
  const [dockOptions, setDockOptions] = useState([]);
  const [activeShiftUserIds, setActiveShiftUserIds] = useState(null);
  const dialogRef = useRef(null);
  const submitting = useRef(false);
  const items = shipmentProducts(shipment, inventory);
  const total = items.reduce((sum, item) => sum + item.ordered, 0);
  const arrived = shipment.status === "Arrived";
  const isLate = (() => {
    if (!["Order", "Scheduled"].includes(shipment.status) || !shipment.date) return false;
    const timeStr = shipment.time ? String(shipment.time).slice(0, 5) : "23:59";
    const targetMs = new Date(`${shipment.date}T${timeStr}:00+07:00`).getTime();
    return Number.isFinite(targetMs) && Date.now() > targetMs;
  })();
  const baseArrivalWindow = shipment.time
    ? `${inboundDate(shipment.date)} \xB7 ${shipment.time}${shipment.endTime ? "\u2013" + shipment.endTime : ""}`
    : inboundDate(shipment.date);
  const arrivalWindow = isLate ? `${baseArrivalWindow} (Terlambat)` : baseArrivalWindow;
  useEffect(() => {
    if (modal && !dialogRef.current.open) dialogRef.current.showModal();
    else if (!modal && dialogRef.current.open) dialogRef.current.close();
  }, [modal]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = getLayoutAuthToken();
        const headers = {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Accept: "application/json",
        };
        const whRes = await fetch(`${LAYOUT_API_BASE_URL}/warehouse-layout/warehouses`, { headers });
        if (!whRes.ok) return;
        const whJson = await whRes.json().catch(() => ({}));
        const list = whJson.data || [];
        const matched = list.find((w) => w.name === warehouseName) || list[0];
        if (!matched?.id) return;
        const layoutRes = await fetch(`${LAYOUT_API_BASE_URL}/warehouse-layout/warehouses/${matched.id}/layout`, { headers });
        if (!layoutRes.ok) return;
        const layoutJson = await layoutRes.json().catch(() => ({}));
        const objects = layoutJson.data?.layout_objects || [];
        const docks = objects
          .filter((o) => String(o.object_type || "").toLowerCase().includes("dock"))
          .map((o) => {
            const raw = String(o.code || o.name || "").trim();
            const val = raw.toUpperCase();
            const label = o.code && o.name && o.code !== o.name ? `${o.code} · ${o.name}` : raw;
            return { value: val, label };
          })
          .filter((d) => d.value);
        if (!cancelled) setDockOptions(docks);
      } catch {
        // ignore dock fetch errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [warehouseName]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await shiftsApi.getAll();
        const rows = Array.isArray(res) ? res : (res?.data || []);
        const now = new Date();
        const pad = (n) => String(n).padStart(2, "0");
        const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const yest = new Date(now.getTime() - 86400000);
        const yestStr = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;
        const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

        const toLocalDateStr = (raw) => {
          if (!raw) return "";
          const str = String(raw);
          if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
          const dt = new Date(str);
          if (Number.isNaN(dt.getTime())) return str.slice(0, 10);
          return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
        };

        const ids = new Set();
        for (const s of rows) {
          const d = toLocalDateStr(s.shift_date);
          const st = String(s.start_time || "");
          const et = String(s.end_time || "");
          if (!d || !st || !et) continue;
          const isOvernight = et <= st;
          const active = !isOvernight
            ? d === todayStr && nowTime >= st && nowTime < et
            : (d === todayStr && nowTime >= st) || (d === yestStr && nowTime < et);
          if (active && s.user_id != null) {
            ids.add(Number(s.user_id));
          }
        }
        if (!cancelled) setActiveShiftUserIds(ids);
      } catch {
        // ignore shift fetch errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  function closeModal() {
    setModal(null);
    setError("");
  }
  function openArrival() {
    setConfirmed(false);
    setError("");
    setModal("arrival");
  }
  function confirmArrival() {
    if (submitting.current || confirmed) return;
    submitting.current = true;
    const result = onMarkArrived(shipment.id);
    if (result.error) setError(result.error);
    else setConfirmed(true);
    submitting.current = false;
  }
  function openEdit() {
    setSchedule({ date: shipment.date, time: shipment.time, endTime: shipment.endTime || "", dock: shipment.dock, staff: shipment.staff });
    setError("");
    setModal("edit");
  }
  function saveSchedule(event) {
    event.preventDefault();
    const result = onEditSchedule(shipment.id, schedule);
    if (result.error) setError(result.error);
    else closeModal();
  }
  function edit(key, value) {
    setSchedule((current) => ({ ...current, [key]: value }));
    setError("");
  }
  const timeline = [
    ["Arrival", arrived ? eventTime(shipment.arrivedAt) : `Scheduled · ${arrivalWindow}`, arrived],
    ["Inspection", arrived ? (['Review', 'Complete', 'Inspected', 'Received'].includes(shipment.status) ? "Completed by dock staff" : ['Inspect', 'Inspecting'].includes(shipment.status) ? "In progress by dock staff" : "Waiting for dock staff inspection") : "Starts after arrival confirmation", ['Review', 'Complete', 'Inspected', 'Received'].includes(shipment.status)],
    ["Review", ['Complete', 'Received'].includes(shipment.status) ? "Approved & received by manager" : ['Review', 'Inspected'].includes(shipment.status) ? "Ready for manager approval (ACC)" : "Waiting for inspection completion", ['Complete', 'Received'].includes(shipment.status)]
  ];
  return <div>
    <div
      className="scheduled-content"
      style={{
        paddingRight: selectedDetailItem !== null || inboundQrSku !== null ? 390 : 0,
        transition: "padding-right 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
    
    {/* 1. Delivery Timeline di sebelah atas Scheduled Information */}
    <section className="dashboard-card scheduled-timeline scheduled-timeline-top">
      <div className="scheduled-timeline-header">
        <div>
          <h2>Delivery Timeline</h2>
          <p className="scheduled-timeline-desc">Alur kedatangan dan tahapan operasional pengiriman di dok gudang.</p>
        </div>
      </div>
      <ol>
        {timeline.map(([label, caption, complete]) => (
          <li key={label} className={complete ? "scheduled-event-complete" : ""}>
            <span aria-hidden="true" />
            <div>
              <strong>{label}</strong>
            </div>
          </li>
        ))}
      </ol>
    </section>

    {/* 2. Scheduled Information Card */}
    <section className="dashboard-card scheduled-information">
      <div className="scheduled-heading"><h2>{shipment.id}</h2><span className={`inbound-status inbound-status-${shipment.status.toLowerCase()}`}>{shipment.status.toUpperCase()}</span></div>
      <dl>
        {[
          ["Purchase Order", shipment.po],
          ["Supplier", shipment.supplier],
          ["Expected arrival", arrivalWindow],
          [
            "Receiving dock",
            !arrived && onEditSchedule ? (
              <select
                aria-label="Receiving dock"
                value={String(shipment.dock || "").toUpperCase()}
                onChange={(e) =>
                  onEditSchedule(shipment.id, {
                    date: shipment.date,
                    time: shipment.time || "",
                    dock: e.target.value,
                    staff: shipment.staff || "Semua Staf Lapangan",
                  })
                }
                style={{
                  padding: "4px 8px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.9rem",
                  fontWeight: 600,
                  backgroundColor: "#ffffff",
                  color: "#191d17",
                  cursor: "pointer",
                }}
              >
                {shipment.dock && !dockOptions.some((d) => d.value === String(shipment.dock).toUpperCase()) && (
                  <option value={String(shipment.dock).toUpperCase()}>{shipment.dock}</option>
                )}
                {dockOptions.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            ) : (
              shipment.dock
            ),
          ],
          ["Assigned to", shipment.staff],
          ["Warehouse", warehouseName],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>

    {/* 3. Expected Items Card */}
    <section className="dashboard-card scheduled-items scheduled-items-full">
      <div className="scheduled-items-header-bar">
        <div>
          <h2>Expected Items</h2>
          <p>{items.length} products · {total} expected units</p>
        </div>
        <button
          type="button"
          className={inboundQrSku !== null ? "inbound-primary scheduled-items-batch-qr-btn" : "inbound-secondary scheduled-items-batch-qr-btn"}
          onClick={() => {
            setSelectedDetailItem(null);
            setInboundQrSku("");
          }}
          title="Buka dialog cetak label QR untuk semua barang pengiriman ini"
        >
          QR
        </button>
      </div>
      <div className="scheduled-table-wrap"><table><thead><tr><th>SKU</th><th>Nama Produk</th><th>Tipe Barang</th><th>Ordered</th><th>Staf Bertugas</th><th>Aksi</th></tr></thead><tbody>
        {items.length === 0 ? (
          <tr>
            <td colSpan={6} style={{ textAlign: "center", padding: "24px", color: "#737b6c" }}>
              Tidak ada item produk dalam pengiriman ini.
            </td>
          </tr>
        ) : (
          items.map((item) => {
            const itemStaff = item.assigned_staff || item.staff || shipment.staff || shipment.assigned_staff || 'Semua Staf Lapangan';
            return (
            <tr key={item.sku}>
              <td>
                <strong
                  style={{ fontFamily: 'monospace', color: '#191d17', cursor: 'pointer', textDecoration: 'underline dotted' }}
                  onClick={() => {
                    setInboundQrSku(null);
                    setSelectedDetailItem(item);
                  }}
                  title="Klik untuk melihat detail item"
                >
                  {item.sku}
                </strong>
              </td>
              <td>
                <strong
                  style={{ cursor: 'pointer', color: '#191d17' }}
                  onClick={() => {
                    setInboundQrSku(null);
                    setSelectedDetailItem(item);
                  }}
                  title="Klik untuk melihat detail item"
                >
                  {item.name}
                </strong>
              </td>
              <td>
                <span className="scheduled-unit-badge">{typeOf(item) || item.category || 'General'}</span>
              </td>
              <td>
                <strong>{item.ordered}</strong> <span className="scheduled-unit-text">{item.unit || "pcs"}</span>
              </td>
              <td>
                <select
                  value={itemStaff}
                  onChange={(e) => onUpdateItemStaff && onUpdateItemStaff(shipment.id, item.sku, e.target.value)}
                  className="inbound-item-staff-select"
                  title={`Tugaskan staf untuk ${item.name}`}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1.5px solid #d4dec3',
                    background: '#ffffff',
                    color: '#191d17',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    maxWidth: 160,
                  }}
                >
                  <option value="Semua Staf Lapangan">👥 Semua Staf</option>
                  {staffAccounts
                    .filter((acc) => !acc.suspended && (!activeShiftUserIds || activeShiftUserIds.has(Number(acc.id))) && !['staff', 'staf'].includes(String(acc.fullName || acc.name || '').trim().toLowerCase()))
                    .map((acc) => {
                      const name = acc.fullName || acc.name;
                      return (
                        <option key={acc.id || name} value={name}>
                          👤 {name}
                        </option>
                      );
                    })}
                  {itemStaff && itemStaff !== 'Semua Staf Lapangan' && !['staff', 'staf'].includes(itemStaff.toLowerCase()) && !staffAccounts.some((acc) => (acc.fullName || acc.name) === itemStaff) && (
                    <option value={itemStaff}>👤 {itemStaff}</option>
                  )}
                </select>
              </td>
              <td>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className={selectedDetailItem?.sku === item.sku ? "inbound-primary" : "inbound-secondary"}
                    style={{ padding: "4px 8px", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                    onClick={() => {
                    setInboundQrSku(null);
                    setSelectedDetailItem(item);
                  }}
                    title={`Lihat detail produk & lokasi rak ${item.sku}`}
                  >
                    <span>🔍 Detail</span>
                  </button>
                </div>
              </td>
            </tr>
          );})
        )}
      </tbody></table></div>
    </section>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", marginTop: "12px", flexWrap: "wrap" }}>
      <button className="dashboard-link scheduled-back" onClick={onBack}>‹ Back to Inbound</button>
      {arrived ? (
        <button className="inbound-primary" onClick={() => onInspect(shipment)}>Inspect Items</button>
      ) : (
        <button className="inbound-primary" onClick={openArrival}>Mark as Arrived</button>
      )}
    </div>
    <dialog ref={dialogRef} className="scheduled-dialog" style={modal === "arrival" ? { maxWidth: "400px", padding: "24px" } : undefined} aria-labelledby="scheduled-dialog-title" onCancel={(event) => {
    event.preventDefault();
    closeModal();
  }}>
      <button className="scheduled-close" aria-label="Close dialog" onClick={closeModal}>×</button>
      {modal === "arrival" && <>
        <h2 id="scheduled-dialog-title" style={{ fontSize: "20px", marginBottom: "14px" }}>{confirmed ? "Confirmed!" : "Mark as Arrived?"}</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "14px", marginBottom: "18px", fontSize: "13px" }}>
          <div><div style={{ fontSize: "11px", color: "#64748b", marginBottom: "2px" }}>Shipment</div><strong style={{ color: "#0f172a" }}>{shipment.id}</strong></div>
          <div><div style={{ fontSize: "11px", color: "#64748b", marginBottom: "2px" }}>Supplier</div><strong style={{ color: "#0f172a" }}>{shipment.supplier}</strong></div>
          <div><div style={{ fontSize: "11px", color: "#64748b", marginBottom: "2px" }}>Total</div><strong style={{ color: "#0f172a" }}>{total} unit</strong></div>
          <div><div style={{ fontSize: "11px", color: "#64748b", marginBottom: "2px" }}>Dock</div><strong style={{ color: "#0f172a" }}>{shipment.dock}</strong></div>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {confirmed ? (
          <div className="scheduled-dialog-actions">
            <button className="inbound-primary" onClick={() => onInspect(shipment)}>Inspect Items ›</button>
          </div>
        ) : (
          <div className="scheduled-dialog-actions">
            <button className="inbound-secondary" onClick={closeModal}>Cancel</button>
            <button className="inbound-primary" onClick={confirmArrival}>Confirm</button>
          </div>
        )}
      </>}
      {modal === "edit" && <form onSubmit={saveSchedule} noValidate>
        <h2 id="scheduled-dialog-title">Edit Schedule</h2><p className="scheduled-dialog-description">Update the delivery plan for {shipment.id}.</p>
        <div className="scheduled-edit-fields">
          <label>Expected arrival date<input type="date" value={schedule.date || ""} onChange={(event) => edit("date", event.target.value)} /></label>
          <label>Start time<input type="time" value={schedule.time || ""} onChange={(event) => edit("time", event.target.value)} /></label>
          <label>End time (optional)<input type="time" value={schedule.endTime || ""} onChange={(event) => edit("endTime", event.target.value)} /></label>
          <label>Receiving dock<input type="text" autoComplete="off" placeholder="Enter dock code, e.g. D-02" aria-label="Receiving dock" value={schedule.dock || ""} onChange={(event) => edit("dock", event.target.value)} /></label>
          <label>
            Assigned to
            <input
              type="text"
              list="staff-list-options"
              autoComplete="off"
              placeholder="Pilih atau masukkan nama staf"
              aria-label="Assigned to"
              value={schedule.staff || ""}
              onChange={(event) => edit("staff", event.target.value)}
            />
            <datalist id="staff-list-options">
              <option value="Semua Staf Lapangan" />
              {staffAccounts.map((s) => (
                <option key={s.id || s.name} value={s.fullName || s.name} />
              ))}
            </datalist>
          </label>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="scheduled-dialog-actions"><button type="button" className="inbound-secondary" onClick={closeModal}>Cancel</button><button className="inbound-primary" type="submit">Save Schedule</button></div>
      </form>}
    </dialog>

    {selectedDetailItem !== null && (
      <InboundItemDetailModal
        item={selectedDetailItem}
        inventory={inventory}
        shipment={shipment}
        onClose={() => setSelectedDetailItem(null)}
      />
    )}
    </div>
    {inboundQrSku !== null && (
      <InboundItemQrDialog
        shipment={{ ...shipment, products: items }}
        initialSku={inboundQrSku}
        onClose={() => setInboundQrSku(null)}
      />
    )}
  </div>;
}
export {
  ScheduledShipment as default
};

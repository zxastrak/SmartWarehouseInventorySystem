import React from "react";
import { typeOf } from "../utils/productTypes.js";
import { completedTime, formatProcessDuration } from "../utils/completedReceiving.js";
import { downloadDispatchNote } from "../utils/outboundFulfillment.js";
import "../styles/completedReceiving.css";
import "../styles/outboundFulfillment.css";

function CompletedOutbound({ shipment, inventory = [], onViewMovements, onBack }) {
  const dispatch = shipment.dispatch || null;
  const referenceLabel =
    shipment.type === "Customer order"
      ? "Sales Order"
      : shipment.type === "Warehouse transfer"
      ? "Transfer"
      : "Referensi";

  const startTime =
    shipment.arrivedAt ||
    shipment.arrived_at ||
    (shipment.date ? `${shipment.date} ${shipment.time || "09:00"}` : null);
  const workStart = shipment.startedAt || shipment.started_at || startTime;
  const workEnd = shipment.inspectionCompletedAt || shipment.inspection_completed_at;
  const endTime =
    dispatch?.dispatchedAt ||
    shipment.completedAt ||
    shipment.completed_at ||
    shipment.shipped_at ||
    workEnd;

  const workDuration = formatProcessDuration(workStart, workEnd);
  const processDuration = formatProcessDuration(startTime, endTime);

  const rawItems = Array.isArray(shipment.products) ? shipment.products : [];
  const items = rawItems.map((it) => {
    const ordered = Number(it.ordered_qty ?? it.quantity ?? 0);
    const shipped = Number(it.fulfilled_qty ?? it.shipped_qty ?? ordered);
    const damaged = Number(it.damaged_qty ?? 0);
    const invMatch = inventory.find(
      (p) =>
        (it.sku && p.sku === it.sku) ||
        (it.id != null && p.id === it.id)
    );
    const rack = it.rack || invMatch?.rack || "Staging Dok";
    return {
      sku: it.sku || invMatch?.sku || "-",
      name: it.name || invMatch?.name || "Produk",
      category: it.category || invMatch?.category,
      ordered,
      shipped,
      damaged,
      rack,
    };
  });

  const totalShipped =
    items.reduce((sum, it) => sum + it.shipped, 0) ||
    Number(dispatch?.units ?? shipment.units ?? 0);
  const totalIssues = items.reduce((sum, it) => sum + it.damaged, 0);
  const trackingNo = dispatch?.tracking || shipment.tracking_number || "-";
  const carrierName = dispatch?.carrier || shipment.carrier || "Ekspedisi Gudang";
  const staffName = shipment.inspector || shipment.staff || shipment.assigned_staff || "Staf Lapangan";

  return (
    <div className="completed-content">
      <div className="outbound-completed-actions" style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
        <button
          type="button"
          className="inbound-primary completed-download"
          style={{ margin: 0 }}
          onClick={() => downloadDispatchNote(shipment)}
        >
          Unduh Surat Jalan
        </button>
      </div>

      <section className="dashboard-card completed-information">
        <div className="completed-heading">
          <h2>{shipment.id}</h2>
          <span className="outbound-status status-shipped">SHIPPED</span>
        </div>
        <dl>
          <div>
            <dt>{referenceLabel} & Tujuan</dt>
            <dd>{shipment.reference || "-"} · {shipment.destination || "-"}</dd>
          </div>
          <div>
            <dt>Mulai (Jadwal / Tiba)</dt>
            <dd>{completedTime(startTime)}</dd>
          </div>
          <div>
            <dt>Mulai Dikerjakan Staf</dt>
            <dd>{workStart ? completedTime(workStart) : "-"}</dd>
          </div>
          <div>
            <dt>Selesai Staf</dt>
            <dd>{workEnd ? completedTime(workEnd) : "-"}</dd>
          </div>
          <div>
            <dt>Durasi Kerja Staf</dt>
            <dd className="positive-text">{workDuration}</dd>
          </div>
          <div>
            <dt>Selesai (ACC & Kirim)</dt>
            <dd>{endTime ? completedTime(endTime) : "-"}</dd>
          </div>
          <div>
            <dt>Durasi Total Pengiriman</dt>
            <dd className="positive-text">{processDuration}</dd>
          </div>
          <div>
            <dt>Dispatched by</dt>
            <dd>{staffName}</dd>
          </div>
        </dl>
      </section>

      {items.length > 0 ? (
        <>
          <div className="completed-grid">
            <section className="dashboard-card completed-items">
              <h2>Shipped Items</h2>
              <div className="completed-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {["Product", "Ordered", "Shipped", "Pengambilan Rak", "Ekspedisi / Resi"].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.sku}>
                        <td>
                          <strong>{item.name}</strong>
                          <small>Type: {typeOf(item, inventory)}</small>
                          <small style={{ color: "#2e5b32", fontWeight: 600 }}>{item.sku}</small>
                        </td>
                        <td>{item.ordered}</td>
                        <td className="critical-text">-{item.shipped}</td>
                        <td>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", maxWidth: 240, margin: "0 auto" }}>
                            {String(item.rack)
                              .split(",")
                              .map((r) => r.trim())
                              .filter(Boolean)
                              .map((r) => (
                                <span
                                  key={r}
                                  className="completed-rack-badge"
                                  style={{
                                    whiteSpace: "nowrap",
                                    background: "#f0fdf4",
                                    color: "#166534",
                                    border: "1px solid #86efac",
                                    padding: "3px 8px",
                                    borderRadius: 6,
                                    fontSize: 11,
                                    fontWeight: 700,
                                  }}
                                >
                                  {r}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td>{trackingNo}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan="2">Total shipped</th>
                      <td className="critical-text">
                        <strong>-{totalShipped} units</strong>
                      </td>
                      <td />
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <section className="dashboard-card completed-summary">
              <h2>Dispatch Summary</h2>
              <div className="completed-issues has-issues" style={{ background: "#fef2f2" }}>
                <span>Inventory decrease</span>
                <strong>-{totalShipped} units</strong>
              </div>
              <div className={`completed-issues${totalIssues ? " has-issues" : ""}`}>
                <span>Issues recorded</span>
                <strong>{totalIssues} units</strong>
              </div>
              <section>
                <h3>Alokasi Pengambilan Rak</h3>
                {items.map((item, idx) => (
                  <p key={`${item.sku}-${idx}`}>
                    <strong>{item.name}</strong>:{" "}
                    <span style={{ color: "#2e5b32", fontWeight: 600 }}>{item.rack}</span> · {item.shipped} unit dikirim
                  </p>
                ))}
              </section>
              <section>
                <h3>Ekspedisi & Resi</h3>
                <p><strong>{carrierName}</strong> · Resi: {trackingNo}</p>
              </section>
              <section>
                <h3>Dispatch notes</h3>
                <p>{shipment.notes ? shipment.notes : "Pengiriman selesai dan stok telah diperbarui."}</p>
              </section>
            </section>
          </div>

          <section className="completed-success">
            <span aria-hidden="true">✓</span>
            <div>
              <strong>Outbound completed</strong>
              <p>Stok gudang dan riwayat mutasi keluar berhasil diperbarui. Data ini bersifat read-only.</p>
              {onViewMovements && (
                <button type="button" className="dashboard-link" onClick={() => onViewMovements(shipment.id)}>
                  View stock movement ›
                </button>
              )}
            </div>
          </section>
        </>
      ) : (
        <section className="dashboard-card completed-unavailable">
          <h2>Detailed record unavailable</h2>
          <p>Pengiriman ini berstatus Shipped, namun rincian item tidak tersedia.</p>
        </section>
      )}

      <button type="button" className="dashboard-link completed-back" onClick={onBack}>
        ‹ Back to Outbound
      </button>
    </div>
  );
}

export default CompletedOutbound;

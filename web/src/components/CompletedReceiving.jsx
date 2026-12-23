import { typeOf } from "../utils/productTypes.js";
import React, { useState } from "react";
import { completedRecord, completedTime, formatProcessDuration, downloadReceivingReport } from "../utils/completedReceiving.js";
import "../styles/completedReceiving.css";
function CompletedReceiving({ shipment, inventory = [], movements, warehouseName, onBack, onViewMovements }) {
  const record = completedRecord(shipment, movements, inventory);
  const [notice, setNotice] = useState("");
  const startTime = shipment.arrived_at || shipment.arrivedAt || shipment.date;
  const endTime = record?.completedAt || shipment.completed_at || shipment.completedAt;
  const processDuration = formatProcessDuration(startTime, endTime);
  const workStart = shipment.startedAt || shipment.started_at;
  const workEnd = shipment.inspectionCompletedAt || shipment.inspection_completed_at;
  const workDuration = formatProcessDuration(workStart, workEnd);
  const issues = record ? record.summary.damaged + record.summary.rejected + record.summary.short : 0;
  function download() {
    try {
      downloadReceivingReport(shipment, record, warehouseName);
    } catch (error) {
      setNotice(error.message);
    }
  }
  return <div className="completed-content">
    <button className="inbound-primary completed-download" disabled={!record?.items.length} onClick={download}>Download Receiving Report</button>
    <section className="dashboard-card completed-information">
      <div className="completed-heading"><h2>{shipment.id}</h2><span className="inbound-status inbound-status-complete">COMPLETE</span></div>
      <dl>
        <div><dt>Purchase Order & Supplier</dt><dd>{shipment.po} · {shipment.supplier}</dd></div>
        <div><dt>Mulai (Tiba di Dok)</dt><dd>{completedTime(startTime)}</dd></div>
        <div><dt>Mulai Dikerjakan Staf</dt><dd>{workStart ? completedTime(workStart) : "-"}</dd></div>
        <div><dt>Selesai Staf</dt><dd>{workEnd ? completedTime(workEnd) : "-"}</dd></div>
        <div><dt>Durasi Kerja Staf</dt><dd className="positive-text">{workDuration}</dd></div>
        <div><dt>Selesai (ACC)</dt><dd>{completedTime(endTime)}</dd></div>
        <div><dt>Durasi Total Penerimaan</dt><dd className="positive-text">{processDuration}</dd></div>
        <div><dt>Received by</dt><dd>{record?.user || "Not recorded"}</dd></div>
      </dl>
    </section>
    {record && record.items.length > 0 ? <>
      <div className="completed-grid">
        <section className="dashboard-card completed-items"><h2>Received Items</h2>
          <div className="completed-table-wrap"><table><thead><tr>{["Product", "Received", "Accepted", "Penempatan Rak", "Stock change"].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{record.items.map((item) => <tr key={item.sku}>
            <td><strong>{item.name}</strong><small>Type: {typeOf(item, inventory)}</small><small style={{ color: '#2e5b32', fontWeight: 600 }}>{item.sku}</small></td><td>{item.received}</td><td className="positive-text">{item.accepted}</td><td><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', maxWidth: 240, margin: '0 auto' }}>{(item.rack || (inventory.find((it) => it.sku === item.sku)?.rack) || "Staging Dok").split(',').map((r) => r.trim()).filter(Boolean).map((r) => <span key={r} className="completed-rack-badge" style={{ whiteSpace: 'nowrap', background: '#f0fdf4', color: '#166534', border: '1px solid #86efac', padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700 }}>{r}</span>)}</div></td><td className="positive-text">{item.before == null || item.after == null ? "Not recorded" : `${item.before} \u2192 ${item.after}`}</td>
          </tr>)}</tbody><tfoot><tr><th colSpan="2">Total received</th><td className="positive-text"><strong>{record.summary.received} units</strong></td><td /><td /></tr></tfoot></table></div>
        </section>
        <section className="dashboard-card completed-summary"><h2>Receiving Summary</h2><div className="completed-increase"><span>Inventory increase</span><strong>+{record.summary.accepted} units</strong></div><div className={`completed-issues${issues ? " has-issues" : ""}`}><span>Issues recorded</span><strong>{issues} units</strong>{issues > 0 && <p>{record.summary.damaged} damaged · {record.summary.rejected} rejected · {record.summary.short} missing</p>}</div><section><h3>Alokasi Penempatan Rak</h3>{record.items.map((value, index) => <p key={index}><strong>{value.name}</strong>: <span style={{ color: '#2e5b32', fontWeight: 600 }}>{value.rack || "Staging Dok"}</span> · {value.accepted} unit diterima</p>)}</section>{record.dispositions.length > 0 && <section><h3>Excluded stock</h3>{record.dispositions.map((value, index) => <p key={index}>{value.name}: {value.quantity} · {value.kind} · {value.location}{value.replacementRequested ? " \xB7 Replacement requested" : ""}</p>)}</section>}{record.resolution && <section><h3>Issue resolution</h3><p>{record.resolution.title} · {record.resolution.reference}</p><p>{record.resolution.notificationStatus}</p></section>}<section><h3>Inspection notes</h3>{record.notes ? record.notes.split("\n").map((line, index) => <p key={index}>{line}</p>) : <p>No inspection notes recorded.</p>}{record.evidence.length > 0 && <p>{record.evidence.length} supporting files recorded</p>}{record.poStatus === "Partially Received" && <p>PO remains partially received.</p>}</section></section>
      </div>
      <section className="completed-success"><span aria-hidden="true">✓</span><div><strong>Receiving completed</strong><p>Inventory and stock movement records were updated successfully. This record is read-only.</p><button className="dashboard-link" onClick={() => onViewMovements(shipment.id)}>View stock movement ›</button></div></section>
    </> : <section className="dashboard-card completed-unavailable"><h2>Detailed record unavailable</h2><p>This sample shipment is marked Received, but its item-level history has not been provided. Complete a receiving flow to create a detailed record.</p></section>}
    {notice && <p className="form-notice" role="status">{notice}</p>}
    <button className="dashboard-link completed-back" onClick={onBack}>‹ Back to Inbound</button>
  </div>;
}
export {
  CompletedReceiving as default
};

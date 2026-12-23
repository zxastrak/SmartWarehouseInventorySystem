import { typeOf } from "../utils/productTypes.js";
import React, { useRef, useState } from "react";
import { poTotal, poMoney, poDate, poToday } from "../utils/purchaseOrders.js";
import { poReceivingTotals, poReceiptDraft, poReceiptDate } from "../utils/purchaseOrderReceiving.js";
import { downloadPoPdf, purchaseOrderPdf } from "../utils/purchaseOrderPdf.js";
import { rackMatches } from "../data/receiving.js";
import "../styles/purchaseOrderFlow.css";
const poFlowTitles = { pdf: "Download PO", track: "Track Purchase Orders", receive: "Receive Goods", partial: "Partially Received Order", overdue: "Review Overdue Order", completed: "Purchase Order Completed" };
function PurchaseOrderFlow({ order, stage, onStage, inventory, racks, shipments, manager, onReceive, onRevise, onBack, onOpenInbound, onMovements, suppliers = [] }) {
  const [draft, setDraft] = useState(() => poReceiptDraft(order)), [error, setError] = useState(""), [revision, setRevision] = useState(false), [values, setValues] = useState({ expected: "", carrier: "", tracking: "", notes: "", inTransit: false });
  const locked = useRef(false), totals = poReceivingTotals(order), latest = order.receipts?.at(-1), linked = shipments.find((row) => row.po === order.id && !row.receivingCompleted && row.status !== "Received"), user = manager?.fullName || manager?.name || "Manager";
  const lateDays = Math.max(0, Math.floor((/* @__PURE__ */ new Date(poToday() + "T00:00:00Z") - /* @__PURE__ */ new Date(order.expected + "T00:00:00Z")) / 864e5));
  const orderSupplier = (suppliers || []).find((s) => s.name?.toLowerCase().trim() === order?.supplier?.toLowerCase().trim());
  function changeStage(next) {
    setError("");
    onStage(next);
    window.scrollTo(0, 0);
  }
  function receive() {
    onOpenInbound?.(order.id);
  }
  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setError("");
    try {
      const result = await onReceive(draft);
      if (result?.error) {
        setError(result.error);
        return;
      }
      changeStage(result?.order?.status === "Received" ? "completed" : "partial");
    } catch (err) {
      setError(err.message || "Gagal memproses penerimaan PO");
    } finally {
      locked.current = false;
    }
  }
  async function revise(event) {
    event.preventDefault();
    try {
      const result = await onRevise(values);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setRevision(false);
      changeStage("track");
    } catch (err) {
      setError(err.message || "Gagal memperbarui rencana pengiriman PO");
    }
  }
  function field(sku, key, value) {
    if (key === "racks") value = value.toUpperCase().replace(/\s/g, "");
    setDraft((current) => ({ ...current, [key]: { ...current[key], [sku]: value } }));
    setError("");
  }
  const progress = <section className="po-delivery-progress"><h2>Delivery Progress</h2><ol>{["Approved", "Sent", "In Transit", "Received"].map((label, i) => <li className={i <= (order.status === "Received" ? 3 : order.status === "In Transit" || order.status === "Partially Received" ? 2 : 0) ? "reached" : ""} key={label}><span /><strong>{label}</strong></li>)}</ol></section>;
  const orderedItems = <section className="po-items"><h2>Ordered Items</h2><div className="inventory-table-wrap"><table><thead><tr>{["Product", "Ordered", "Received", "Remaining"].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{(order.products || []).map((item) => <tr key={item.code}><td><strong>{item.name}</strong><small>Type: {typeOf(item)}</small><small>{item.code}</small></td><td>{item.quantity}</td><td>{item.received == null ? "Not recorded" : item.received}</td><td>{item.received == null ? "Not recorded" : item.quantity - item.received}</td></tr>)}</tbody></table></div><dl className="po-total"><div><dt>Order total</dt><dd>{poMoney(poTotal(order), order.currency)}</dd></div></dl></section>;
  const receiveButton = linked ? <><p>Receiving is managed by {linked.id}.</p><button className="inbound-primary" onClick={() => onOpenInbound(order.id)}>Buka di Inbound Dok</button></> : <button className="inbound-primary" disabled={order.receiptQuantitiesUnknown || !["In Transit", "Partially Received"].includes(order.status)} onClick={() => onOpenInbound(order.id)}>Proses Penerimaan di Inbound Dok</button>;
  if (stage === "pdf") return <section className="dashboard-card po-pdf-container"><div className="po-pdf-toolbar"><button className="dashboard-link" onClick={() => changeStage("details")}>‹ Back to PO Detail</button><span>PDF · {new TextDecoder().decode(purchaseOrderPdf(order)).match(/\/Type \/Page\b/g)?.length || 1} page(s)</span><button className="inbound-secondary" onClick={() => window.print()}>Print</button><button className="inbound-primary" onClick={() => downloadPoPdf(order)}>Download</button></div><article className="po-paper"><header><h2>PURCHASE ORDER</h2><p>{order.id}</p></header><div className="po-paper-info"><section><small>SUPPLIER</small><strong>{order.supplier}</strong></section><section><small>REKENING BANK</small><strong>{orderSupplier?.bank_name ? `${orderSupplier.bank_name} - ${orderSupplier.bank_account}${orderSupplier.bank_holder ? ` (a.n. ${orderSupplier.bank_holder})` : ""}` : "-"}</strong></section><section><small>DELIVER TO</small><strong>{order.deliverTo || "Main Warehouse"}</strong></section><section><small>ORDER DATE</small><strong>{poDate(order.created)}</strong></section><section><small>EXPECTED DELIVERY</small><strong>{poDate(order.expected)}{order.expectedTime ? ` · ${order.expectedTime} WIB` : ""}</strong></section><section><small>PAYMENT</small><strong>{order.terms || "Not recorded"}</strong></section></div><div className="inventory-table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Subtotal</th></tr></thead><tbody>{(order.products || []).map((item) => <tr key={item.code}><td>{item.name} · {item.code}<small>Type: {typeOf(item)}</small></td><td>{item.quantity}</td><td>{item.unitPrice == null ? "Not provided" : poMoney(item.unitPrice, order.currency)}</td><td>{item.unitPrice == null ? "Not provided" : poMoney(item.quantity * item.unitPrice, order.currency)}</td></tr>)}</tbody></table></div><dl className="po-total"><div><dt>TOTAL</dt><dd>{poMoney(poTotal(order), order.currency)}</dd></div></dl><footer><strong>APPROVED PURCHASE ORDER</strong><p>{order.decision?.user || "Warehouse Manager"} · {poDate(order.approved)}</p><small>Frontend demo · {order.sampleItems ? "Item price breakdown uses sample data." : "Order data from this frontend record."}</small></footer></article></section>;
  if (stage === "receive") return <section className="dashboard-card po-receive"><h2>Penerimaan Barang via Inbound Dok</h2><p className="po-muted">Sesuai SOP operasional SUSUNO, pemeriksaan kuantitas fisik dan scan barcode unit wajib dilakukan oleh staf dok di modul Inbound sebelum Manager memberikan ACC.</p><div className="po-receive-order"><strong>{order.id}</strong><span>Outstanding {totals.remaining} units · Expected {poDate(order.expected)}{order.expectedTime ? ` · ${order.expectedTime} WIB` : ""}</span></div><div className="inbound-form-actions">{receiveButton}<button className="inbound-secondary" onClick={() => changeStage(order.status === "Partially Received" ? "partial" : "track")}>Kembali</button></div></section>;
  return <section className="dashboard-card po-details"><button className="dashboard-link po-back" onClick={onBack}>‹ Back to Purchase Orders</button><div className="po-detail-title"><h2>{order.id}</h2><span className={"po-status status-" + order.status.toLowerCase().replaceAll(" ", "-")}>{order.status}</span><p>{stage === "overdue" ? `Expected ${poDate(order.expected)} \xB7 ${lateDays} days late` : latest ? `Last receipt ${poDate(latest.receivedDate || poReceiptDate(latest.date))}` : `Expected ${poDate(order.expected)}`}</p></div>
 {stage === "track" ? <>{progress}<div className="po-detail-grid"><section className="po-info"><h2>Shipping Information</h2><dl>{[["Supplier", order.supplier], ["Tracking number", order.delivery?.tracking || "Not available"], ["Expected arrival", `${poDate(order.expected)}${order.expectedTime ? ` · ${order.expectedTime} WIB` : ""}`], ["Carrier", order.delivery?.carrier || "Not recorded"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{order.delivery?.isDemo && <p className="po-muted">Tracking is sample metadata from the design, not a live carrier feed.</p>}{order.deliveryRevision && <p className="po-muted">Revised by {order.deliveryRevision.user}: {order.deliveryRevision.notes}</p>}</section><aside className="po-info po-flow-next"><h2>Next Action</h2><p className="po-muted">Record delivered goods after checking their condition.</p>{receiveButton}{order.status === "Approved" && <button className="inbound-secondary" onClick={() => onOpenInbound(order.id)}>Open Inbound</button>}</aside></div>{orderedItems}</> : stage === "partial" ? <><section className="po-partial-progress"><h2>Receiving Progress</h2>{order.receiptQuantitiesUnknown ? <p>Earlier receipt quantities are not provided for this sample. Receiving is paused until its history is known.</p> : <><div><progress value={totals.received} max={totals.required} /><strong>{totals.received} / {totals.required} units</strong></div><p>{totals.received} accepted · {totals.remaining} remaining · {totals.percent.toFixed(1)}% complete</p></>}</section><div className="po-detail-grid">{orderedItems}<aside className="po-info po-receipt-history"><h2>Receipt History</h2>{order.receipts?.map((receipt) => <section key={receipt.id}><strong>{receipt.units} accepted units{receipt.isHistorical ? " (historical demo)" : ""}</strong><p>{poDate(receipt.receivedDate || poReceiptDate(receipt.date))} · {receipt.user}</p>{receipt.notes && <small>{receipt.notes}</small>}{receipt.shipmentId && <button className="dashboard-link" onClick={() => onMovements(receipt.shipmentId)}>View stock movements</button>}</section>)}{!order.receipts?.length && <p className="po-muted">Receipt history is not provided.</p>}{receiveButton}</aside></div></> : stage === "overdue" ? <><section className="po-late-warning"><span>!</span><div><h2>Delivery is overdue</h2><p>Update the expected arrival using the supplier's confirmed delivery plan.</p></div><strong>{lateDays} days late</strong></section><div className="po-detail-grid"><section className="po-info"><h2>Order Information</h2><dl>{[["Supplier", order.supplier], ["Original expected date", poDate(order.originalExpected || order.expected)], ["Products", (order.products || []).map((item) => item.name).join(", ")], ["Outstanding units", totals.remaining], ["Order total", poMoney(poTotal(order), order.currency)], ["Last supplier update", order.notes || "Not recorded"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section><aside className="po-info po-flow-next"><h2>Resolution</h2><p>Update delivery plan</p><p className="po-muted">Supplier contact: Not recorded</p><p className="po-muted">Current tracking: {order.delivery?.tracking || "Not available"}</p>{!revision ? <button className="inbound-primary" onClick={() => setRevision(true)}>Update Delivery</button> : <form className="po-revision-form" onSubmit={revise}><label>Revised arrival<input type="date" aria-label="Revised PO arrival" min={poToday()} value={values.expected} onChange={(e) => setValues({ ...values, expected: e.target.value })} /></label><label>Carrier<input aria-label="Revised PO carrier" value={values.carrier} placeholder="Enter carrier" onChange={(e) => setValues({ ...values, carrier: e.target.value })} /></label><label>Tracking number<input aria-label="Revised PO tracking" value={values.tracking} placeholder="Optional tracking number" onChange={(e) => setValues({ ...values, tracking: e.target.value })} /></label><label>Supplier update<textarea aria-label="Revised PO notes" value={values.notes} placeholder="Enter confirmed update..." onChange={(e) => setValues({ ...values, notes: e.target.value })} /></label><label className="po-revision-check"><input type="checkbox" checked={values.inTransit} onChange={(e) => setValues({ ...values, inTransit: e.target.checked })} />Supplier confirmed shipment is in transit.</label><button className="inbound-primary" type="submit">Save Delivery Plan</button></form>}</aside></div></> : <><section className="po-complete-banner"><h2>✓ Order received completely</h2><p>{totals.received} / {totals.required} units accepted · {order.supplier}</p>{progress}</section><div className="po-detail-grid"><section className="po-info"><h2>Final Receipt Summary</h2><dl>{[["Supplier", order.supplier], ["Products", (order.products || []).map((item) => item.name).join(", ")], ["Total units", totals.received], ["Receipt date", latest?.receivedDate || "Not recorded"], ["Received by", latest?.user || "Not recorded"], ["Receipt reference", latest?.shipmentId || "Not recorded"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section><aside className="po-info"><h2>Inventory Update</h2>{latest?.stockChanges.map((row) => <div className="po-stock-snapshot" key={row.sku}><strong>{row.name}</strong><small>Type: {typeOf(row)}</small><span>Accepted +{row.accepted} · {row.before} → {row.after}</span></div>)}{latest?.shipmentId && <button className="inbound-primary" onClick={() => onMovements(latest.shipmentId)}>View Stock Movements</button>}</aside></div></>}
 {error && <p role="alert" className="field-error">{error}</p>}{order.sampleItems && <p className="po-muted">Item price breakdown uses sample values matching the order total.</p>}
 </section>;
}
export {
  PurchaseOrderFlow as default,
  poFlowTitles
};


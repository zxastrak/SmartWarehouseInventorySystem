import { typeOf } from "../utils/productTypes.js";
import React from "react";
import { downloadDispatchNote } from "../utils/outboundFulfillment.js";
import "../styles/outboundFulfillment.css";
function CompletedOutbound({ shipment, onDetails, onBack, withHeading = true }) {
  const dispatch = shipment.dispatch, historical = Boolean(dispatch?.isHistoricalSample);
  const referenceLabel = shipment.type === "Customer order" ? "Sales Order" : shipment.type === "Warehouse transfer" ? "Transfer" : "Referensi";
  const driverPlate = [dispatch?.driver, dispatch?.plate].filter((v) => v && v !== "-").join(" · ");
  return (
    <>
      {withHeading && (
        <div className="fulfillment-heading">
          <div>
            <p>OUTBOUND / TERKIRIM</p>
            <h1>Pengeluaran Barang Selesai</h1>
            <p className="inbound-description">Pesanan outbound telah di-ACC dan dikirim.</p>
          </div>
        </div>
      )}
      <section className="dashboard-card fulfillment-completed">
        <div className="outbound-success-check">✓</div>
        <h2>Pesanan Berhasil Dikirim</h2>
        <p>{shipment.id} sedang dalam pengiriman ke {shipment.destination}.</p>
        <div className="fulfillment-completed-summary">
          <dl className="outbound-review-summary">
            {[
              ["ID Outbound", shipment.id],
              [referenceLabel, shipment.reference || "-"],
              ["Status", shipment.status],
              ["No. Resi", dispatch?.tracking || "-"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={label === "Status" ? "positive-text" : ""}>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="fulfillment-carrier">
            <span>Armada / Ekspedisi</span>
            <strong>{dispatch?.carrier || "Ekspedisi Gudang"}</strong>
            {driverPlate && (
              <>
                <span>Supir / Kendaraan</span>
                <strong>{driverPlate}</strong>
              </>
            )}
          </div>
          <p>
            {historical
              ? `${dispatch.units} unit dikirim · Data historis`
              : `${dispatch?.units || 0} unit dipotong dari stok master · Mutasi OUT tercatat`}
          </p>
        </div>
        <div className="inbound-form-actions">
          <button className="inbound-secondary" onClick={onDetails}>Lihat Detail</button>
          <button className="inbound-secondary" disabled={!dispatch} onClick={() => downloadDispatchNote(shipment)}>
            Unduh Surat Jalan
          </button>
          <button className="inbound-primary" onClick={onBack}>Kembali ke Outbound</button>
        </div>
      </section>
    </>
  );
}
export {
  CompletedOutbound as default
};

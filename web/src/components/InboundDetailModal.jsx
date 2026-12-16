import React, { useEffect, useState } from "react";
import { inboundApi } from "../utils/api.js";
import { formatNumber } from "../utils/formatters.js";
import { formatProcessDuration } from "../utils/completedReceiving.js";
import QrCodeBadge from "./QrCodeBadge.jsx";

function formatDateTime(val) {
  if (!val) return "-";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(d);
}

function parseBarcodes(raw) {
  if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(Boolean).map(String);
    } catch {
      return raw.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function statusClass(status = "") {
  const s = String(status).toLowerCase();
  if (s === "complete" || s === "completed" || s === "received") return "inb-status-success";
  if (s === "inspected" || s === "arrived") return "inb-status-info";
  if (s === "issue" || s === "rejected") return "inb-status-issue";
  return "inb-status-scheduled";
}

function parseAllocations(item) {
  const raw = item.rack_allocations || item.allocations;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((a) => `${a.rack_code || a.rack || "-"} (${formatNumber(a.quantity || a.qty || 0)})`).join(", ");
  }
  if (typeof raw === "string" && raw.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((a) => `${a.rack_code || a.rack || "-"} (${formatNumber(a.quantity || a.qty || 0)})`).join(", ");
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return item.rack_location || item.rack || "-";
}

export default function InboundDetailModal({ inboundNumber, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!inboundNumber) return;
    let active = true;
    setLoading(true);
    setError("");
    inboundApi
      .getById(inboundNumber)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || "Gagal memuat detail inbound.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inboundNumber]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!inboundNumber) return null;

  const items = Array.isArray(data?.items) ? data.items : [];

  return (
    <div
      className="inb-detail-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail Inbound ${inboundNumber}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="inb-detail-modal">
        <div className="inb-detail-header">
          <div>
            <span className="inb-detail-eyebrow">Detail Inbound</span>
            <h3>{data?.inbound_number || inboundNumber}</h3>
          </div>
          <div className="inb-detail-header-actions">
            {data?.status && (
              <span className={`inb-detail-badge ${statusClass(data.status)}`}>
                {data.status}
              </span>
            )}
            <button
              type="button"
              className="inb-detail-close"
              aria-label="Tutup detail inbound"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <div className="inb-detail-body">
          {loading ? (
            <p className="inb-detail-state">Memuat detail inbound...</p>
          ) : error ? (
            <p className="inb-detail-state inb-detail-error" role="alert">
              {error}
            </p>
          ) : !data ? (
            <p className="inb-detail-state">Data inbound tidak ditemukan.</p>
          ) : (
            <>
              <div className="inb-detail-grid">
                <div>
                  <span>Supplier</span>
                  <strong>{data.supplier_name || data.supplier_name_from_db || "-"}</strong>
                </div>
                <div>
                  <span>Dok / Gate</span>
                  <strong>{data.dock || "-"}</strong>
                </div>
                <div>
                  <span>No. PO</span>
                  <strong>{data.po_number || data.po_number_from_db || "-"}</strong>
                </div>
                <div>
                  <span>Jadwal</span>
                  <strong>
                    {[data.scheduled_date?.slice(0, 10), data.scheduled_time].filter(Boolean).join(" ") || "-"}
                  </strong>
                </div>
                <div>
                  <span>Tanggal &amp; Jam Tiba</span>
                  <strong>{formatDateTime(data.arrived_at)}</strong>
                </div>
                <div>
                  <span>Mulai Dikerjakan</span>
                  <strong>{formatDateTime(data.started_at)}</strong>
                </div>
                <div>
                  <span>Selesai Staf</span>
                  <strong>{formatDateTime(data.inspection_completed_at || data.completed_at)}</strong>
                </div>
                <div>
                  <span>Durasi Kerja</span>
                  <strong>{formatProcessDuration(data.started_at, data.inspection_completed_at || data.completed_at)}</strong>
                </div>
                <div>
                  <span>Staf</span>
                  <strong>{data.assigned_staff || data.inspected_by || "-"}</strong>
                </div>
                <div>
                  <span>Total Unit</span>
                  <strong>{formatNumber(items.reduce((s, it) => s + Number(it.accepted_qty ?? it.received_quantity ?? it.ordered_qty ?? 0), 0))}</strong>
                </div>
              </div>

              {data.notes && (
                <div className="inb-detail-notes">
                  <span>Catatan</span>
                  <p>{data.notes}</p>
                </div>
              )}

              <div className="inb-detail-items-wrap">
                <h4>Daftar Barang ({items.length})</h4>
                {items.length === 0 ? (
                  <p className="inb-detail-state">Tidak ada rincian item.</p>
                ) : (
                  <div className="inb-detail-table-scroll">
                    <table className="inb-detail-table">
                      <thead>
                        <tr>
                          <th>Produk</th>
                          <th>Dipesan</th>
                          <th>Diterima</th>
                          <th>Rusak</th>
                          <th>Rak</th>
                          <th>Kode QR / Barcode</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it, idx) => {
                          const codes = parseBarcodes(it.barcodes);
                          return (
                          <tr key={it.id || it.sku || idx}>
                            <td>
                              <strong>{it.product_name || it.name || "-"}</strong>
                              <div className="inb-detail-sku">{it.product_sku || it.sku || "-"}</div>
                            </td>
                            <td>{formatNumber(it.ordered_qty ?? it.expected_quantity ?? it.quantity ?? 0)}</td>
                            <td>{formatNumber(it.accepted_qty ?? it.received_quantity ?? 0)}</td>
                            <td>{formatNumber(it.damaged_qty ?? 0)}</td>
                            <td>{parseAllocations(it)}</td>
                            <td>
                              {codes.length > 0 ? (
                                <div className="inb-detail-qr-list">
                                  {codes.map((code, cIdx) => (
                                    <QrCodeBadge key={`${code}-${cIdx}`} code={code} size={52} />
                                  ))}
                                </div>
                              ) : (
                                <span className="inb-detail-sku">-</span>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

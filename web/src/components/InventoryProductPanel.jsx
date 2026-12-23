import { normaliseType, cleanText, typeOf } from "../utils/productTypes.js";
import { formatNumber, formatCurrency } from "../utils/formatters.js";
import React, { useEffect, useRef, useState } from "react";
import Icon from "./DashboardIcon.jsx";
import ImageCropModal from "./ImageCropModal.jsx";
import InboundDetailModal from "./InboundDetailModal.jsx";
import QrCodeBadge from "./QrCodeBadge.jsx";
import { inboundApi, outboundApi } from "../utils/api.js";
import { categories, stockStatus, movementTypes } from "../data/inventory.js";

function formatBatchDateTime(val) {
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

function parseBatchBarcodes(raw) {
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

function extractInboundNumber(row) {
  const candidates = [row?.reference, row?.reason];
  for (const text of candidates) {
    const match = String(text || "").match(/\b((?:SIM-)?INB-[\w-]+)\b/i);
    if (match) return match[1].toUpperCase();
  }
  return null;
}
function EditProduct({ product, onSave, onCancel }) {
  const [draft, setDraft] = useState({
    ...product,
    price: product.price ?? "",
    cost_price: product.cost_price ?? "",
    reason: "",
    image_url: product.image_url || "",
    barcode: product.barcode || ('899' + String(product.id || '1').padStart(9, '0')),
  }), [error, setError] = useState("");
  const [cropSrc, setCropSrc] = useState("");
  const fileInputRef = useRef(null);
  function change(e) {
    const { name, value } = e.target;
    setDraft((current) => ({ ...current, [name]: value }));
    setError("");
  }
  function handleImageFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError("File harus berupa gambar (JPG, PNG, WebP).");
      return;
    }
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setCropSrc(String(uploadEvent.target.result || ""));
    };
    reader.readAsDataURL(file);
  }
  function save(e) {
    e.preventDefault();
    const current = Number(draft.current), reorder = Number(draft.reorder);
    const price = draft.price === "" || draft.price === null || draft.price === undefined ? 0 : Number(draft.price);
    const cost_price = draft.cost_price === "" || draft.cost_price === null || draft.cost_price === undefined ? 0 : Number(draft.cost_price);
    if (!draft.name.trim() || !draft.rack.trim() || !draft.supplier.trim() || !draft.category.trim()) {
      setError("Product name, product type, rack and supplier are required.");
      return;
    }
    if (draft.current === "" || draft.reorder === "" || !Number.isSafeInteger(current) || !Number.isSafeInteger(reorder) || current < 0 || reorder < 1) {
      setError("Stock must be a nonnegative whole number; reorder level must be a positive whole number.");
      return;
    }
    if (!/^\d{8,14}$/.test(draft.barcode)) {
      setError("Code must contain 8\u201314 digits.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError("Harga jual harus berupa angka 0 atau lebih.");
      return;
    }
    if (!Number.isFinite(cost_price) || cost_price < 0) {
      setError("Harga beli harus berupa angka 0 atau lebih.");
      return;
    }
    if (current !== product.current && !draft.reason.trim()) {
      setError("Add an adjustment reason when changing current stock.");
      return;
    }
    onSave({ ...draft, category: normaliseType(draft.category), name: draft.name.trim(), rack: draft.rack.trim(), supplier: draft.supplier.trim(), image_url: draft.image_url || null, current, reorder, price, cost_price });
  }
  return <><h2>Edit Product</h2><p className="inventory-muted">Update product information and stock rules.</p><hr /><form className="inventory-edit" onSubmit={save} noValidate><h3>Product Information</h3><label>Product name<input name="name" value={draft.name} disabled maxLength={100} /></label><div className="panel-two"><label>SKU code<input value={draft.sku} disabled /></label><label>Product type<input type="text" autoComplete="off" placeholder="Enter product type, e.g. Electronics" name="category" value={draft.category} disabled /></label></div><div className="inventory-image-edit-section"><h4>Foto Produk</h4><div className="inventory-image-edit-wrap"><div className="inventory-image-preview-box">{draft.image_url ? <img src={draft.image_url} alt="Preview" className="inventory-image-preview-img" /> : <div className="inventory-image-preview-placeholder"><Icon name="box" size={28} /><span>Belum ada foto</span></div>}</div><div className="inventory-image-inputs"><input type="file" ref={fileInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleImageFile} /><button type="button" className="inventory-upload-btn" onClick={() => fileInputRef.current?.click()}>Pilih Foto dari Perangkat</button><div className="inventory-url-input-wrap"><input name="image_url" type="url" placeholder="Atau tautan URL foto (https://...)" value={draft.image_url || ""} onChange={change} /></div>{draft.image_url && <button type="button" className="inventory-clear-photo" onClick={() => setDraft((cur) => ({ ...cur, image_url: "" }))}>✕ Hapus Foto</button>}</div></div></div><div className="panel-two"><label>Harga Beli (Rp)<input name="cost_price" type="number" min="0" step="1" value={draft.cost_price} onChange={change} placeholder="0" /></label><label>Harga Jual (Rp)<input name="price" type="number" min="0" step="1" value={draft.price} onChange={change} placeholder="0" /></label></div><label>Supplier<input name="supplier" value={draft.supplier} onChange={change} maxLength={80} /></label>{error && <p className="field-error" role="alert">{error}</p>}<button type="submit" className="continue-button">Save Changes</button><button type="button" className="back-button panel-button" onClick={onCancel}>Cancel</button></form>
  <ImageCropModal
    src={cropSrc}
    aspectRatio={1}
    allowAspectSwitch
    onCancel={() => setCropSrc("")}
    onConfirm={(croppedUrl) => {
      setDraft((cur) => ({ ...cur, image_url: croppedUrl }));
      setCropSrc("");
    }}
  />
  </>;
}
function InlinePriceAction({ label, title, iconName, value, errorText, onSubmitPrice }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(value ?? 0));
  const [err, setErr] = useState("");

  if (!editing) {
    return (
      <button
        type="button"
        className="panel-action-btn panel-action-primary"
        onClick={() => {
          setVal(String(value ?? 0));
          setErr("");
          setEditing(true);
        }}
        title={title}
      >
        <span className="action-btn-icon"><Icon name={iconName} size={16} /></span>
        <span className="action-btn-text">
          <strong>{label}</strong>
          <small>Harga saat ini: {formatCurrency(Number(value) || 0)}</small>
        </span>
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0) {
          setErr(errorText);
          return;
        }
        onSubmitPrice(Math.round(num));
        setEditing(false);
      }}
      style={{ padding: "12px", borderRadius: 10, border: "1px solid #dfe4d9", background: "#ffffff", display: "flex", flexDirection: "column", gap: 8 }}
    >
      <strong style={{ fontSize: 13, color: "#191d17" }}>{label} (Rp)</strong>
      <input
        type="number"
        min="0"
        step="1"
        autoFocus
        value={val}
        onChange={(e) => {
          setVal(e.target.value);
          setErr("");
        }}
        style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, boxSizing: "border-box" }}
      />
      {err && <small className="field-error" style={{ margin: 0 }}>{err}</small>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="inbound-secondary" style={{ height: 32, padding: "0 12px", fontSize: 12 }} onClick={() => setEditing(false)}>Batal</button>
        <button type="submit" className="inbound-primary" style={{ height: 32, padding: "0 14px", fontSize: 12 }}>Simpan</button>
      </div>
    </form>
  );
}

function InventoryProductPanel({ product, mode, onMode, onClose, onSave, movements, onReport, onExport, onOpenSafetyStock, onOpenRackQr, onViewIn3D }) {
  const [tab, setTab] = useState("Overview"), [query, setQuery] = useState(""), [type, setType] = useState("All movements");
  const [expandedRowId, setExpandedRowId] = useState(null);
  const [selectedInbound, setSelectedInbound] = useState(null);
  const [batches, setBatches] = useState([]);
  const [outboundBatches, setOutboundBatches] = useState([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesError, setBatchesError] = useState("");
  const [batchesLoadedForSku, setBatchesLoadedForSku] = useState("");

  useEffect(() => {
    if ((tab !== "Stock History" && mode !== "movements") || !product?.sku || batchesLoadedForSku === product.sku) return;
    let active = true;
    setBatchesLoading(true);
    setBatchesError("");
    Promise.all([inboundApi.getAll(), outboundApi.getAll().catch(() => [])])
      .then(([rows, outRows]) => {
        if (!active) return;
        const targetSku = String(product.sku || "").trim().toLowerCase();
        const targetId = product.id != null ? String(product.id) : null;
        const matched = [];
        for (const ship of Array.isArray(rows) ? rows : []) {
          const items = Array.isArray(ship.items) ? ship.items : [];
          for (const it of items) {
            const itSku = String(it.product_sku || it.sku || "").trim().toLowerCase();
            const itProdId = it.product_id != null ? String(it.product_id) : null;
            if ((targetSku && itSku === targetSku) || (targetId && itProdId === targetId)) {
              matched.push({
                kind: "inbound",
                inboundNumber: ship.inbound_number || `INB-${ship.id}`,
                status: ship.status || "-",
                partnerLabel: "Supplier & Dok",
                supplier: ship.supplier_name || ship.supplier_name_from_db || "-",
                staff: it.assigned_staff || ship.inspector || ship.assigned_staff || "-",
                dock: ship.dock || "-",
                rack: it.rack || it.location_code || "-",
                arrivedAt: ship.arrived_at || ship.completed_at || ship.scheduled_date,
                startedAt: ship.started_at || ship.arrived_at || ship.scheduled_date,
                completedAt: ship.completed_at || ship.inspected_at || null,
                notes: String(ship.notes || "").replace(/\s*\|\s*Putaway:.*$/i, "").trim(),
                acceptedQty: Number(it.accepted_qty ?? it.received_quantity ?? 0),
                damagedQty: Number(it.damaged_qty ?? 0),
                orderedQty: Number(it.ordered_qty ?? it.expected_quantity ?? it.quantity ?? 0),
                barcodes: parseBatchBarcodes(it.barcodes),
              });
            }
          }
        }
        const matchedOut = [];
        for (const ship of Array.isArray(outRows) ? outRows : []) {
          const items = Array.isArray(ship.items) ? ship.items : [];
          for (const it of items) {
            const itSku = String(it.product_sku || it.sku || "").trim().toLowerCase();
            const itProdId = it.product_id != null ? String(it.product_id) : null;
            if ((targetSku && itSku === targetSku) || (targetId && itProdId === targetId)) {
              matchedOut.push({
                kind: "outbound",
                outboundNumber: ship.outbound_number || `OUT-${ship.id}`,
                status: ship.status || "-",
                partnerLabel: "Tujuan & Dok",
                supplier: ship.destination || "-",
                staff: it.assigned_staff || ship.assigned_staff || "-",
                dock: ship.dock || "-",
                rack: it.rack || it.location_code || "-",
                arrivedAt: ship.scheduled_date || ship.completed_at,
                startedAt: ship.started_at || ship.scheduled_date,
                completedAt: ship.completed_at || ship.shipped_at || null,
                notes: String(ship.notes || "").trim(),
                acceptedQty: Number(it.fulfilled_qty ?? it.shipped_qty ?? it.picked_qty ?? it.ordered_qty ?? it.quantity ?? 0),
                damagedQty: Number(it.damaged_qty ?? 0),
                orderedQty: Number(it.ordered_qty ?? it.expected_quantity ?? it.quantity ?? 0),
                barcodes: parseBatchBarcodes(it.barcodes),
              });
            }
          }
        }
        matched.sort((a, b) => String(b.arrivedAt || "").localeCompare(String(a.arrivedAt || "")));
        setBatches(matched);
        setOutboundBatches(matchedOut);
        setBatchesLoadedForSku(product.sku);
      })
      .catch((err) => {
        if (!active) return;
        setBatchesError(err?.message || "Gagal memuat riwayat batch.");
      })
      .finally(() => {
        if (active) setBatchesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, product?.sku, product?.id, batchesLoadedForSku]);
  const [editingSafety, setEditingSafety] = useState(false);
  const [safetyVal, setSafetyVal] = useState(String(product.reorder ?? 1));
  const [safetyErr, setSafetyErr] = useState("");
  const status = stockStatus(product);
  const batchMap = new Map(batches.map((b) => [b.inboundNumber, b]));
  const outboundMap = new Map(outboundBatches.map((b) => [b.outboundNumber, b]));
  const pendingBatches = batches.filter(
    (b) =>
      !["complete", "completed", "received", "cancelled"].includes(String(b.status || "").toLowerCase()) &&
      `${b.inboundNumber} ${b.supplier} ${b.status}`.toLowerCase().includes(query.toLowerCase())
  );
  const filteredBatches = batches.filter((b) =>
    `${b.inboundNumber} ${b.supplier} ${b.status} ${b.barcodes.join(" ")}`.toLowerCase().includes(query.toLowerCase())
  );
  const history = (movements || []).filter((row) => row && row.sku === product.sku).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const filtered = history.filter((row) => (type === "All movements" || row.type === type) && `${row.type || ''} ${row.reference || ''} ${row.reason || ''}`.toLowerCase().includes(query.toLowerCase()));
  function renderMovementRow(row) {
    const inboundRef = extractInboundNumber(row);
    const outMatch = !inboundRef ? String(`${row.reference || ""} ${row.reason || ""}`).match(/\b((?:SIM-)?OUT-[A-Z0-9-]+)\b/i) : null;
    const outboundRef = outMatch ? outMatch[1].toUpperCase() : null;
    const codeRef = inboundRef || outboundRef;
    const batchInfo = inboundRef ? batchMap.get(inboundRef) : null;
    const outboundInfo = outboundRef ? outboundMap.get(outboundRef) : null;
    const detailInfo = batchInfo || outboundInfo;
    const isDamaged = row.type === "Inbound damaged";
    const damagedMatch = isDamaged ? String(row.reason || "").match(/\((\d+)\s*unit\)/i) : null;
    const reasonText = row.type === "Rack transfer" ? row.rack : row.reason;
    const refText = String(row.reference || "").trim();
    const showReason = reasonText && (!refText || !String(reasonText).includes(refText));
    const clickable = Boolean(codeRef || detailInfo || showReason);
    const isExpanded = expandedRowId === row.id;
    const handleOpen = () => {
      if (!clickable) return;
      setExpandedRowId((prev) => (prev === row.id ? null : row.id));
    };
    return (
      <article
        key={row.id}
        className={`${clickable ? "movement-item-clickable" : ""}${isExpanded ? " is-expanded" : ""}`.trim() || undefined}
        role={clickable ? "button" : undefined}
        aria-expanded={clickable ? isExpanded : undefined}
        tabIndex={clickable ? 0 : undefined}
        onClick={clickable ? handleOpen : undefined}
        onKeyDown={
          clickable
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleOpen();
                }
              }
            : undefined
        }
        title={clickable ? (isExpanded ? "Tutup detail" : "Lihat detail") : undefined}
      >
        <span className={`movement-circle ${(row.change || 0) < 0 || isDamaged ? "negative" : ""}`}>
          {isDamaged ? "!" : row.type === "Rack transfer" ? "\u2194" : (row.change || 0) < 0 ? "\u2191" : "\u2193"}
        </span>
        <div>
          <div className="movement-row-head">
            <h3>
              {codeRef ? (
                <span className={`movement-code-badge ${outboundRef ? "is-outbound" : "is-inbound"}`}>
                  {codeRef}
                </span>
              ) : (
                row.type
              )}
            </h3>
            <div className="movement-row-right">
              <strong className={(row.change || 0) < 0 || isDamaged ? "critical-text" : "positive-text"}>
                {isDamaged ? (damagedMatch ? `-${damagedMatch[1]} rusak` : "Rusak") : `${(row.change || 0) > 0 ? "+" : ""}${formatNumber(row.change || 0)}`}
              </strong>
              {clickable && (
                <span className={`movement-detail-arrow${isExpanded ? " is-open" : ""}`} aria-hidden="true">›</span>
              )}
            </div>
          </div>
          <time>
            {codeRef ? `${row.type} · ${formatBatchDateTime(row.date)}` : formatBatchDateTime(row.date)}
          </time>
          {isExpanded && (
            <div className="movement-batch-extra" onClick={(e) => e.stopPropagation()}>
              {detailInfo ? (
                <>
                  {detailInfo.barcodes.length > 0 && (
                    <div className="inb-detail-qr-list" style={{ marginBottom: 10 }}>
                      {detailInfo.barcodes.map((code, cIdx) => (
                        <QrCodeBadge key={`${code}-${cIdx}`} code={code} size={36} />
                      ))}
                    </div>
                  )}
                  <dl className="movement-detail-grid">
                    <div>
                      <dt>Dikerjakan oleh</dt>
                      <dd>{detailInfo.staff}</dd>
                    </div>
                    <div>
                      <dt>{detailInfo.partnerLabel || "Supplier & Dok"}</dt>
                      <dd>{detailInfo.supplier} · Dok {detailInfo.dock}</dd>
                    </div>
                    <div>
                      <dt>Mulai</dt>
                      <dd>{formatBatchDateTime(detailInfo.startedAt)}</dd>
                    </div>
                    <div>
                      <dt>Selesai</dt>
                      <dd>{detailInfo.completedAt ? formatBatchDateTime(detailInfo.completedAt) : "-"}</dd>
                    </div>
                    <div className="is-full">
                      <dt>Jumlah Item</dt>
                      <dd>
                        {formatNumber(detailInfo.acceptedQty)} {detailInfo.kind === "outbound" ? "dikirim" : "diterima"}
                        {detailInfo.damagedQty > 0 ? ` · ${formatNumber(detailInfo.damagedQty)} rusak` : ""}
                      </dd>
                    </div>
                    <div className="is-full">
                      <dt>Lokasi Rak</dt>
                      <dd>
                        {(() => {
                          const rawRack = detailInfo.rack !== "-" ? detailInfo.rack : (row.rack || "-");
                          const rackItems = String(rawRack).split(",").map((s) => s.trim()).filter(Boolean);
                          return rackItems.length > 1 ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                              {rackItems.map((rCode, rIdx) => (
                                <span key={`${rCode}-${rIdx}`}>{rCode}</span>
                              ))}
                            </div>
                          ) : (
                            rawRack
                          );
                        })()}
                      </dd>
                    </div>
                    {detailInfo.notes && (
                      <div className="is-full">
                        <dt>Catatan</dt>
                        <dd>{detailInfo.notes}</dd>
                      </div>
                    )}
                  </dl>
                </>
              ) : (
                <dl className="movement-detail-grid">
                  <div>
                    <dt>Kode</dt>
                    <dd>{codeRef || refText || "-"}</dd>
                  </div>
                  <div>
                    <dt>Waktu</dt>
                    <dd>{formatBatchDateTime(row.date)}</dd>
                  </div>
                  {row.rack && (
                    <div>
                      <dt>Lokasi Rak</dt>
                      <dd>{row.rack}</dd>
                    </div>
                  )}
                  <div className="is-full">
                    <dt>Keterangan</dt>
                    <dd>{showReason ? reasonText : row.type}</dd>
                  </div>
                </dl>
              )}
            </div>
          )}
        </div>
      </article>
    );
  }
  function renderBatchList(list) {
    return (
      <div className="movement-timeline">
        {batchesLoading ? (
          <p className="inventory-muted">Memuat riwayat batch masuk...</p>
        ) : batchesError ? (
          <p className="field-error" role="alert">{batchesError}</p>
        ) : list.length === 0 ? (
          <p className="inventory-muted">Belum ada batch inbound tercatat untuk produk ini.</p>
        ) : (
          list.map((b, idx) => {
            const rowKey = `batch-${b.inboundNumber}-${idx}`;
            const isExpanded = expandedRowId === rowKey;
            const qtyDisplay = b.acceptedQty > 0 ? `+${formatNumber(b.acceptedQty)}` : b.status;
            return (
              <article
                key={rowKey}
                className={`movement-item-clickable${isExpanded ? " is-expanded" : ""}`}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onClick={() => setExpandedRowId((prev) => (prev === rowKey ? null : rowKey))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setExpandedRowId((prev) => (prev === rowKey ? null : rowKey));
                  }
                }}
              >
                <span className="movement-circle" aria-hidden="true">{"\u2193"}</span>
                <div>
                  <div className="movement-row-head">
                    <h3>
                      <span className="movement-code-badge is-inbound">{b.inboundNumber}</span>
                    </h3>
                    <div className="movement-row-right">
                      <strong className={b.acceptedQty > 0 ? "positive-text" : "inventory-muted"}>
                        {qtyDisplay}
                      </strong>
                      <span className={`movement-detail-arrow${isExpanded ? " is-open" : ""}`} aria-hidden="true">›</span>
                    </div>
                  </div>
                  <time>
                    {`${b.status} · ${formatBatchDateTime(b.arrivedAt)}`}
                  </time>
                  {isExpanded && (
                    <div className="movement-batch-extra" onClick={(e) => e.stopPropagation()}>
                      {b.barcodes.length > 0 && (
                        <div className="inb-detail-qr-list" style={{ marginBottom: 10 }}>
                          {b.barcodes.map((code, cIdx) => (
                            <QrCodeBadge key={`${code}-${cIdx}`} code={code} size={36} />
                          ))}
                        </div>
                      )}
                      <dl className="movement-detail-grid">
                        <div>
                          <dt>Dikerjakan oleh</dt>
                          <dd>{b.staff}</dd>
                        </div>
                        <div>
                          <dt>Supplier & Dok</dt>
                          <dd>{b.supplier} · Dok {b.dock}</dd>
                        </div>
                        <div>
                          <dt>Mulai</dt>
                          <dd>{formatBatchDateTime(b.startedAt)}</dd>
                        </div>
                        <div>
                          <dt>Selesai</dt>
                          <dd>{b.completedAt ? formatBatchDateTime(b.completedAt) : "-"}</dd>
                        </div>
                        <div className="is-full">
                          <dt>Jumlah Item</dt>
                          <dd>
                            {formatNumber(b.acceptedQty)} diterima
                            {b.damagedQty > 0 ? ` · ${formatNumber(b.damagedQty)} rusak` : ""}
                            {b.orderedQty > 0 ? ` · Dipesan: ${formatNumber(b.orderedQty)}` : ""}
                          </dd>
                        </div>
                        <div className="is-full">
                          <dt>Lokasi Rak</dt>
                          <dd>{b.rack || "-"}</dd>
                        </div>
                        {b.notes && (
                          <div className="is-full">
                            <dt>Catatan</dt>
                            <dd>{b.notes}</dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    );
  }
  return <>
  <aside className="inventory-product-panel" aria-label={`${mode === "movements" ? "Movements for" : "Details for"} ${product.name}`}><div className="inventory-panel-top-actions"><button className="inventory-close" aria-label="Close product panel" onClick={onClose}>×</button></div>
 {mode === "edit" ? <div className="inventory-panel-scroll-body" style={{ paddingTop: 20 }}><EditProduct key={product.sku} product={product} onSave={onSave} onCancel={() => onMode("overview")} /></div> : mode === "movements" ? <>
 <h2>Stock Movements</h2><p className="inventory-muted">{product.name} · {product.sku}</p><hr /><div className="panel-two panel-stat"><div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div><div><span>Net Change</span><strong className="critical-text">{formatNumber(history.reduce((sum, row) => sum + (row.change || 0), 0))}</strong></div></div><div className="panel-two movement-filters"><label className="sr-only" htmlFor="movement-search">Search movement</label><input id="movement-search" placeholder="Search movement..." value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Panel movement type" value={type} onChange={(e) => setType(e.target.value)}><option>All movements</option>{movementTypes.map((value) => <option key={value}>{value}</option>)}</select></div><div className="movement-timeline">{filtered.map(renderMovementRow)}{!filtered.length && <p>No sample movements match the filter.</p>}</div><button className="continue-button" onClick={onExport}>Export Movements</button><p className="inventory-small">Showing {filtered.length} sample movements.</p>
 </> : <>
 <div className="inventory-panel-sticky-top"><div className="product-panel-header"><div className="product-thumbnail">{product.image_url ? <img src={product.image_url} alt={product.name} className="product-thumbnail-img" onError={(e) => { e.target.style.display = 'none'; if (e.target.nextElementSibling) e.target.nextElementSibling.style.display = 'flex'; }} /> : null}<div className="product-thumbnail-fallback" style={{ display: product.image_url ? 'none' : 'flex' }}><Icon name="box" size={36} /></div></div><div><h2>{product.name}</h2><span className={`inventory-status status-${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span></div></div>
 <div className="product-tabs">{["Overview", "Stock History", "Lokasi Rak"].map((value) => <button key={value} className={tab === value ? "selected-tab" : ""} onClick={() => setTab(value)}>{value}</button>)}</div></div><div className="inventory-panel-scroll-body">
 {tab === "Stock History" ? <>
   <div className="panel-two panel-stat"><div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div><div><span>Net Change</span><strong className="critical-text">{formatNumber(history.reduce((sum, row) => sum + (row.change || 0), 0))}</strong></div></div>
   <div className="panel-two movement-filters"><label className="sr-only" htmlFor="movement-search-inline">Search movement</label><input id="movement-search-inline" placeholder="Search movement..." value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Panel movement type" value={type} onChange={(e) => setType(e.target.value)}><option>All movements</option><option value="Batch Inbound">Batch Inbound</option>{movementTypes.map((value) => <option key={value}>{value}</option>)}</select></div>
   {type === "Batch Inbound" ? renderBatchList(filteredBatches) : (
     <>
       {type === "All movements" && pendingBatches.length > 0 && (
         <div style={{ marginBottom: 12 }}>
           {renderBatchList(pendingBatches)}
         </div>
       )}
       <div className="movement-timeline">{filtered.map(renderMovementRow)}{!filtered.length && !pendingBatches.length && <p>No sample movements match the filter.</p>}</div>
     </>
   )}
   <button className="continue-button" onClick={onExport}>Export Movements</button>
 </> : tab === "Lokasi Rak" ? <>
   {(() => {
     const raw = String(product.rack || "").trim();
     const racks = !raw || raw.toLowerCase() === "unassigned" || raw === "-" ? [] : raw.split(",").map((r) => r.trim()).filter(Boolean);
     return (
       <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "14px", borderRadius: 12, border: "1px solid #d4dec3", background: "#f7f9f4" }}>
         <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
           <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.85rem", fontWeight: 700, color: "#191d17" }}>
             <Icon name="rack" size={16} />
             Lokasi Rak
           </span>
           <span style={{ fontSize: "0.75rem", fontWeight: 600, color: racks.length > 0 ? "#3e5510" : "#737b6c", background: racks.length > 0 ? "#f0fdf4" : "#eef1ea", border: `1px solid ${racks.length > 0 ? "#bbf7d0" : "#d4dec3"}`, borderRadius: 999, padding: "2px 10px" }}>
             {racks.length > 0 ? `${racks.length} Rak` : "Unassigned"}
           </span>
         </div>
         {racks.length > 0 ? (
           <>
             <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
               {racks.map((r) => {
                 const qty = product.rack_counts?.[r];
                 return (
                   <span key={r} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 12px", borderRadius: 8, background: "#ffffff", border: "1px solid #cbd8b8", color: "#3e5510", fontFamily: "monospace", fontSize: "0.82rem", fontWeight: 700 }}>
                     {r}{qty !== undefined ? <small style={{ fontFamily: "inherit", fontWeight: 600, color: "#596153" }}>({formatNumber(qty)} {product.unit || "pcs"})</small> : null}
                   </span>
                 );
               })}
             </div>
             {typeof onViewIn3D === "function" && (
               <button type="button" onClick={() => onViewIn3D(product)} style={{ width: "100%", padding: "10px 14px", borderRadius: 9, border: "1px solid #3e5510", background: "#ffffff", color: "#3e5510", fontSize: "0.82rem", fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                 {`Lihat ${racks.length} Lokasi di Visual 3D`}
               </button>
             )}
           </>
         ) : (
           <span style={{ fontSize: "0.8rem", color: "#737b6c" }}>Barang belum ditempatkan di rak mana pun.</span>
         )}
       </div>
     );
   })()}
 </> : <>
 {tab === "Overview" && (
   <>
     <div className="panel-two panel-stat">
       <div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div>
       <div><span>Safety Stock</span><strong>{formatNumber(product.reorder)}</strong></div>
     </div>
     <div className="stock-health"><h3>Stock Health</h3>{(() => {
       const cur = Number(product.current) || 0;
       const safe = Math.max(1, Number(product.reorder) || 1);
       const healthColor = cur < safe * 0.5 ? "#191d17" : cur <= safe ? "#dc2626" : cur < safe * 2 ? "#d97706" : "#2d6a4f";
       const pct = Math.min(100, Math.max(6, (cur / (safe * 2)) * 100));
       return <div style={{ width: "100%", height: 10, borderRadius: 999, background: "#e2e8f0", overflow: "hidden", margin: "8px 0" }}><div style={{ width: `${pct}%`, height: "100%", borderRadius: 999, background: healthColor, transition: "width 0.25s ease, background 0.25s ease" }} /></div>;
     })()}<div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#737b6c" }}><span>{formatNumber(product.current)} current</span><span>{formatNumber(product.reorder)} safety stock</span></div>{product.current < product.reorder && <div className="inventory-warning"><strong>Restock recommended</strong><p>{product.current === 0 ? "Stok saat ini kosong." : `Stok berada di bawah batas aman (${formatNumber(product.reorder)} ${product.unit || "units"}).`} Saran kuantitas pemesanan ulang: {formatNumber(Math.max(0, product.reorder * 2 - product.current))} {product.unit || "units"}.</p></div>}</div>

     <div className="product-panel-actions-card">
       <span className="panel-actions-heading">Aksi & Pengaturan Inventaris</span>
       <div className="panel-actions-grid">
         {!editingSafety ? (
           <button
             type="button"
             className="panel-action-btn panel-action-primary"
             onClick={() => {
               setSafetyVal(String(product.reorder ?? 1));
               setSafetyErr("");
               setEditingSafety(true);
             }}
             title="Atur batas minimum safety stock pengaman"
           >
             <span className="action-btn-icon"><Icon name="audit" size={16} /></span>
             <span className="action-btn-text">
               <strong>Atur Safety Stock</strong>
               <small>Batas saat ini: {product.reorder} {product.unit || "pcs"}</small>
             </span>
           </button>
         ) : (
           <form
             onSubmit={(e) => {
               e.preventDefault();
               const num = Number(safetyVal);
               if (!Number.isFinite(num) || num < 1) {
                 setSafetyErr("Minimal batas safety stock adalah 1.");
                 return;
               }
               onSave?.({ ...product, reorder: Math.round(num), reason: "Safety stock threshold updated" });
               setEditingSafety(false);
             }}
             style={{ padding: "12px", borderRadius: 10, border: "1px solid #dfe4d9", background: "#ffffff", display: "flex", flexDirection: "column", gap: 8 }}
           >
             <strong style={{ fontSize: 13, color: "#191d17" }}>Atur Safety Stock ({product.unit || "pcs"})</strong>
             <input
               type="number"
               min="1"
               step="1"
               autoFocus
               value={safetyVal}
               onChange={(e) => {
                 setSafetyVal(e.target.value);
                 setSafetyErr("");
               }}
               style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, boxSizing: "border-box" }}
             />
             {safetyErr && <small className="field-error" style={{ margin: 0 }}>{safetyErr}</small>}
             <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
               <button type="button" className="inbound-secondary" style={{ height: 32, padding: "0 12px", fontSize: 12 }} onClick={() => setEditingSafety(false)}>Batal</button>
               <button type="submit" className="inbound-primary" style={{ height: 32, padding: "0 14px", fontSize: 12 }}>Simpan</button>
             </div>
           </form>
         )}
         <InlinePriceAction
           label="Atur Harga Beli"
           title="Ubah harga beli produk"
           iconName="inbound"
           value={product.cost_price ?? 0}
           errorText="Harga beli tidak boleh negatif."
           onSubmitPrice={(num) => onSave?.({ ...product, cost_price: num, reason: "Purchase price updated" })}
         />
         <InlinePriceAction
           label="Atur Harga Jual"
           title="Ubah harga jual produk"
           iconName="outbound"
           value={product.price ?? 0}
           errorText="Harga jual tidak boleh negatif."
           onSubmitPrice={(num) => onSave?.({ ...product, price: num, reason: "Selling price updated" })}
         />
         {(() => {
           const raw = String(product.rack || "").trim();
           const racks =
             !raw || raw.toLowerCase() === "unassigned" || raw === "-"
               ? []
               : raw.split(",").map((r) => r.trim()).filter(Boolean);
           return (
             <div
               style={{
                 background: "#f8f9f5",
                 border: "1px solid #d4dec3",
                 borderRadius: 10,
                 padding: "10px 12px",
                 display: "none",
                 flexDirection: "column",
                 gap: 8,
               }}
             >
               <div
                 style={{
                   display: "flex",
                   alignItems: "center",
                   justifyContent: "space-between",
                   gap: 8,
                 }}
               >
                 <span
                   style={{
                     display: "inline-flex",
                     alignItems: "center",
                     gap: 6,
                     fontSize: "0.78rem",
                     fontWeight: 700,
                     color: "#191d17",
                   }}
                 >
                   <Icon name="rack" size={15} />
                   Lokasi Rak
                 </span>
                 <span
                   style={{
                     fontSize: "0.72rem",
                     fontWeight: 600,
                     color: racks.length > 0 ? "#3e5510" : "#737b6c",
                     background: racks.length > 0 ? "#f0fdf4" : "#eef1ea",
                     border: `1px solid ${racks.length > 0 ? "#bbf7d0" : "#d4dec3"}`,
                     borderRadius: 999,
                     padding: "2px 8px",
                   }}
                 >
                   {racks.length > 0 ? `${racks.length} Rak` : "Unassigned"}
                 </span>
               </div>
               {racks.length > 0 ? (
                 <>
                   <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                     {racks.map((r) => (
                       <span
                         key={r}
                         style={{
                           display: "inline-flex",
                           alignItems: "center",
                           gap: 5,
                           padding: "4px 10px",
                           borderRadius: 8,
                           background: "#ffffff",
                           border: "1px solid #cbd8b8",
                           color: "#3e5510",
                           fontFamily: "monospace",
                           fontSize: "0.8rem",
                           fontWeight: 700,
                         }}
                       >
                         {r}
                       </span>
                     ))}
                   </div>
                   {onViewIn3D && (
                     <button
                       type="button"
                       className="panel-action-btn"
                       onClick={() => onViewIn3D(product, racks)}
                       style={{
                         marginTop: 4,
                         padding: "8px 12px",
                         minHeight: 38,
                         borderRadius: 8,
                         fontSize: "0.78rem",
                         fontWeight: 700,
                         justifyContent: "center",
                         border: "1px solid #286b5c",
                         background: "#ffffff",
                         color: "#286b5c",
                         cursor: "pointer",
                       }}
                     >
                       Lihat {racks.length} Lokasi di Visual 3D
                     </button>
                   )}
                 </>
               ) : (
                 <span style={{ fontSize: "0.76rem", color: "#737b6c" }}>
                   Barang belum ditempatkan di rak mana pun.
                 </span>
               )}
             </div>
           );
         })()}
       </div>
     </div>
   </>
 )}
 <dl className="product-details">{[["SKU", product.sku || "-"], ["Product Type", product.category || "-"], ["Supplier", product.supplier || "-"], ["Harga Beli", formatCurrency(Number(product.cost_price) || 0)], ["Harga Jual", formatCurrency(Number(product.price) || 0)], ["Last Updated", (product.updated ? String(product.updated).replace("T", " \xB7 ").slice(0, 19) : "Baru saja")]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
 </>}</div>
 </>}
 </aside>
 {selectedInbound && (
   <InboundDetailModal
     inboundNumber={selectedInbound}
     onClose={() => setSelectedInbound(null)}
   />
 )}
 </>;
}
export {
  InventoryProductPanel as default
};

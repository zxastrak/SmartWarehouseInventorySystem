import { normaliseType, cleanText, typeOf } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import React, { useRef, useState } from "react";
import Icon from "./DashboardIcon.jsx";
import { categories, stockStatus, movementTypes } from "../data/inventory.js";
function EditProduct({ product, onSave, onCancel }) {
  const [draft, setDraft] = useState({
    ...product,
    price: product.price ?? "",
    reason: "",
    image_url: product.image_url || "",
    barcode: product.barcode || ('899' + String(product.id || '1').padStart(9, '0')),
  }), [error, setError] = useState("");
  const fileInputRef = useRef(null);
  function change(e) {
    const { name, value } = e.target;
    setDraft((current) => ({ ...current, [name]: value }));
    setError("");
  }
  function handleImageFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError("File harus berupa gambar (JPG, PNG, WebP).");
      return;
    }
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setDraft((cur) => ({ ...cur, image_url: uploadEvent.target.result }));
    };
    reader.readAsDataURL(file);
  }
  function save(e) {
    e.preventDefault();
    const current = Number(draft.current), reorder = Number(draft.reorder);
    const price = draft.price === "" || draft.price === null || draft.price === undefined ? 0 : Number(draft.price);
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
    if (current !== product.current && !draft.reason.trim()) {
      setError("Add an adjustment reason when changing current stock.");
      return;
    }
    onSave({ ...draft, category: normaliseType(draft.category), name: draft.name.trim(), rack: draft.rack.trim(), supplier: draft.supplier.trim(), image_url: draft.image_url || null, current, reorder, price });
  }
  return <><h2>Edit Product</h2><p className="inventory-muted">Update product information and stock rules.</p><hr /><form className="inventory-edit" onSubmit={save} noValidate><h3>Product Information</h3><label>Product name<input name="name" value={draft.name} disabled maxLength={100} /></label><div className="panel-two"><label>SKU code<input value={draft.sku} disabled /></label><label>Product type<input type="text" autoComplete="off" placeholder="Enter product type, e.g. Electronics" name="category" value={draft.category} disabled /></label></div><div className="inventory-image-edit-section"><h4>Foto Produk</h4><div className="inventory-image-edit-wrap"><div className="inventory-image-preview-box">{draft.image_url ? <img src={draft.image_url} alt="Preview" className="inventory-image-preview-img" /> : <div className="inventory-image-preview-placeholder"><Icon name="box" size={28} /><span>Belum ada foto</span></div>}</div><div className="inventory-image-inputs"><input type="file" ref={fileInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleImageFile} /><button type="button" className="inventory-upload-btn" onClick={() => fileInputRef.current?.click()}>Pilih Foto dari Perangkat</button><div className="inventory-url-input-wrap"><input name="image_url" type="url" placeholder="Atau tautan URL foto (https://...)" value={draft.image_url || ""} onChange={change} /></div>{draft.image_url && <button type="button" className="inventory-clear-photo" onClick={() => setDraft((cur) => ({ ...cur, image_url: "" }))}>✕ Hapus Foto</button>}</div></div></div><h3>Stock Management</h3><div className="panel-two"><label>Current stock<input name="current" type="number" min="0" step="1" value={draft.current} onChange={change} /></label><label>Safety stock / Reorder level<input name="reorder" type="number" min="1" step="1" value={draft.reorder} onChange={change} /></label></div><label>Harga Jual (Rp)<input name="price" type="number" min="0" step="1" value={draft.price} onChange={change} placeholder="0" /></label>{Number(draft.current) < Number(draft.reorder) && <div className="inventory-warning"><strong>Current stock is below reorder level</strong><p>Saving this value keeps the product below its reorder point.</p></div>}<div className="panel-two"><label>Rack location<input name="rack" value={draft.rack} onChange={change} maxLength={30} /></label><label>Supplier<input name="supplier" value={draft.supplier} onChange={change} maxLength={80} /></label></div><label>Code<input name="barcode" value={draft.barcode} onChange={change} inputMode="numeric" maxLength={14} /></label><label>Adjustment reason<textarea name="reason" value={draft.reason} onChange={change} maxLength={200} placeholder="Add a reason for changing stock..." /></label><p className="reason-count">{draft.reason.length}/200</p>{error && <p className="field-error" role="alert">{error}</p>}<button type="submit" className="continue-button">Save Changes</button><button type="button" className="back-button panel-button" onClick={onCancel}>Cancel</button></form></>;
}
function InventoryProductPanel({ product, mode, onMode, onClose, onSave, movements, onReport, onExport, onOpenSafetyStock, onOpenRackQr, onViewIn3D }) {
  const [tab, setTab] = useState("Overview"), [query, setQuery] = useState(""), [type, setType] = useState("All movements");
  const status = stockStatus(product);
  const history = (movements || []).filter((row) => row && row.sku === product.sku).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const filtered = history.filter((row) => (type === "All movements" || row.type === type) && `${row.type || ''} ${row.reference || ''} ${row.reason || ''}`.toLowerCase().includes(query.toLowerCase()));
  return <aside className="inventory-product-panel" aria-label={`${mode === "edit" ? "Edit" : mode === "movements" ? "Movements for" : "Details for"} ${product.name}`}>{mode !== "edit" && <button type="button" className="inventory-edit-icon-btn" aria-label="Edit produk" title="Edit produk" onClick={() => onMode("edit")}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>}<button className="inventory-close" aria-label="Close product panel" onClick={onClose}>×</button>
 {mode === "edit" ? <EditProduct key={product.sku} product={product} onSave={onSave} onCancel={() => onMode("overview")} /> : mode === "movements" ? <>
 <h2>Stock Movements</h2><p className="inventory-muted">{product.name} · {product.sku}</p><hr /><div className="panel-two panel-stat"><div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div><div><span>Net Change</span><strong className="critical-text">{formatNumber(history.reduce((sum, row) => sum + (row.change || 0), 0))}</strong></div></div><div className="panel-two movement-filters"><label className="sr-only" htmlFor="movement-search">Search movement</label><input id="movement-search" placeholder="Search movement..." value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Panel movement type" value={type} onChange={(e) => setType(e.target.value)}><option>All movements</option>{movementTypes.map((value) => <option key={value}>{value}</option>)}</select></div><div className="movement-timeline">{filtered.map((row) => <article key={row.id}><span className={`movement-circle ${(row.change || 0) < 0 ? "negative" : ""}`}>{row.type === "Rack transfer" ? "\u2194" : (row.change || 0) < 0 ? "\u2191" : "\u2193"}</span><div><time>{(row.date || "").replace("T", " \xB7 ")}</time><h3>{row.type}</h3><p>{row.reference} · {row.type === "Rack transfer" ? row.rack : row.reason}</p></div><strong className={(row.change || 0) < 0 ? "critical-text" : "positive-text"}>{(row.change || 0) > 0 ? "+" : ""}{formatNumber(row.change || 0)}</strong></article>)}{!filtered.length && <p>No sample movements match the filter.</p>}</div><button className="back-button panel-button" onClick={onReport}>View Full Movement Report</button><button className="continue-button" onClick={onExport}>Export Movements</button><p className="inventory-small">Showing {filtered.length} sample movements.</p>
 </> : <>
 <div className="product-panel-header"><div className="product-thumbnail">{product.image_url ? <img src={product.image_url} alt={product.name} className="product-thumbnail-img" onError={(e) => { e.target.style.display = 'none'; if (e.target.nextElementSibling) e.target.nextElementSibling.style.display = 'flex'; }} /> : null}<div className="product-thumbnail-fallback" style={{ display: product.image_url ? 'none' : 'flex' }}><Icon name="box" size={36} /></div></div><div><h2>{product.name}</h2><span className={`inventory-status status-${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span><p className="inventory-muted">{product.sku} · {product.category}</p></div></div>
 <div className="product-tabs">{["Overview", "Stock History"].map((value) => <button key={value} className={tab === value ? "selected-tab" : ""} onClick={() => setTab(value)}>{value}</button>)}</div>
 {tab === "Stock History" ? <><p className="inventory-muted">{history.length} sample movements recorded.</p><button className="continue-button" onClick={() => onMode("movements")}>View Stock Movements</button></> : <>
 {tab === "Overview" && (
   <>
     <div className="panel-two panel-stat">
       <div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div>
       <div><span>Safety Stock</span><strong>{formatNumber(product.reorder)}</strong></div>
     </div>

     <div className="product-panel-actions-card">
       <span className="panel-actions-heading">Aksi & Pengaturan Inventaris</span>
       <div className="panel-actions-grid">
         <button
           type="button"
           className="panel-action-btn panel-action-primary"
           onClick={() => onOpenSafetyStock?.(product)}
           title="Atur batas minimum safety stock pengaman"
         >
           <span className="action-btn-icon"><Icon name="audit" size={16} /></span>
           <span className="action-btn-text">
             <strong>Atur Safety Stock</strong>
             <small>Batas saat ini: {product.reorder} {product.unit || "pcs"}</small>
           </span>
         </button>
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
                 display: "flex",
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
 <dl className="product-details">{[["Product Type", product.category || "-"], ["Rack Location", product.rack || "-"], ["Warehouse", product.warehouse || "Main Warehouse"], ["Supplier", product.supplier || "-"], ["Code", product.barcode || product.sku || "-"], ["Last Updated", (product.updated ? String(product.updated).replace("T", " \xB7 ").slice(0, 19) : "Baru saja")]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><button className="continue-button" onClick={() => onMode("edit")}>Edit Product</button><button className="back-button panel-button" onClick={() => onMode("movements")}>View Stock Movements</button>
 {tab === "Overview" && <div className="stock-health"><h3>Stock Health</h3><progress value={Math.min(product.current, product.reorder)} max={product.reorder} /><div><span>{formatNumber(product.current)} current</span><span>{formatNumber(product.reorder)} safety stock</span></div>{product.current < product.reorder && <div className="inventory-warning"><strong>Restock recommended</strong><p>{product.current === 0 ? "Stok saat ini kosong." : `Stok berada di bawah batas aman (${formatNumber(product.reorder)} ${product.unit || "units"}).`} Saran kuantitas pemesanan ulang: {formatNumber(Math.max(0, product.reorder * 2 - product.current))} {product.unit || "units"}.</p></div>}</div>}
 </>}
 </>}
 </aside>;
}
export {
  InventoryProductPanel as default
};

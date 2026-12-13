import { normaliseType, cleanText, typeOf } from "../utils/productTypes.js";
import { formatNumber, formatCurrency } from "../utils/formatters.js";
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
  return <><h2>Edit Product</h2><p className="inventory-muted">Update product information and stock rules.</p><hr /><form className="inventory-edit" onSubmit={save} noValidate><h3>Product Information</h3><label>Product name<input name="name" value={draft.name} disabled maxLength={100} /></label><div className="panel-two"><label>SKU code<input value={draft.sku} disabled /></label><label>Product type<input type="text" autoComplete="off" placeholder="Enter product type, e.g. Electronics" name="category" value={draft.category} disabled /></label></div><div className="inventory-image-edit-section"><h4>Foto Produk</h4><div className="inventory-image-edit-wrap"><div className="inventory-image-preview-box">{draft.image_url ? <img src={draft.image_url} alt="Preview" className="inventory-image-preview-img" /> : <div className="inventory-image-preview-placeholder"><Icon name="box" size={28} /><span>Belum ada foto</span></div>}</div><div className="inventory-image-inputs"><input type="file" ref={fileInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleImageFile} /><button type="button" className="inventory-upload-btn" onClick={() => fileInputRef.current?.click()}>Pilih Foto dari Perangkat</button><div className="inventory-url-input-wrap"><input name="image_url" type="url" placeholder="Atau tautan URL foto (https://...)" value={draft.image_url || ""} onChange={change} /></div>{draft.image_url && <button type="button" className="inventory-clear-photo" onClick={() => setDraft((cur) => ({ ...cur, image_url: "" }))}>✕ Hapus Foto</button>}</div></div></div><label>Harga Jual (Rp)<input name="price" type="number" min="0" step="1" value={draft.price} onChange={change} placeholder="0" /></label><label>Supplier<input name="supplier" value={draft.supplier} onChange={change} maxLength={80} /></label>{error && <p className="field-error" role="alert">{error}</p>}<button type="submit" className="continue-button">Save Changes</button><button type="button" className="back-button panel-button" onClick={onCancel}>Cancel</button></form></>;
}
function InventoryProductPanel({ product, mode, onMode, onClose, onSave, movements, onReport, onExport, onOpenSafetyStock, onOpenRackQr, onViewIn3D }) {
  const [tab, setTab] = useState("Overview"), [query, setQuery] = useState(""), [type, setType] = useState("All movements");
  const [editingSafety, setEditingSafety] = useState(false);
  const [safetyVal, setSafetyVal] = useState(String(product.reorder ?? 1));
  const [safetyErr, setSafetyErr] = useState("");
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceVal, setPriceVal] = useState(String(product.price ?? 0));
  const [priceErr, setPriceErr] = useState("");
  const status = stockStatus(product);
  const history = (movements || []).filter((row) => row && row.sku === product.sku).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const filtered = history.filter((row) => (type === "All movements" || row.type === type) && `${row.type || ''} ${row.reference || ''} ${row.reason || ''}`.toLowerCase().includes(query.toLowerCase()));
  return <aside className="inventory-product-panel" aria-label={`${mode === "movements" ? "Movements for" : "Details for"} ${product.name}`}><div className="inventory-panel-top-actions"><button className="inventory-close" aria-label="Close product panel" onClick={onClose}>×</button></div>
 {mode === "edit" ? <div className="inventory-panel-scroll-body" style={{ paddingTop: 20 }}><EditProduct key={product.sku} product={product} onSave={onSave} onCancel={() => onMode("overview")} /></div> : mode === "movements" ? <>
 <h2>Stock Movements</h2><p className="inventory-muted">{product.name} · {product.sku}</p><hr /><div className="panel-two panel-stat"><div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div><div><span>Net Change</span><strong className="critical-text">{formatNumber(history.reduce((sum, row) => sum + (row.change || 0), 0))}</strong></div></div><div className="panel-two movement-filters"><label className="sr-only" htmlFor="movement-search">Search movement</label><input id="movement-search" placeholder="Search movement..." value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Panel movement type" value={type} onChange={(e) => setType(e.target.value)}><option>All movements</option>{movementTypes.map((value) => <option key={value}>{value}</option>)}</select></div><div className="movement-timeline">{filtered.map((row) => <article key={row.id}><span className={`movement-circle ${(row.change || 0) < 0 ? "negative" : ""}`}>{row.type === "Rack transfer" ? "\u2194" : (row.change || 0) < 0 ? "\u2191" : "\u2193"}</span><div><time>{(row.date || "").replace("T", " \xB7 ")}</time><h3>{row.type}</h3><p>{row.reference} · {row.type === "Rack transfer" ? row.rack : row.reason}</p></div><strong className={(row.change || 0) < 0 ? "critical-text" : "positive-text"}>{(row.change || 0) > 0 ? "+" : ""}{formatNumber(row.change || 0)}</strong></article>)}{!filtered.length && <p>No sample movements match the filter.</p>}</div><button className="back-button panel-button" onClick={onReport}>View Full Movement Report</button><button className="continue-button" onClick={onExport}>Export Movements</button><p className="inventory-small">Showing {filtered.length} sample movements.</p>
 </> : <>
 <div className="inventory-panel-sticky-top"><div className="product-panel-header"><div className="product-thumbnail">{product.image_url ? <img src={product.image_url} alt={product.name} className="product-thumbnail-img" onError={(e) => { e.target.style.display = 'none'; if (e.target.nextElementSibling) e.target.nextElementSibling.style.display = 'flex'; }} /> : null}<div className="product-thumbnail-fallback" style={{ display: product.image_url ? 'none' : 'flex' }}><Icon name="box" size={36} /></div></div><div><h2>{product.name}</h2><span className={`inventory-status status-${status.toLowerCase().replaceAll(" ", "-")}`}>{status}</span></div></div>
 <div className="product-tabs">{["Overview", "Stock History", "Lokasi Rak"].map((value) => <button key={value} className={tab === value ? "selected-tab" : ""} onClick={() => setTab(value)}>{value}</button>)}</div></div><div className="inventory-panel-scroll-body">
 {tab === "Stock History" ? <>
   <div className="panel-two panel-stat"><div><span>Current Stock</span><strong>{formatNumber(product.current)}</strong></div><div><span>Net Change</span><strong className="critical-text">{formatNumber(history.reduce((sum, row) => sum + (row.change || 0), 0))}</strong></div></div>
   <div className="panel-two movement-filters"><label className="sr-only" htmlFor="movement-search-inline">Search movement</label><input id="movement-search-inline" placeholder="Search movement..." value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Panel movement type" value={type} onChange={(e) => setType(e.target.value)}><option>All movements</option>{movementTypes.map((value) => <option key={value}>{value}</option>)}</select></div>
   <div className="movement-timeline">{filtered.map((row) => <article key={row.id}><span className={`movement-circle ${(row.change || 0) < 0 ? "negative" : ""}`}>{row.type === "Rack transfer" ? "\u2194" : (row.change || 0) < 0 ? "\u2191" : "\u2193"}</span><div><time>{(row.date || "").replace("T", " \xB7 ")}</time><h3>{row.type}</h3><p>{row.reference} · {row.type === "Rack transfer" ? row.rack : row.reason}</p></div><strong className={(row.change || 0) < 0 ? "critical-text" : "positive-text"}>{(row.change || 0) > 0 ? "+" : ""}{formatNumber(row.change || 0)}</strong></article>)}{!filtered.length && <p>No sample movements match the filter.</p>}</div>
   <button className="back-button panel-button" onClick={onReport}>View Full Movement Report</button>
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
         {!editingPrice ? (
           <button
             type="button"
             className="panel-action-btn panel-action-primary"
             onClick={() => {
               setPriceVal(String(product.price ?? 0));
               setPriceErr("");
               setEditingPrice(true);
             }}
             title="Ubah harga jual produk"
           >
             <span className="action-btn-icon"><Icon name="outbound" size={16} /></span>
             <span className="action-btn-text">
               <strong>Atur Harga Jual</strong>
               <small>Harga saat ini: {formatCurrency(Number(product.price) || 0)}</small>
             </span>
           </button>
         ) : (
           <form
             onSubmit={(e) => {
               e.preventDefault();
               const num = Number(priceVal);
               if (!Number.isFinite(num) || num < 0) {
                 setPriceErr("Harga jual tidak boleh negatif.");
                 return;
               }
               onSave?.({ ...product, price: Math.round(num), reason: "Selling price updated" });
               setEditingPrice(false);
             }}
             style={{ padding: "12px", borderRadius: 10, border: "1px solid #dfe4d9", background: "#ffffff", display: "flex", flexDirection: "column", gap: 8 }}
           >
             <strong style={{ fontSize: 13, color: "#191d17" }}>Atur Harga Jual (Rp)</strong>
             <input
               type="number"
               min="0"
               step="1"
               autoFocus
               value={priceVal}
               onChange={(e) => {
                 setPriceVal(e.target.value);
                 setPriceErr("");
               }}
               style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, boxSizing: "border-box" }}
             />
             {priceErr && <small className="field-error" style={{ margin: 0 }}>{priceErr}</small>}
             <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
               <button type="button" className="inbound-secondary" style={{ height: 32, padding: "0 12px", fontSize: 12 }} onClick={() => setEditingPrice(false)}>Batal</button>
               <button type="submit" className="inbound-primary" style={{ height: 32, padding: "0 14px", fontSize: 12 }}>Simpan</button>
             </div>
           </form>
         )}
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
 <dl className="product-details">{[["SKU", product.sku || "-"], ["Product Type", product.category || "-"], ["Supplier", product.supplier || "-"], ["Last Updated", (product.updated ? String(product.updated).replace("T", " \xB7 ").slice(0, 19) : "Baru saja")]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
 </>}</div>
 </>}
 </aside>;
}
export {
  InventoryProductPanel as default
};

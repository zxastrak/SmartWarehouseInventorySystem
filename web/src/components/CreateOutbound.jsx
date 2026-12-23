import { typeOf } from "../utils/productTypes.js";
import { formatCurrency } from "../utils/formatters.js";
import React, { useEffect, useState } from "react";
import { buyersApi, warehouseLayoutApi } from "../utils/api.js";
import { outboundTypes, outboundDate } from "../data/outbound.js";
import { validateOutboundDetails, validateOutboundItems } from "../utils/outbound.js";
import { useActiveShiftStaff } from "../utils/useActiveShiftStaff.js";

function formatRackSummary(rawRack) {
  const tokens = String(rawRack || "").split(",").map((r) => r.trim()).filter(Boolean);
  const summary = tokens.length > 2 ? `${tokens.slice(0, 2).join(", ")} +${tokens.length - 2} slot` : (tokens.join(", ") || "-");
  return { summary, full: tokens.join(", ") || "-" };
}

function CreateOutbound({ inventory, staffAccounts = [], stage, onStage, onCancel, onCreate }) {
  const staffOptions = useActiveShiftStaff(staffAccounts);
  const [draft, setDraft] = useState({ type: "Customer order", destination: "", date: "", time: "", dock: "1", reference: "", priority: "Normal", staff: "Semua Staf Lapangan", notes: "" });
  const [splitTasks, setSplitTasks] = useState(false);
  const [itemStaffMap, setItemStaffMap] = useState({});
  const [quantities, setQuantities] = useState({}), [selected, setSelected] = useState([]), [query, setQuery] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [buyers, setBuyers] = useState([]);
  const [buyerOpen, setBuyerOpen] = useState(false);
  const [dockOptions, setDockOptions] = useState([
    { value: "1", label: "Dok 1" },
    { value: "2", label: "Dok 2" },
  ]);

  useEffect(() => {
    let cancelled = false;
    buyersApi.getAll().then((list) => {
      if (!cancelled && Array.isArray(list)) {
        setBuyers(list.filter((b) => b && (b.name || b.company)));
      }
    }).catch(() => {});

    (async () => {
      try {
        const warehouses = await warehouseLayoutApi.getWarehouses();
        const wh = Array.isArray(warehouses) ? warehouses[0] : null;
        if (!wh?.id) return;
        const layout = await warehouseLayoutApi.getLayout(wh.id);
        const objects = layout?.layout_objects || [];
        const docks = objects
          .filter((o) => String(o.object_type || "").toLowerCase().includes("dock"))
          .map((o) => {
            const raw = String(o.code || o.name || "").trim();
            const val = raw.toUpperCase();
            const label = o.code && o.name && o.code !== o.name ? `${o.code} · ${o.name}` : raw;
            return { value: val, label };
          })
          .filter((d) => d.value);
        if (!cancelled && docks.length > 0) {
          setDockOptions(docks);
          setDraft((prev) => ({
            ...prev,
            dock: docks.some((d) => d.value === prev.dock) ? prev.dock : docks[0].value,
          }));
        }
      } catch {
        // fallback ke Dok 1 & Dok 2
      }
    })();

    return () => { cancelled = true; };
  }, []);
  const type = outboundTypes.find((row) => row.name === draft.type);
  const products = selected.map((sku) => ({ ...inventory.find((row) => row.sku === sku), sku, quantity: Number(quantities[sku]) }));
  const units = products.reduce((sum, row) => sum + (Number.isFinite(row.quantity) ? row.quantity : 0), 0);
  const totalValue = products.reduce((sum, row) => sum + ((Number.isFinite(row.quantity) ? row.quantity : 0) * (Number(row.price) || 0)), 0);
  const ordered = [...inventory].sort((a, b) => {
    const featured = ["WH-3382", "WH-7621", "WH-1209", "WH-6108"];
    const rank = (sku) => featured.includes(sku) ? featured.indexOf(sku) : 4;
    return rank(a.sku) - rank(b.sku);
  });
  const filtered = ordered.filter((row) => `${row.name} ${row.sku} ${row.rack}`.toLowerCase().includes(query.toLowerCase()));
  function change(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
    setError("");
  }
  function next() {
    const message = validateOutboundDetails(draft) || validateOutboundItems(products, inventory);
    setError(message);
    if (!message) {
      onStage(1);
      window.scrollTo(0, 0);
    }
  }
  function toggle(item) {
    if (selected.includes(item.sku)) {
      setSelected((current) => current.filter((sku) => sku !== item.sku));
      setError("");
      return;
    }
    const row = { sku: item.sku, quantity: Number(quantities[item.sku]) };
    const message = validateOutboundItems([row], inventory);
    setError(message);
    if (!message) setSelected((current) => [...current, item.sku]);
  }
  async function create() {
    if (busy) return;
    const message = validateOutboundDetails(draft) || validateOutboundItems(products, inventory);
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    try {
      const assignedProducts = products.map((p) => ({
        ...p,
        assigned_staff: splitTasks
          ? (itemStaffMap[p.sku] || draft.staff || "Semua Staf Lapangan")
          : (draft.staff || "Semua Staf Lapangan"),
      }));
      const primaryStaff = splitTasks
        ? (assignedProducts.find((p) => p.assigned_staff && p.assigned_staff !== "Semua Staf Lapangan")?.assigned_staff || "Semua Staf Lapangan")
        : (draft.staff || "Semua Staf Lapangan");
      const result = await onCreate({ ...draft, staff: primaryStaff, splitTasks, products: assignedProducts });
      if (result?.error) {
        setError(result.error);
        setBusy(false);
      }
    } catch (err) {
      setError(err?.message || "Gagal membuat outbound.");
      setBusy(false);
    }
  }
  return <>
    <ol className="outbound-steps dashboard-card">{["Order & Items", "Picking", "Created"].map((label, index) => <li key={label} className={index <= stage ? "reached" : ""} aria-current={stage === index ? "step" : void 0}><span>{index < stage ? "\u2713" : index + 1}</span><strong>{label}</strong></li>)}</ol>
    {stage === 0 ? <div className="outbound-form-grid"><div style={{ display: "grid", gap: 16 }}><section className="dashboard-card outbound-panel"><h2>Order information</h2>
    <div className="outbound-fields"><label>{type?.label || "Destination"} *{draft.type === "Customer order" && buyers.length > 0 ? (
      <div style={{ position: "relative" }}>
        <input
          type="text"
          autoComplete="off"
          placeholder="Cari atau pilih buyer..."
          aria-label="Outbound destination"
          value={draft.destination}
          style={{ paddingRight: 36 }}
          onFocus={() => setBuyerOpen(true)}
          onBlur={() => setTimeout(() => setBuyerOpen(false), 150)}
          onChange={(e) => {
            change("destination", e.target.value);
            setBuyerOpen(true);
          }}
        />
        <button
          type="button"
          aria-label="Toggle daftar buyer"
          onMouseDown={(e) => {
            e.preventDefault();
            setBuyerOpen((prev) => !prev);
          }}
          style={{
            position: "absolute",
            right: 6,
            top: "50%",
            transform: "translateY(-50%)",
            width: 28,
            height: 28,
            border: 0,
            background: "transparent",
            color: "var(--susuno-muted, #596153)",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points={buyerOpen ? "18 15 12 9 6 15" : "6 9 12 15 18 9"} />
          </svg>
        </button>
        {buyerOpen && (() => {
          const q = (draft.destination || "").trim().toLowerCase();
          const matches = buyers.filter((b) => {
            const pic = b.pic_name || b.pic || b.contact_person || b.contactName || "";
            const label = `${b.name || ""} ${b.company || ""} ${pic}`.toLowerCase();
            return !q || label.includes(q);
          }).slice(0, 8);
          if (!matches.length) return null;
          return (
            <ul
              role="listbox"
              aria-label="Rekomendasi buyer"
              style={{
                position: "absolute",
                top: "calc(100% + 4px)",
                left: 0,
                right: 0,
                zIndex: 200,
                margin: 0,
                padding: 4,
                listStyle: "none",
                background: "var(--susuno-bg-surface, #ffffff)",
                border: "1px solid var(--susuno-border, #dfe4d9)",
                borderRadius: 10,
                boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
                maxHeight: 220,
                overflowY: "auto",
              }}
            >
              {matches.map((b) => {
                const label = b.name || b.company;
                const pic = b.pic_name || b.pic || b.contact_person || b.contactName || "";
                const extra = b.company && b.name && b.company !== b.name ? b.company : (b.city || b.phone || "");
                const sub = [pic ? `PIC: ${pic}` : "", extra].filter(Boolean).join(" · ");
                return (
                  <li key={b.id || label}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        change("destination", label);
                        setBuyerOpen(false);
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        border: "none",
                        boxShadow: "none",
                        outline: "none",
                        margin: 0,
                        minHeight: 0,
                        background: "transparent",
                        padding: "8px 12px",
                        borderRadius: 8,
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                      }}
                    >
                      <strong style={{ fontSize: 13, color: "var(--susuno-ink, #191d17)" }}>{label}</strong>
                      {sub && <small style={{ fontSize: 11, color: "var(--susuno-muted, #596153)" }}>{sub}</small>}
                    </button>
                  </li>
                );
              })}
            </ul>
          );
        })()}
      </div>
    ) : (
      <input type="text" autoComplete="off" placeholder="Enter destination name" aria-label="Outbound destination" value={draft.destination} disabled={!type} onChange={(e) => change("destination", e.target.value)} />
    )}</label>{(() => {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const minDt = new Date(now.getTime() + 30 * 60 * 1000);
      const minTimeToday = minDt.getFullYear() === now.getFullYear() && minDt.getMonth() === now.getMonth() && minDt.getDate() === now.getDate()
        ? `${String(minDt.getHours()).padStart(2, "0")}:${String(minDt.getMinutes()).padStart(2, "0")}`
        : "23:59";
      const isToday = draft.date === todayStr;
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label>
            Requested ship date *
            <input
              aria-label="Requested ship date"
              type="date"
              min={todayStr}
              value={draft.date}
              onChange={(e) => {
                const nextDate = e.target.value;
                change("date", nextDate);
                if (nextDate === todayStr && draft.time && draft.time < minTimeToday) {
                  setError(`Waktu pengiriman hari ini minimal 30 menit dari sekarang (${minTimeToday}).`);
                }
              }}
            />
          </label>
          <label>
            Requested ship time *
            {(() => {
              const [selH = "", selM = ""] = (draft.time || "").split(":");
              const minH = minDt.getHours();
              const minM = minDt.getMinutes();
              return (
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 6, alignItems: "center" }}>
                  <select
                    aria-label="Requested ship hour"
                    value={selH}
                    disabled={!draft.date}
                    style={{
                      color: !draft.date ? "#94a3b8" : "var(--susuno-ink, #191d17)",
                      fontWeight: 600,
                      background: "var(--susuno-bg-surface, #ffffff)",
                    }}
                    onChange={(e) => {
                      const nextH = e.target.value;
                      if (!nextH) {
                        change("time", "");
                        return;
                      }
                      let nextM = selM || "00";
                      if (isToday && Number(nextH) === minH && Number(nextM) < minM) {
                        nextM = String(minM).padStart(2, "0");
                      }
                      change("time", `${nextH}:${nextM}`);
                    }}
                  >
                    <option value="" style={{ color: "#596153" }}>Jam</option>
                    {Array.from({ length: 24 }, (_, h) => {
                      const hh = String(h).padStart(2, "0");
                      const disabled = isToday && h < minH;
                      return (
                        <option
                          key={hh}
                          value={hh}
                          disabled={disabled}
                          style={{
                            color: disabled ? "#94a3b8" : "#191d17",
                            background: disabled ? "#f1f5f9" : "#ffffff",
                            fontWeight: disabled ? 400 : 600,
                          }}
                        >
                          {hh}
                        </option>
                      );
                    })}
                  </select>
                  <span style={{ fontWeight: 700, color: "var(--susuno-ink, #191d17)" }}>:</span>
                  <select
                    aria-label="Requested ship minute"
                    value={selM}
                    disabled={!draft.date || !selH}
                    style={{
                      color: (!draft.date || !selH) ? "#94a3b8" : "var(--susuno-ink, #191d17)",
                      fontWeight: 600,
                      background: "var(--susuno-bg-surface, #ffffff)",
                    }}
                    onChange={(e) => {
                      const nextM = e.target.value;
                      if (!nextM) {
                        change("time", "");
                        return;
                      }
                      change("time", `${selH}:${nextM}`);
                    }}
                  >
                    <option value="" style={{ color: "#596153" }}>Mnt</option>
                    {Array.from({ length: 60 }, (_, m) => {
                      const mm = String(m).padStart(2, "0");
                      const disabled = isToday && Number(selH) === minH && m < minM;
                      return (
                        <option
                          key={mm}
                          value={mm}
                          disabled={disabled}
                          style={{
                            color: disabled ? "#94a3b8" : "#191d17",
                            background: disabled ? "#f1f5f9" : "#ffffff",
                            fontWeight: disabled ? 400 : 600,
                          }}
                        >
                          {mm}
                        </option>
                      );
                    })}
                  </select>
                </div>
              );
            })()}
          </label>
          {isToday && draft.time && draft.time < minTimeToday && (
            <p role="alert" className="field-error" style={{ gridColumn: "1 / -1", margin: 0 }}>
              Waktu pengiriman hari ini minimal 30 menit dari sekarang ({minTimeToday}).
            </p>
          )}
        </div>
      );
    })()}<label>Dok Tujuan<select value={draft.dock} onChange={(e) => change("dock", e.target.value)}>{dockOptions.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label><label>Priority<select value={draft.priority} onChange={(e) => change("priority", e.target.value)}>{["Normal", "High", "Urgent"].map((value) => <option key={value}>{value}</option>)}</select></label><label className="outbound-wide">Notes<textarea placeholder="Add handling or delivery instructions..." value={draft.notes} maxLength={2e3} onChange={(e) => change("notes", e.target.value)} /></label></div></section>
    <section className="dashboard-card outbound-panel"><h2>Select inventory</h2><input className="outbound-item-search" aria-label="Search outbound inventory" placeholder="⌕ Search product, SKU, or rack..." value={query} onChange={(e) => setQuery(e.target.value)} /><div className="inbound-table-wrap outbound-items-table"><table><thead><tr><th>Product</th><th>Harga Jual</th><th>Available</th><th>Quantity</th></tr></thead><tbody>{filtered.map((item) => {
      return <tr key={item.sku}><td style={{ whiteSpace: "normal", minWidth: 180 }}><strong>{item.name}</strong><small>Type: {typeOf(item)}</small><small>{item.sku}</small></td><td>{formatCurrency(Number(item.price) || 0)}</td><td>{item.current}</td><td><input type="number" min="0" max={item.current} step="1" disabled={item.current <= 0} aria-label={`Quantity ${item.sku}`} value={quantities[item.sku] ?? ""} placeholder={item.current <= 0 ? "No stock" : "0"} onChange={(e) => {
    const rawVal = e.target.value;
    setQuantities((current) => ({ ...current, [item.sku]: rawVal }));
    const num = Number(rawVal);
    if (rawVal.trim() !== "" && Number.isFinite(num) && num > 0) {
      const message = validateOutboundItems([{ sku: item.sku, quantity: num }], inventory);
      setError(message);
      if (!message) {
        setSelected((current) => (current.includes(item.sku) ? current : [...current, item.sku]));
      } else {
        setSelected((current) => current.filter((sku) => sku !== item.sku));
      }
    } else {
      setError("");
      setSelected((current) => current.filter((sku) => sku !== item.sku));
    }
  }} /></td></tr>;
    })}{!filtered.length && <tr><td colSpan="4">No matching products.</td></tr>}</tbody></table></div></section></div>
    <aside className="dashboard-card outbound-panel outbound-side"><h2>Order summary</h2><dl className="outbound-summary-rows" style={{ marginBottom: 10 }}><div><dt>Selected products</dt><dd>{selected.length}</dd></div></dl>{products.length > 0 && <ul style={{ listStyle: "none", margin: "0 0 12px", padding: "10px 0", borderTop: "1px solid var(--susuno-border, #dfe4d9)", borderBottom: "1px solid var(--susuno-border, #dfe4d9)", display: "grid", gap: 8 }}>{products.map((row) => <li key={row.sku} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, fontSize: 13 }}><span style={{ minWidth: 0 }}><strong style={{ display: "block", color: "var(--susuno-ink, #191d17)" }}>{row.name || row.sku}</strong><small style={{ color: "var(--susuno-muted, #596153)" }}>{row.sku} · {row.quantity} {row.unit || "pcs"}</small></span><span style={{ fontWeight: 600, whiteSpace: "nowrap", color: "var(--susuno-ink, #191d17)" }}>{formatCurrency((Number(row.quantity) || 0) * (Number(row.price) || 0))}</span></li>)}</ul>}<dl className="outbound-summary-rows"><div><dt>Total units</dt><dd>{units}</dd></div><div><dt>Total Harga Jual</dt><dd>{formatCurrency(totalValue)}</dd></div></dl><p className="outbound-muted">Inventory is not deducted until the shipment is confirmed.</p><button className="inbound-primary" disabled={!selected.length} onClick={next}>Lanjut ke Picking</button></aside></div> : <section className="dashboard-card outbound-panel outbound-review"><h2>Ringkasan Picking</h2><dl className="outbound-review-summary">{[["Type", draft.type], ["Destination", draft.destination], ["Dok Tujuan", dockOptions.find((d) => d.value === draft.dock)?.label || `Dok ${draft.dock || "1"}`], ["Reference", draft.reference || "Automatically generated"], ["Ship date", `${outboundDate(draft.date)} \xB7 ${draft.time}`]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, margin: "18px 0 12px" }}><h2 style={{ margin: 0 }}>Item Picking &amp; Penugasan Staf</h2><div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><div className="task-mode-toggle" role="group" aria-label="Mode Penugasan Item" title="Pisah: tugas per item | Gabung: jadikan satu tugas"><button type="button" aria-pressed={splitTasks} className={`task-mode-btn${splitTasks ? " is-active" : ""}`} onClick={() => { setSplitTasks(true); setItemStaffMap((prev) => { const nextMap = { ...prev }; for (const p of products) { if (!nextMap[p.sku]) nextMap[p.sku] = draft.staff || "Semua Staf Lapangan"; } return nextMap; }); }}>Pisah</button><button type="button" aria-pressed={!splitTasks} className={`task-mode-btn${!splitTasks ? " is-active" : ""}`} onClick={() => setSplitTasks(false)}>Gabung</button></div>{!splitTasks && <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600 }}><span>Staf Bertugas:</span><select value={draft.staff} onChange={(e) => change("staff", e.target.value)} style={{ padding: "4px 8px", borderRadius: 6, border: "1.5px solid #d4dec3", background: "#ffffff", color: "#191d17", fontSize: 11, fontWeight: 600, cursor: "pointer", maxWidth: 160 }}><option value="Semua Staf Lapangan">Semua Staf</option>{staffOptions.map((acc) => { const name = acc.fullName || acc.name; return <option key={acc.id || name} value={name}>{name}</option>; })}</select></label>}</div></div><div className="inbound-table-wrap"><table><thead><tr><th>Product</th><th>Rack</th><th>Harga Jual</th><th>Available</th><th>Quantity</th><th>Staf Bertugas</th><th>Subtotal</th></tr></thead><tbody>{products.map((row) => { const rackInfo = formatRackSummary(row.rack); const rowStaff = splitTasks ? (itemStaffMap[row.sku] || draft.staff || "Semua Staf Lapangan") : (draft.staff || "Semua Staf Lapangan"); return <tr key={row.sku}><td><strong>{row.name}</strong><small>Type: {typeOf(row)}</small></td><td title={rackInfo.full} style={{ whiteSpace: "normal", minWidth: 160 }}>{rackInfo.summary}</td><td>{formatCurrency(Number(row.price) || 0)}</td><td>{row.current}</td><td>{row.quantity}</td><td>{splitTasks ? <select aria-label={`Staf Bertugas ${row.sku}`} value={rowStaff} onChange={(e) => setItemStaffMap((prev) => ({ ...prev, [row.sku]: e.target.value }))} style={{ padding: "4px 8px", borderRadius: 6, border: "1.5px solid #d4dec3", background: "#ffffff", color: "#191d17", fontSize: 11, fontWeight: 600, cursor: "pointer", maxWidth: 160 }}><option value="Semua Staf Lapangan">Semua Staf</option>{staffOptions.map((acc) => { const name = acc.fullName || acc.name; return <option key={acc.id || name} value={name}>{name}</option>; })}</select> : <span>{rowStaff === "Semua Staf Lapangan" ? "Semua Staf" : rowStaff}</span>}</td><td>{formatCurrency((Number(row.quantity) || 0) * (Number(row.price) || 0))}</td></tr>; })}</tbody></table></div>{draft.notes && <p className="outbound-muted">Notes: {draft.notes}</p>}<div className="inbound-form-actions"><button className="inbound-secondary" onClick={() => {
    onStage(0);
    setError("");
  }}>Back</button><button className="inbound-primary" disabled={busy} onClick={create}>{busy ? "Creating..." : "Create Outbound"}</button></div></section>}
    {error && <p role="alert" className="field-error outbound-error">{error}</p>}
    <button className="dashboard-link outbound-back" onClick={stage === 0 ? onCancel : () => {
    onStage(stage - 1);
    setError("");
  }}>‹ {stage === 0 ? "Back to Outbound" : "Back"}</button>
  </>;
}
export {
  CreateOutbound as default
};

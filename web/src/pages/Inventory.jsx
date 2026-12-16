import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import { formatNumber } from "../utils/formatters.js";
import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import Icon from "../components/DashboardIcon.jsx";
import MetricCard from "../components/MetricCard.jsx";
import InventoryProductPanel from "../components/InventoryProductPanel.jsx";
import MovementExport from "../components/MovementExport.jsx";
import Warehouse3DCanvas from "../features/warehouse-layout/components/Warehouse3DCanvas.jsx";
import LocationInspectorModal from "../features/warehouse-layout/components/LocationInspectorModal.jsx";
import {
  LAYOUT_API_BASE_URL as API_BASE_URL,
  getLayoutAuthHeaders,
} from "../features/warehouse-layout/utils/layoutApi.js";
import { categories, stockStatus } from "../data/inventory.js";
import { computeWarehouseCapacity } from "../utils/warehouseCapacity.js";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../features/warehouse-layout/styles/warehouseLayout.css";

function extractSlotCodes(item) {
  if (!item) return [];
  const raw = String(item.rack || item.slot || item.location_code || "").trim();
  if (!raw || raw.toLowerCase() === "unassigned" || raw === "-") return [];
  return raw
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t && t !== "UNASSIGNED" && t !== "-");
}
function Inventory({ manager, warehouse, items, movements, onSave, onNavigate, onReport, onSignOut, initialRequest = null, shipments = [] }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState(initialRequest?.sku || ""), [category, setCategory] = useState("All Categories"), [status, setStatus] = useState("All Stock Status"), [location, setLocation] = useState("All Warehouses"), [sort, setSort] = useState("default"), [page, setPage] = useState(1), [selected, setSelected] = useState(initialRequest?.sku || null), [mode, setMode] = useState(initialRequest?.kind === "location" || initialRequest?.kind === "reorder" ? "edit" : "overview"), [navOpen, setNavOpen] = useState(false), [exporting, setExporting] = useState(false), [notice, setNotice] = useState(initialRequest?.kind === "report" ? "" : initialRequest?.kind === "location" ? "Location review: inspect the product rack and available stock. Editing the rack updates its primary location; per-rack quantity transfers are not connected yet." : initialRequest?.kind === "reorder" ? "Reorder review: inspect and update this product\u2019s reorder level." : initialRequest ? "Restock review: inspect current stock and reorder level for this product." : "");
  const [safetyStockItem, setSafetyStockItem] = useState(null);
  const [safetyStockInput, setSafetyStockInput] = useState('');
  const [safetyStockError, setSafetyStockError] = useState('');
  const [viewMode, setViewMode] = useState("table");
  const [layoutSnapshot, setLayoutSnapshot] = useState(null);
  const [loadingLayout, setLoadingLayout] = useState(false);
  const [layoutError, setLayoutError] = useState("");
  const [inspectorModalOpen, setInspectorModalOpen] = useState(false);
  const [selectedLocationIdForInspection, setSelectedLocationIdForInspection] = useState(null);
  const [selectedRackForInspection, setSelectedRackForInspection] = useState(null);
  const [inspectorHeight, setInspectorHeight] = useState(210);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef(null);
  const cachedProductRef = useRef(null);
  const canvas3dApiRef = useRef(null);

  const loadWarehouse3DLayout = useCallback(async () => {
    if (warehouse?.layout && Array.isArray(warehouse.layout.racks)) {
      setLayoutSnapshot(warehouse.layout);
    }
    setLoadingLayout(true);
    setLayoutError("");
    try {
      let whId = warehouse?.id ?? warehouse?.layout?.warehouse?.id ?? null;
      if (!whId) {
        const whRes = await fetch(`${API_BASE_URL}/warehouse-layout/warehouses`, {
          headers: getLayoutAuthHeaders(),
        });
        if (whRes.ok) {
          const whJson = await whRes.json().catch(() => ({}));
          const list = Array.isArray(whJson.data) ? whJson.data : [];
          if (list.length > 0) {
            const targetName = String(warehouse?.warehouseName || warehouse?.name || "").trim().toLowerCase();
            const targetCode = String(warehouse?.warehouseCode || warehouse?.code || "").trim().toLowerCase();
            const matched =
              (targetName && list.find((w) => String(w.name || "").trim().toLowerCase() === targetName)) ||
              (targetCode && list.find((w) => String(w.code || "").trim().toLowerCase() === targetCode)) ||
              list.find((w) => String(w.code || "").trim().toUpperCase() === "WH-MAIN") ||
              list.find((w) => String(w.name || "").trim().toLowerCase() === "main warehouse") ||
              list.find(
                (w) =>
                  !/^WH-(API|DIFF|PERF|GEN|PATH|STRUCT|SNAP)/i.test(String(w.code || "")) &&
                  !/\b(test|benchmark)\b/i.test(String(w.name || ""))
              ) ||
              list[0];
            whId = matched?.id ?? null;
          }
        }
      }
      if (!whId) {
        if (!warehouse?.layout) {
          setLayoutError("Data gudang belum tersedia untuk tampilan 3D.");
        }
        return;
      }
      const res = await fetch(`${API_BASE_URL}/warehouse-layout/warehouses/${encodeURIComponent(whId)}/layout?_t=${Date.now()}`, {
        headers: getLayoutAuthHeaders(),
      });
      if (!res.ok) {
        if (!warehouse?.layout) {
          setLayoutError(`Gagal memuat tata letak 3D gudang (HTTP ${res.status}).`);
        }
        return;
      }
      const json = await res.json().catch(() => ({}));
      const data = json?.data ?? null;
      if (!data) {
        if (!warehouse?.layout) {
          setLayoutError("Gagal memuat tata letak 3D gudang.");
        }
        return;
      }
      setLayoutSnapshot(data);
    } catch (err) {
      if (!warehouse?.layout) {
        setLayoutError(err?.message || "Gagal memuat tata letak 3D gudang.");
      }
    } finally {
      setLoadingLayout(false);
    }
  }, [warehouse?.id, warehouse?.layout, warehouse?.warehouseName, warehouse?.name, warehouse?.warehouseCode, warehouse?.code]);

  useEffect(() => {
    loadWarehouse3DLayout();
  }, [loadWarehouse3DLayout]);

  useEffect(() => {
    if (viewMode === "3d") {
      loadWarehouse3DLayout();
    } else {
      setInspectorModalOpen(false);
    }
  }, [viewMode, loadWarehouse3DLayout]);

  function openSafetyStock(item, event) {
    if (event) event.stopPropagation();
    setSafetyStockItem(item);
    setSafetyStockInput(String(item.reorder || 15));
    setSafetyStockError('');
  }

  async function handleSaveSafetyStock(e) {
    if (e) e.preventDefault();
    const val = Number(safetyStockInput);
    if (!safetyStockInput || !Number.isSafeInteger(val) || val < 1) {
      setSafetyStockError('Safety stock harus berupa angka bulat positif minimal 1.');
      return;
    }
    try {
      await onSave({
        ...safetyStockItem,
        reorder: val,
        reason: `Penyesuaian batas safety stock menjadi ${val} ${safetyStockItem.unit || 'pcs'}`,
      });
      setNotice(`Safety stock untuk "${safetyStockItem.name}" (${safetyStockItem.sku}) berhasil diubah menjadi ${val} ${safetyStockItem.unit || 'pcs'}.`);
      setSafetyStockItem(null);
    } catch (err) {
      setSafetyStockError(err.message || 'Gagal menyimpan safety stock.');
    }
  }
  // Pisahkan produk aktif yang sah di inventaris gudang vs barang yang masih dalam proses Inbound
  const activeInventoryItems = items.filter((item) => {
    if (item.is_in_inventory === false) return false;
    if (item.current === 0 && (!item.location_id || item.rack === 'Unassigned' || item.rack === 'Dock Staging') && item.pending_inbound) {
      return false;
    }
    return true;
  });

  const pendingInboundItems = items.filter((item) => !activeInventoryItems.includes(item));

  const allUniqueRacks = Array.from(new Set(activeInventoryItems.map((i) => i.rack).filter(Boolean)));
  const panelFocus = useRef(null), panelTrigger = useRef(null);
  const warehouses = [...new Set(activeInventoryItems.map((item) => item.warehouse))];
  const filtered = activeInventoryItems.filter((item) => `${item.name} ${item.sku} ${item.supplier} ${item.rack}`.toLowerCase().includes(query.toLowerCase()) && matchesText(category, item.category, "All Categories") && (status === "All Stock Status" || stockStatus(item) === status) && matchesText(location, item.warehouse, "All Warehouses")).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "stock-low" ? a.current - b.current : sort === "stock-high" ? b.current - a.current : 0);
  const pages = Math.max(1, Math.ceil(filtered.length / 9)), visible = filtered.slice((page - 1) * 9, page * 9);
  const currentProduct = activeInventoryItems.find((item) => item.sku === selected);
  if (currentProduct) {
    cachedProductRef.current = currentProduct;
  }
  const displayProduct = currentProduct || (isClosing ? cachedProductRef.current : null);
  const product = displayProduct;

  const highlightedSlotCodes = useMemo(() => {
    if (currentProduct) {
      return extractSlotCodes(currentProduct);
    }
    if (viewMode === "3d" && query.trim()) {
      const codes = new Set();
      filtered.forEach((item) => {
        extractSlotCodes(item).forEach((c) => codes.add(c));
      });
      return Array.from(codes);
    }
    return [];
  }, [currentProduct, viewMode, query, filtered]);

  const handleViewProductIn3D = useCallback((targetProduct, racksList = []) => {
    if (!targetProduct) return;
    setSelected(targetProduct.sku);
    setViewMode("3d");
    const firstToken = String(racksList?.[0] || extractSlotCodes(targetProduct)[0] || "").trim().toUpperCase();
    if (firstToken && layoutSnapshot?.racks?.length && canvas3dApiRef.current?.focusEntity) {
      const matchedRack = layoutSnapshot.racks.find((r) => {
        const rc = String(r.rack_code || "").trim().toUpperCase();
        const ac = String(r.aisle_code || "").trim().toUpperCase();
        return (
          firstToken === rc ||
          firstToken.startsWith(`${rc}-`) ||
          (ac && firstToken.startsWith(`${ac}-${rc}-`))
        );
      });
      if (matchedRack) {
        setTimeout(() => canvas3dApiRef.current?.focusEntity(matchedRack), 80);
      }
    }
  }, [layoutSnapshot]);
  useEffect(() => setPage(1), [query, category, status, location, sort]);
  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);
  useEffect(() => {
    if (selected && !isClosing) panelFocus.current?.querySelector("button")?.focus();
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (selected) {
        currentUrl.searchParams.set("sku", selected);
      } else {
        currentUrl.searchParams.delete("sku");
      }
      if (currentUrl.pathname === "/inventory") {
        window.history.replaceState(null, "", currentUrl.pathname + currentUrl.search);
      }
    }
  }, [selected, isClosing]);
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (initialRequest && mode === "edit") panelFocus.current?.querySelector(initialRequest.kind === "location" ? 'input[name="rack"]' : 'input[name="reorder"]')?.focus();
  }, [initialRequest, mode]);
  function close() {
    if (isClosing) return;
    setIsClosing(true);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setSelected(null);
      setIsClosing(false);
      setExporting(false);
      panelTrigger.current?.focus();
    }, 240);
  }
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 2000);
    return () => clearTimeout(t);
  }, [notice]);
  function select(item, event) {
    if (selected === item.sku && !isClosing) {
      close();
      return;
    }
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setIsClosing(false);
    panelTrigger.current = event.currentTarget;
    setSelected(item.sku);
    setMode("overview");
    setNotice("");
  }
  function navigate(label) {
    if (label === "Warehouse Layout") {
      onNavigate?.("warehouse-layout");
      return;
    }
    if (label === "Staff Management" || label === "Settings") {
      onNavigate(label === "Settings" ? "settings" : "staff-management");
      return;
    }
    if (label === "Dashboard") onNavigate("dashboard");
    else if (label === "Inbound") onNavigate("inbound");
    else if (label === "Outbound") onNavigate("outbound");
    else if (label === "Reports" || label === "Audit Trail") onNavigate(label === "Reports" ? "reports" : "audit-trail");
    else if (label === "Purchase Orders") onNavigate("purchase-orders");
    else if (label === "Suppliers") onNavigate("suppliers");
    else if (label === "Buyers") onNavigate("buyers");
    else if (label === "AI Insight") onNavigate("ai-insight");
    else if (label !== "Inventory") setNotice(`${label} will be connected after its design is implemented.`);
  }
  const countFor = (array, value) => array.filter((item) => stockStatus(item) === value).length;
  const inStockCount = countFor(activeInventoryItems, "In Stock");
  const lowStockCount = countFor(activeInventoryItems, "Low") + countFor(activeInventoryItems, "Critical");
  const outOfStockCount = countFor(activeInventoryItems, "Out of Stock");
  const { usedSlots, totalSlots, usedPercent, availableSlots } = useMemo(
    () =>
      computeWarehouseCapacity({
        activeInventory: activeInventoryItems,
        warehouse,
        layoutSnapshot,
      }),
    [activeInventoryItems, warehouse, layoutSnapshot]
  );
  const summaries = [
    [t("dashboard.totalProducts"), activeInventoryItems.length, "box", "green"],
    [t("dashboard.inStock"), inStockCount, "box", "green"],
    [t("dashboard.lowStock"), lowStockCount, "warning", "rose"],
    [t("dashboard.outOfStock"), outOfStockCount, "close", "rose"]
  ];
  return <div className="dashboard-layout"><DashboardSidebar activePage="Inventory" warehouseName={warehouse?.warehouseName || "Main Warehouse"} onNavigate={navigate} open={navOpen} onClose={() => setNavOpen(false)} /><div className="dashboard-main"><WarehouseHeader onViewProfile={() => onNavigate("settings-profile")} manager={manager} search={query} onSearch={setQuery} onMenu={() => setNavOpen(true)} onSignOut={onSignOut} onNavigate={onNavigate} shipments={shipments} /><main className={`dashboard-content inventory-content${viewMode === "3d" ? " is-3d-mode" : ""}`} style={{ paddingBottom: inspectorModalOpen ? inspectorHeight + 16 : undefined, ...(viewMode === "3d" ? { height: "calc(100vh - 64px)", overflow: "hidden", ...(inspectorModalOpen && product ? { paddingTop: 10 } : {}) } : {}) }}><div className={`inventory-grid${product ? " with-panel" : ""}`}><div className="inventory-primary"><div className="dashboard-intro" style={inspectorModalOpen && product ? { marginBottom: 8 } : undefined}><div>{!(inspectorModalOpen && product) && <p>WAREHOUSE OPERATIONS</p>}<h1>{t("inventory.title")}</h1>{!(inspectorModalOpen && product) && <p className="inventory-description">{t("inventory.subtitle")}</p>}</div><div className="dashboard-date"><p>{new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(/* @__PURE__ */ new Date())}</p><p>{warehouse?.warehouseName || "Main Warehouse"}</p></div><div className="dashboard-intro-actions"><div className="inventory-view-toggle" role="tablist" aria-label="Mode tampilan inventori"><button type="button" role="tab" aria-selected={viewMode === "table"} className={viewMode === "table" ? "active" : ""} onClick={() => setViewMode("table")}>Tabel</button><button type="button" role="tab" aria-selected={viewMode === "3d"} className={viewMode === "3d" ? "active" : ""} onClick={() => setViewMode("3d")}>Visual 3D</button></div></div></div>

 {viewMode === "table" && <section className="susuno-metrics" aria-label={t("inventory.title")}>{summaries.map(([label, value, icon, tone]) => <MetricCard key={label} label={label} value={formatNumber(value)} icon={icon} tone={tone} />)}</section>}
 {viewMode === "table" && totalSlots > 0 && (
   <section className="dashboard-card capacity-card inventory-capacity-card" aria-label={t("dashboard.warehouseCapacity")}>
     <div className="card-heading">
       <h2>{t("dashboard.warehouseCapacity")}</h2>
     </div>
     <div className="capacity-value">
       <progress value={usedSlots} max={totalSlots || 1} aria-label={t("dashboard.warehouseCapacity")} />
       <strong>{usedPercent}%</strong>
     </div>
     <div className="capacity-details">
       <span>
         <i className="in-dot" />{t("dashboard.used")} <strong>{formatNumber(usedSlots)} slot</strong>
       </span>
       <span>
         <i className="available-dot" />{t("dashboard.available")} <strong>{formatNumber(availableSlots)} slot</strong>
       </span>
       <span>{t("dashboard.total")} <strong>{formatNumber(totalSlots)} slot</strong></span>
     </div>
   </section>
 )}
 {pendingInboundItems.length > 0 && (
   <div
     style={{
       background: '#fffbeb',
       border: '1px solid #fde68a',
       borderRadius: '12px',
       padding: '12px 18px',
       display: 'flex',
       alignItems: 'center',
       justifyContent: 'space-between',
       marginBottom: '16px',
       gap: '12px',
       flexWrap: 'wrap'
     }}
   >
     <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
       <span style={{ fontSize: '20px' }}>⏳</span>
       <div>
         <strong style={{ fontSize: '13px', color: '#92400e', display: 'block' }}>
           {pendingInboundItems.length} Produk Masih dalam Proses Inbound
         </strong>
         <span style={{ fontSize: '12px', color: '#b45309' }}>
           Barang belum diinspeksi fisik, belum ditempatkan di rak (Putaway), atau belum di-ACC oleh Manager sehingga belum masuk ke stok aktif gudang.
         </span>
       </div>
     </div>
     <button
       type="button"
       className="inbound-secondary"
       style={{ fontSize: '12px', padding: '6px 14px', background: '#ffffff', borderColor: '#fde68a', color: '#92400e', fontWeight: 600 }}
       onClick={() => onNavigate('inbound')}
     >
       Buka Modul Inbound ›
     </button>
   </div>
 )}
 {viewMode === "3d" ? (
   <section className="inventory-3d-shell dashboard-card" aria-label="Visual 3D Inventori">
     <div className="inventory-3d-toolbar">
       <div className="inventory-3d-toolbar-left">
         <div className="inventory-filter-search" style={{ minWidth: 220, background: "#ffffff" }}>
           <Icon name="search" />
           <input
             aria-label="Sorot produk di 3D"
             placeholder="Cari produk / SKU untuk sorot slot..."
             value={query}
             onChange={(e) => setQuery(e.target.value)}
           />
         </div>
         <select
           aria-label="Pilih produk untuk disorot di 3D"
           value={selected || ""}
           onChange={(e) => {
             const sku = e.target.value || null;
             setSelected(sku);
             if (sku) {
               const picked = activeInventoryItems.find((i) => i.sku === sku);
               if (picked) handleViewProductIn3D(picked, extractSlotCodes(picked));
             }
           }}
           className="inventory-3d-product-select"
         >
           <option value="">Sorot semua slot terisi ({activeInventoryItems.length} produk)</option>
           {activeInventoryItems.map((item) => (
             <option key={item.sku} value={item.sku}>
               {item.name} ({item.sku}) — {formatNumber(item.current)} {item.unit || "pcs"}
             </option>
           ))}
         </select>

       </div>
       <div className="inventory-3d-toolbar-right">
         <div className="inventory-3d-legend" aria-label="Legenda status slot">
           <span><i className="dot-occupied" />Terisi</span>
           <span><i className="dot-empty" />Kosong</span>
           <span><i className="dot-selected" />Disorot</span>
         </div>
         <div className="inventory-3d-camera-btns">
           <button type="button" onClick={() => canvas3dApiRef.current?.zoom("out")} title="Perkecil">−</button>
           <button type="button" onClick={() => canvas3dApiRef.current?.zoom("in")} title="Perbesar">+</button>
           <button type="button" onClick={() => canvas3dApiRef.current?.resetView()} title="Reset kamera">Reset</button>
         </div>
       </div>
     </div>

     <div className="inventory-3d-viewport" style={inspectorModalOpen ? { height: `calc(100vh - ${inspectorHeight + 215}px)` } : undefined}>
       {loadingLayout && !layoutSnapshot ? (
         <div className="inventory-3d-state">Memuat tampilan 3D gudang...</div>
       ) : layoutError ? (
         <div className="inventory-3d-state is-error">
           <span>{layoutError}</span>
           <button type="button" className="inbound-secondary" onClick={loadWarehouse3DLayout}>Coba Lagi</button>
         </div>
       ) : layoutSnapshot ? (
         <Warehouse3DCanvas
           apiRef={canvas3dApiRef}
           snapshot={layoutSnapshot}
           showGrid={false}
           showMeterGrid={false}
           showSlotGrid={false}
           inspectedLocationCode={inspectorModalOpen ? selectedLocationIdForInspection : null}
           highlightedSlotCodes={highlightedSlotCodes}
           onInspectLocation={(code) => {
             setSelectedRackForInspection(null);
             setSelectedLocationIdForInspection(code);
             setInspectorModalOpen(true);
           }}
           onInspectRack={(rackMeta) => {
             setSelectedLocationIdForInspection(null);
             setSelectedRackForInspection(rackMeta);
             setInspectorModalOpen(true);
           }}
         />
       ) : (
         <div className="inventory-3d-state">Layout 3D belum tersedia.</div>
       )}
     </div>
   </section>
 ) : (
   <section className="inventory-list dashboard-card" aria-label={t("inventory.title")}><div className="inventory-filters"><div className="inventory-filter-search"><Icon name="search" /><input aria-label={t("inventory.searchPlaceholder")} placeholder={t("inventory.searchPlaceholder")} value={query} onChange={(e) => setQuery(e.target.value)} /></div><input type="text" autoComplete="off" placeholder={t("inventory.allCategories")} aria-label={t("inventory.categoryCol")} value={category === "All Categories" ? "" : category} onChange={(e) => setCategory(e.target.value)} /><select aria-label={t("inventory.statusCol")} value={status} onChange={(e) => setStatus(e.target.value)}>{["All Stock Status", "Critical", "Low", "In Stock", "Out of Stock"].map((value) => <option key={value} value={value}>{value === "All Stock Status" ? t("inventory.allStatuses") : value}</option>)}</select><input type="text" autoComplete="off" placeholder={t("inventory.allRacks")} aria-label="Warehouse filter" value={location === "All Warehouses" ? "" : location} onChange={(e) => setLocation(e.target.value)} /><select aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)}><option value="default">Sort</option><option value="name">A-Z</option><option value="stock-low">Low-High</option><option value="stock-high">High-Low</option></select></div>

            <div className="inventory-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '48px', textAlign: 'center' }}>No</th>
                    {[t("inventory.productCol"), "SKU", t("inventory.categoryCol"), t("inventory.stockCol"), t("inventory.reorderCol"), t("suppliers.title"), t("inventory.statusCol"), t("inventory.actionsCol")].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item, index) => (
                    <tr key={item.sku} className={item.sku === selected ? "inventory-row-selected" : ""} onDoubleClick={(event) => select(item, event)}>
                      <td style={{ textAlign: 'center', color: '#737b6c', fontWeight: 600 }}>
                        {(page - 1) * 9 + index + 1}
                      </td>
                      <td>
                        <div className="inventory-product-cell">
                          <div className="inventory-thumb" onClick={(event) => select(item, event)} title={`Lihat detail & foto ${item.name}`}>
                            {item.image_url ? (
                              <img
                                src={item.image_url}
                                alt={item.name}
                                className="inventory-thumb-img"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                  if (e.target.nextElementSibling) e.target.nextElementSibling.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div className="inventory-thumb-fallback" style={{ display: item.image_url ? 'none' : 'flex' }}>
                              <Icon name="box" size={18} />
                            </div>
                          </div>
                          <div className="inventory-product-info">
                            <button className="inventory-product-link" onClick={(event) => select(item, event)}>
                              {item.name}
                            </button>
                            <span className="inventory-product-meta">{item.sku}</span>
                          </div>
                        </div>
                      </td>
                      <td>{item.sku}</td>
                      <td>{item.category}</td>
                      <td className={item.current < 10 ? "critical-text" : ""}>{formatNumber(item.current)}</td>
                      <td><strong>{formatNumber(item.reorder)}</strong></td>
                      <td>{item.supplier}</td>
                      <td>
                        <span className={`inventory-status status-${stockStatus(item).toLowerCase().replaceAll(" ", "-")}`}>
                          {stockStatus(item)}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className={`inventory-dots ${selected === item.sku ? 'active' : ''}`}
                          aria-label={`Buka detail dan aksi untuk ${item.name}`}
                          onClick={(event) => select(item, event)}
                          title="Buka panel detail & aksi produk"
                        >
                          •••
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!visible.length && (
                    <tr>
                      <td colSpan="9" className="inventory-empty">
                        {t("inventory.emptyMessage")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div><div className="inventory-pagination"><span>{filtered.length ? (page - 1) * 9 + 1 : 0}-{Math.min(page * 9, filtered.length)} / {filtered.length}</span><div>{Array.from({ length: pages }, (_, index) => <button key={index} className={page === index + 1 ? "active-page" : ""} aria-label={`Page ${index + 1}`} aria-current={page === index + 1 ? "page" : void 0} onClick={() => setPage(index + 1)}>{index + 1}</button>)}<button aria-label={t("common.next")} disabled={page === pages} onClick={() => setPage((current) => current + 1)}>›</button></div></div></section>
 )}
 </div>
 {product && <div ref={panelFocus} className={`inventory-panel-wrapper ${isClosing ? "is-closing" : "is-entering"}`} onKeyDown={(e) => {
    if (e.key === "Escape" && !exporting) close();
  }}><InventoryProductPanel key={product.sku} product={product} mode={mode} onMode={setMode} onClose={close} movements={movements} onReport={() => onReport(product.sku)} onExport={() => setExporting(true)} onOpenSafetyStock={() => openSafetyStock(product)} onViewIn3D={handleViewProductIn3D} onSave={async (draft) => {
    try {
      await onSave(draft);
      setMode("overview");
      setNotice("Changes saved to database.");
    } catch (err) {
      setNotice(err.message || "Gagal menyimpan perubahan produk.");
    }
  }} /></div>}</div>{notice && <p className="form-notice inventory-notice" role="status">{notice}</p>}</main></div>{exporting && <MovementExport product={product} movements={movements} onClose={() => setExporting(false)} />}
{safetyStockItem && (
  <div
    role="dialog"
    aria-modal="true"
    aria-labelledby="safety-stock-dialog-title"
    style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(15, 23, 42, 0.45)',
      backdropFilter: 'blur(3px)',
      display: 'grid',
      placeItems: 'center',
      zIndex: 600,
      padding: 16,
    }}
    onClick={(e) => {
      if (e.target === e.currentTarget) setSafetyStockItem(null);
    }}
  >
    <div
      style={{
        background: '#ffffff',
        borderRadius: 16,
        boxShadow: '0 12px 36px rgba(0,0,0,0.18)',
        width: '100%',
        maxWidth: 460,
        padding: 24,
        border: '1px solid #e2e8f0',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 id="safety-stock-dialog-title" style={{ margin: 0, fontSize: 18, color: 'var(--susuno-ink, #191d17)', fontWeight: 700 }}>
          {t("inventory.safetyStockTitle")}
        </h2>
        <button
          type="button"
          onClick={() => setSafetyStockItem(null)}
          style={{
            background: 'transparent',
            border: 'none',
            fontSize: 22,
            cursor: 'pointer',
            color: '#737b6c',
            lineHeight: 1,
            padding: 4,
          }}
          aria-label="Tutup dialog"
        >
          ×
        </button>
      </div>

      <p style={{ margin: '0 0 16px', fontSize: 13, color: '#555d4e', lineHeight: 1.5 }}>
        Atur batas minimum pengaman stok (<em>Safety Stock</em>) untuk produk ini. Sistem akan otomatis menandai status <em>Low / Critical</em> jika stok fisik berada di bawah batas ini.
      </p>

      <div
        style={{
          background: '#f8f9f5',
          border: '1px solid #dfe4d9',
          borderRadius: 10,
          padding: '12px 14px',
          marginBottom: 18,
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '8px 14px',
          fontSize: 12,
        }}
      >
        <div>
          <span style={{ display: 'block', color: '#737b6c', fontSize: 11 }}>Produk:</span>
          <strong style={{ color: '#191d17' }}>{safetyStockItem.name}</strong>
        </div>
        <div>
          <span style={{ display: 'block', color: '#737b6c', fontSize: 11 }}>SKU:</span>
          <code style={{ background: '#e2e8f0', padding: '2px 6px', borderRadius: 4, fontWeight: 700, color: '#1e293b' }}>
            {safetyStockItem.sku}
          </code>
        </div>
        <div>
          <span style={{ display: 'block', color: '#737b6c', fontSize: 11 }}>Stok Fisik Saat Ini:</span>
          <strong style={{ color: safetyStockItem.current < (safetyStockItem.reorder || 15) ? '#dc2626' : '#047857' }}>
            {formatNumber(safetyStockItem.current)} {safetyStockItem.unit || 'pcs'}
          </strong>
        </div>
        <div>
          <span style={{ display: 'block', color: '#737b6c', fontSize: 11 }}>Lokasi Rak:</span>
          <strong style={{ color: '#191d17' }}>{safetyStockItem.rack || 'A-01'}</strong>
        </div>
      </div>

      <form onSubmit={handleSaveSafetyStock}>
        <div style={{ marginBottom: 18 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
            Batas Safety Stock ({safetyStockItem.unit || 'pcs'}) <span style={{ color: '#dc2626' }}>*</span>
          </label>
          <div style={{ position: 'relative' }}>
            <input
              type="number"
              min="1"
              step="1"
              required
              autoFocus
              value={safetyStockInput}
              onChange={(e) => {
                setSafetyStockInput(e.target.value);
                setSafetyStockError('');
              }}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 8,
                border: '1.5px solid #449e8a',
                background: '#ffffff',
                color: '#191d17',
                fontSize: 14,
                fontWeight: 600,
                outline: 'none',
              }}
              placeholder="Contoh: 15"
            />
            <span
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: 12,
                color: '#737b6c',
                fontWeight: 600,
                pointerEvents: 'none',
              }}
            >
              {safetyStockItem.unit || 'pcs'}
            </span>
          </div>
        </div>

        {safetyStockError && (
          <p role="alert" className="field-error" style={{ margin: '0 0 14px', fontSize: 12 }}>
            {safetyStockError}
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            className="inbound-secondary"
            onClick={() => setSafetyStockItem(null)}
            style={{ minWidth: 90, height: 38, fontSize: 12 }}
          >
            Batal
          </button>
          <button
            type="submit"
            className="inbound-primary"
            style={{ minWidth: 150, height: 38, fontSize: 12 }}
          >
            Simpan Safety Stock
          </button>
        </div>
      </form>
    </div>
  </div>
)}
<LocationInspectorModal
  isOpen={inspectorModalOpen}
  locationId={selectedLocationIdForInspection}
  rackInfo={selectedRackForInspection}
  offsetRight={product ? 390 : 0}
  onClose={() => setInspectorModalOpen(false)}
  onHeightChange={setInspectorHeight}
  onStatusUpdated={(updatedLoc) => {
    setNotice(`Status ${updatedLoc.location_code} berhasil diperbarui.`);
    loadWarehouse3DLayout();
  }}
/>
</div>;
}
export {
  Inventory as default
};

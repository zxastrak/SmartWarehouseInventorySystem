import { typeOf, matchesText, findProduct, normaliseType, cleanText } from "../utils/productTypes.js";
import React, { useEffect, useRef, useState } from "react";
import PurchaseOrderFlow, { poFlowTitles } from "../components/PurchaseOrderFlow.jsx";
import DashboardSidebar from "../components/DashboardSidebar.jsx";
import ActionToast from "../components/ActionToast.jsx";
import WarehouseHeader from "../components/WarehouseHeader.jsx";
import { purchaseOrderStatuses } from "../data/purchaseOrders.js";
import { poTotal, poMoney, poDate, poToday, downloadPurchaseOrder } from "../utils/purchaseOrders.js";
import { categoriesApi } from "../utils/api.js";
import Icon from "../components/DashboardIcon.jsx";
import MetricCard from "../components/MetricCard.jsx";
import { useI18n } from "../i18n/I18nContext.jsx";
import "../styles/dashboard.css";
import "../styles/inventory.css";
import "../styles/inbound.css";
import "../styles/purchaseOrders.css";

function minPoSchedule(offsetMinutes = 30) {
  const now = new Date();
  const target = new Date(now.getTime() + offsetMinutes * 60000);
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const targetDate = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
  const targetTime = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
  return { todayStr, targetDate, targetTime, rollsToTomorrow: targetDate > todayStr };
}

function PurchaseOrders({
  manager,
  warehouse,
  orders = [],
  inventory = [],
  suppliers = [],
  onDecide,
  onCreate,
  onNavigate,
  onSignOut,
  racks,
  shipments,
  onReceive,
  onRevise,
  onOpenInbound,
  onMovements,
  initialOrderId = null,
  initialSupplier = null,
  initialDraft = null,
  onConsumeDraft,
}) {
  const { t, locale } = useI18n();
  const [view, setView] = useState(
    () =>
      ({ "In Transit": "track", "Partially Received": "partial", Overdue: "overdue", Received: "completed" })[
        orders.find((row) => row.id === initialOrderId)?.status
      ] || "details"
  );
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All Status");
  const [supplier, setSupplier] = useState("All Suppliers");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(initialOrderId);
  const [navOpen, setNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const [categories, setCategories] = useState([]);

  useEffect(() => {
    async function loadCategories() {
      try {
        const list = await categoriesApi.getAll();
        if (Array.isArray(list)) {
          setCategories(list);
        } else {
          setCategories([]);
        }
      } catch (err) {
        console.error("Failed to load categories in PurchaseOrders:", err);
      }
    }
    loadCategories();
  }, []);

  useEffect(() => {
    if (initialOrderId) {
      setSelected(initialOrderId);
    }
  }, [initialOrderId]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (selected) {
        currentUrl.searchParams.set("po", selected);
      } else {
        currentUrl.searchParams.delete("po");
      }
      if (currentUrl.pathname === "/purchase-orders") {
        window.history.replaceState(null, "", currentUrl.pathname + currentUrl.search);
      }
    }
  }, [selected]);

  const supplierOptions = Array.from(
    new Set([
      ...suppliers.map((s) => (typeof s === "string" ? s : s.name)?.trim()).filter(Boolean),
      ...inventory.map((i) => i.supplier?.trim()).filter(Boolean),
      ...orders.map((o) => o.supplier?.trim()).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const allKnownProducts = (() => {
    const map = new Map();
    // 1. Dari katalog resmi supplier (jika ada)
    (suppliers || []).forEach((s) => {
      (s.catalog || s.catalog_products || []).forEach((cp) => {
        const code = cp.sku || cp.code;
        if (code) {
          map.set(code.toLowerCase(), {
            sku: code,
            name: cp.name || code,
            category: cp.category || cp.category_name || "Electronics",
            price: Number(cp.cost_price ?? cp.price) || 0,
            supplier: s.name || "",
            supplier_id: s.id,
            min_order: Number(cp.min_order ?? cp.reorder_level ?? cp.reorder ?? 0),
            unit: cp.unit || "pcs",
          });
        }
      });
    });
    // 2. Dari inventory master gudang
    (inventory || []).forEach((p) => {
      if (p.sku) {
        const existing = map.get(p.sku.toLowerCase());
        const minVal = Number(p.min_order ?? p.reorder_level ?? p.reorder ?? existing?.min_order ?? 0);
        map.set(p.sku.toLowerCase(), {
          sku: p.sku,
          name: p.name || p.sku,
          category: p.category || "Electronics",
          price: Number(p.cost_price ?? p.price) || 0,
          supplier: p.supplier || existing?.supplier || "",
          supplier_id: p.supplier_id || existing?.supplier_id,
          min_order: minVal,
          unit: p.unit || existing?.unit || "pcs",
        });
      }
    });
    // 3. Dari riwayat order terdahulu
    (orders || []).forEach((o) => {
      (o.products || []).forEach((p) => {
        const code = p.code || p.sku;
        if (code && !map.has(code.toLowerCase())) {
          map.set(code.toLowerCase(), {
            sku: code,
            name: p.name || code,
            category: p.category || "Electronics",
            price: Number(p.unitPrice) || 0,
            supplier: o.supplier || "",
            min_order: Number(p.min_order ?? p.reorder_level ?? p.reorder ?? 0),
            unit: p.unit || "pcs",
          });
        }
      });
    });
    return Array.from(map.values());
  })();

  const [draft, setDraft] = useState(() => {
    const sched = minPoSchedule(30);
    return {
      supplier: "",
      expected: sched.targetDate,
      expectedTime: sched.targetTime,
      terms: "Net 30",
      reference: "",
      notes: "",
      products: [{ name: "", code: "", category: "Electronics", quantity: "", unitPrice: "", min_order: 0, unit: "pcs" }],
    };
  });

  const matchedSupplierObj = (suppliers || []).find(
    (s) => s.name?.toLowerCase().trim() === draft.supplier?.toLowerCase().trim()
  );

  const supplierProducts = draft.supplier
    ? allKnownProducts.filter((p) => {
        const byName = p.supplier?.toLowerCase().trim() === draft.supplier.toLowerCase().trim();
        const byId = matchedSupplierObj && p.supplier_id === matchedSupplierObj.id;
        return byName || byId;
      })
    : [];

  const otherProducts = draft.supplier
    ? allKnownProducts.filter((p) => !supplierProducts.some((sp) => sp.sku.toLowerCase() === p.sku.toLowerCase()))
    : allKnownProducts;

  const resultRef = useRef(null);
  const createRef = useRef(null);
  const lock = useRef(false);
  const order = orders.find((row) => row.id === selected);
  const linkedShipment = (shipments || []).find((s) => s.po === order?.id);
  const warehouseName = warehouse?.warehouseName || "Main Warehouse";

  const filtered = orders.filter(
    (row) =>
      `${row.id} ${row.supplier}`.toLowerCase().includes(query.trim().toLowerCase()) &&
      (status === "All Status" ||
        row.status === status ||
        (status === "Overdue" && !["Pending", "Rejected", "Received"].includes(row.status) && row.expected < poToday())) &&
      matchesText(supplier, row.supplier, "All Suppliers")
  );

  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const activePage = Math.min(page, pages);
  const visible = filtered.slice((activePage - 1) * 10, activePage * 10);
  const active = orders.filter((row) => !["Pending", "Rejected", "Received"].includes(row.status));
  const pending = orders.filter((row) => row.status === "Pending").length;
  const overdue = active.filter((row) => row.expected < poToday()).length;
  const monthly = orders
    .filter((row) => row.currency === "IDR" && row.created?.startsWith(poToday().slice(0, 7)) && row.status !== "Rejected")
    .reduce((sum, row) => sum + poTotal(row), 0);

  useEffect(() => setPage(1), [query, status, supplier]);

  useEffect(() => {
    if (result) resultRef.current?.showModal();
  }, [result]);

  useEffect(() => {
    if (creating) createRef.current?.showModal();
  }, [creating]);

  useEffect(() => {
    if (initialSupplier) {
      setDraft((curr) => ({
        ...curr,
        supplier: initialSupplier,
      }));
      setCreating(true);
    }
  }, [initialSupplier]);

  useEffect(() => {
    if (!initialDraft) return;
    const sched = minPoSchedule(30);
    const defaultCat = categories[0]?.name || "General";
    const mappedProducts = Array.isArray(initialDraft.products) && initialDraft.products.length > 0
      ? initialDraft.products.map((it) => {
          const matched = allKnownProducts.find(
            (p) => p.sku?.toLowerCase().trim() === String(it.sku || "").toLowerCase().trim()
          );
          return {
            name: matched?.name || it.name || "",
            code: matched?.sku || it.sku || "",
            category: matched?.category || defaultCat,
            quantity: String(it.quantity || 1),
            unitPrice: String(matched?.cost_price ?? it.unitPrice ?? ""),
            min_order: matched?.min_order ?? 0,
            unit: matched?.unit || it.unit || "pcs",
          };
        })
      : [{ name: "", code: "", category: defaultCat, quantity: "", unitPrice: "", min_order: 0, unit: "pcs" }];

    setDraft({
      supplier: initialDraft.supplier || (supplierOptions.length > 0 ? supplierOptions[0] : ""),
      expected: sched.targetDate,
      expectedTime: sched.targetTime,
      terms: "Net 30",
      reference: initialDraft.reference || "",
      notes: initialDraft.notes || "",
      products: mappedProducts,
    });
    setError("");
    setCreating(true);
    onConsumeDraft?.();
  }, [initialDraft]);

  function back() {
    setView("details");
    setSelected(null);
    setResult(null);
    setError("");
    lock.current = false;
    window.scrollTo(0, 0);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", "/purchase-orders");
    }
  }

  function navigate(label) {
    if (label === "Warehouse Layout") {
      onNavigate?.("warehouse-layout");
      return;
    }
    if (label === "Suppliers") {
      onNavigate("suppliers");
      return;
    }
    if (label === "Staff Management" || label === "Settings") {
      onNavigate(label === "Settings" ? "settings" : "staff-management");
      return;
    }
    const routes = {
      Dashboard: "dashboard",
      Inventory: "inventory",
      Inbound: "inbound",
      Outbound: "outbound",
      "AI Insight": "ai-insight",
      "Purchase Orders": "purchase-orders",
      Suppliers: "suppliers",
      Buyers: "buyers",
      Reports: "reports",
      "Audit Trail": "audit-trail",
    };
    if (label === "Purchase Orders") {
      back();
      setQuery("");
    } else if (routes[label]) {
      onNavigate(routes[label]);
    } else {
      setNotice(`${label} will be connected after its design is implemented.`);
    }
  }

  async function decide(value) {
    if (lock.current) return;
    lock.current = true;
    setError("");
    try {
      const next = await onDecide(order.id, value);
      if (next?.error) {
        lock.current = false;
        setError(next.error);
        return;
      }
      setResult(value);
    } catch (err) {
      lock.current = false;
      setError(err.message || "Gagal memproses persetujuan pesanan");
    } finally {
      lock.current = false;
    }
  }

  function newOrder() {
    const defaultCat = categories[0]?.name || "Electronics";
    const sched = minPoSchedule(30);
    setDraft({
      supplier: initialSupplier || (supplierOptions.length > 0 ? supplierOptions[0] : ""),
      expected: sched.targetDate,
      expectedTime: sched.targetTime,
      terms: "Net 30",
      reference: "",
      notes: "",
      products: [{ name: "", code: "", category: defaultCat, quantity: "", unitPrice: "", min_order: 0, unit: "pcs" }],
    });
    setError("");
    setCreating(true);
  }

  function changeItem(index, key, value) {
    setDraft((current) => ({
      ...current,
      products: current.products.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
    if (error) setError("");
  }

  function handleSelectProductSku(index, selectedSku) {
    if (!selectedSku) {
      setDraft((curr) => ({
        ...curr,
        products: curr.products.map((row, i) =>
          i === index
            ? { ...row, code: "", name: "", category: categories[0]?.name || "Electronics", unitPrice: "", min_order: 0, unit: "pcs" }
            : row
        ),
      }));
      setError("");
      return;
    }

    const found = allKnownProducts.find((p) => p.sku.toLowerCase() === selectedSku.toLowerCase()) ||
                  inventory.find((p) => p.sku?.toLowerCase() === selectedSku.toLowerCase());
    const itemMin = Number(found?.min_order ?? found?.reorder_level ?? found?.reorder ?? 0);

    setDraft((curr) => ({
      ...curr,
      products: curr.products.map((row, i) => {
        if (i !== index) return row;
        return {
          ...row,
          code: found?.sku || selectedSku,
          name: found?.name || row.name || selectedSku,
          category: found?.category || row.category || categories[0]?.name || "Electronics",
          unitPrice: found?.price != null ? Number(found.price) : row.unitPrice,
          min_order: itemMin,
          unit: found?.unit || "pcs",
        };
      }),
    }));
    setError("");
  }

  function changeProduct(index, text) {
    const found = findProduct(text, inventory);
    setDraft((current) => ({
      ...current,
      products: current.products.map((row, i) =>
        i === index
          ? {
              ...row,
              name: text,
              code: found?.sku || row.code,
              category: found?.category || row.category || categories[0]?.name || "Electronics",
              unitPrice: found?.price ? found.price : row.unitPrice,
            }
          : row
      ),
    }));
    setError("");
  }

  function changeSku(index, text) {
    const found = findProduct(text, inventory);
    setDraft((current) => ({
      ...current,
      products: current.products.map((row, i) =>
        i === index
          ? {
              ...row,
              code: text.toUpperCase().replace(/\s/g, ""),
              ...(found ? { name: found.name, category: found.category, unitPrice: found.price || row.unitPrice } : {}),
            }
          : row
      ),
    }));
    setError("");
  }

  async function create(event) {
    event.preventDefault();
    if (lock.current) return;
    if (!draft.supplier || !draft.supplier.trim()) {
      setError("Silakan pilih supplier terlebih dahulu.");
      return;
    }

    const sched = minPoSchedule(30);
    if (draft.expected === sched.todayStr && (!draft.expectedTime || draft.expectedTime < sched.targetTime)) {
      setError(`Estimasi waktu untuk hari ini minimal ${sched.targetTime} WIB (30 menit dari sekarang).`);
      return;
    }

    // Validasi pembatasan minimum order katalog supplier
    for (let i = 0; i < draft.products.length; i++) {
      const row = draft.products[i];
      const found = allKnownProducts.find((p) => p.sku?.toLowerCase() === row.code?.toLowerCase());
      const minVal = Number(row.min_order || found?.min_order || 0);
      const qtyVal = Number(row.quantity || 0);
      const unitLabel = row.unit || found?.unit || 'unit';
      if (minVal > 0 && qtyVal < minVal) {
        setError(
          `Tidak dapat diproses: Jumlah pesanan untuk "${row.name || row.code}" (${qtyVal} ${unitLabel}) berada di bawah batas minimum pembelian katalog supplier (${minVal} ${unitLabel}). Silakan naikkan jumlah pesanan minimal ${minVal} ${unitLabel}.`
        );
        return;
      }
    }

    lock.current = true;
    setError("");
    try {
      const next = await onCreate({ ...draft, supplier_id: matchedSupplierObj?.id, deliverTo: warehouseName });
      if (next?.error) {
        setError(next.error);
        return;
      }
      if (!next?.order) {
        setError("Gagal membuat purchase order.");
        return;
      }
      setCreating(false);
      setView("details");
      setSelected(next.order.id);
      setQuery("");
      setStatus("All Status");
      setSupplier("All Suppliers");
    } catch (err) {
      setError(err.message || "Gagal membuat purchase order");
    } finally {
      lock.current = false;
    }
  }

  const action = (row) =>
    row.status === "Pending" || row.status === "Overdue"
      ? "Review"
      : row.status === "In Transit"
      ? "Track"
      : row.status === "Partially Received"
      ? "Receive"
      : "View";

  return (
    <div className="dashboard-layout">
      <ActionToast message={notice} onClose={() => setNotice("")} />
      <DashboardSidebar
        activePage="Purchase Orders"
        warehouseName={warehouseName}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={navigate}
      />
      <div className="dashboard-main">
        <WarehouseHeader
          onViewProfile={() => onNavigate("settings-profile")}
          manager={manager}
          search={query}
          onSearch={setQuery}
          onMenu={() => setNavOpen(true)}
          onSignOut={onSignOut}
        />
        <main className="dashboard-content po-content">
          <div className="dashboard-intro">
            <div>
              <p>
                {order
                  ? "PURCHASE ORDERS / " +
                    (view === "details"
                      ? order.status === "Pending"
                        ? "PENDING ORDERS"
                        : "DETAIL"
                      : view.toUpperCase())
                  : "WAREHOUSE OPERATIONS"}
              </p>
              <h1>
                {order
                  ? view === "track" && order.deliveryRevision
                    ? "Track Revised Delivery"
                    : poFlowTitles[view] || (order.status === "Pending" ? t("status.pending") : t("po.title"))
                  : t("po.title")}
              </h1>
              <p className="po-description">{t("po.subtitle")}</p>
            </div>
            <div className="dashboard-date">
              <p>
                {new Intl.DateTimeFormat(locale, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "Asia/Jakarta",
                }).format(new Date())}
              </p>
              <p>{warehouseName}</p>
            </div>
          </div>

          {!order ? (
            <>
              <section className="susuno-metrics" aria-label={t("po.title")}>
                {[
                  [active.length, t("status.ordered"), t("po.expectedCol"), "green", "file"],
                  [pending, t("status.pending"), t("dashboard.actionRequired"), "rose", "history"],
                  [overdue, t("status.late"), t("po.expectedCol"), "rose", "warning"],
                  [poMoney(monthly), t("po.totalCol"), `IDR · ${poToday().slice(0, 7)}`, "neutral", "chart"],
                ].map(([value, label, caption, tone, icon]) => (
                  <MetricCard
                    key={label}
                    label={label}
                    value={value}
                    icon={icon}
                    tone={tone}
                    caption={caption}
                  />
                ))}
              </section>

              <section className="dashboard-card po-list">
                <h2>{t("po.title")}</h2>
                <p>{t("po.subtitle")}</p>
                <div className="po-filters">
                  <input
                    aria-label={t("po.searchPlaceholder")}
                    placeholder={t("po.searchPlaceholder")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <select
                    aria-label={t("po.statusCol")}
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="All Status">{t("common.all")}</option>
                    {purchaseOrderStatuses.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <select
                    aria-label={t("po.supplierCol")}
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                  >
                    <option value="All Suppliers">{t("common.all")}</option>
                    {supplierOptions.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <button className="inbound-primary" onClick={newOrder}>
                    + {t("po.createOrder")}
                  </button>
                </div>

                <div className="inventory-table-wrap po-list-table">
                  <table>
                    <thead>
                      <tr>
                        {[t("po.orderCol"), t("po.supplierCol"), t("po.expectedCol"), "SKU", t("po.totalCol"), t("po.statusCol"), t("common.actions")].map(
                          (label) => (
                            <th key={label} style={{ textAlign: "center" }}>
                              {label}
                            </th>
                          )
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <strong>{row.id}</strong>
                          </td>
                          <td>
                            <strong>{row.supplier}</strong>
                          </td>
                          <td>
                            {poDate(row.expected)}
                            {row.expectedTime ? ` · ${row.expectedTime}` : ""}
                          </td>
                            <td>{(row.products || []).length}</td>
                            <td>{poMoney(poTotal(row), row.currency)}</td>
                            <td>
                              <span className={"po-status status-" + row.status.toLowerCase().replaceAll(" ", "-")}>
                                {row.status}
                              </span>
                            </td>
                            <td>
                              <button
                                className="dashboard-link"
                                aria-label={`${action(row)} ${row.id}`}
                                onClick={() => {
                                  setView(
                                    {
                                      "In Transit": "track",
                                      "Partially Received": "partial",
                                      Overdue: "overdue",
                                      Received: "completed",
                                    }[row.status] || "details"
                                  );
                                  setSelected(row.id);
                                  setNotice("");
                                  setError("");
                                  window.scrollTo(0, 0);
                                }}
                              >
                                {action(row)} ›
                              </button>
                            </td>
                          </tr>
                        ))}
                      {!visible.length && (
                        <tr>
                          <td colSpan="7">No purchase orders match these filters.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="inventory-pagination">
                  <span>
                    Showing {filtered.length ? (activePage - 1) * 10 + 1 : 0}–
                    {Math.min(activePage * 10, filtered.length)} of {filtered.length} orders
                  </span>
                  <div>
                    <button
                      disabled={activePage === 1}
                      aria-label="Previous purchase orders page"
                      onClick={() => setPage(activePage - 1)}
                    >
                      ‹
                    </button>
                    {Array.from({ length: pages }, (_, i) => (
                      <button
                        key={i}
                        className={activePage === i + 1 ? "active-page" : ""}
                        aria-label={`Purchase orders page ${i + 1}`}
                        onClick={() => setPage(i + 1)}
                      >
                        {i + 1}
                      </button>
                    ))}
                    <button
                      disabled={activePage === pages}
                      aria-label="Next purchase orders page"
                      onClick={() => setPage(activePage + 1)}
                    >
                      ›
                    </button>
                  </div>
                </div>
              </section>
            </>
          ) : !order ? (
            <section className="dashboard-card po-details">
              <button className="dashboard-link po-back" onClick={back}>
                ‹ Back to Purchase Orders
              </button>
              <div style={{ padding: "40px 20px", textAlign: "center" }}>
                <p className="po-muted">Purchase Order tidak ditemukan atau sedang dimuat.</p>
                <button className="inbound-primary" style={{ marginTop: "12px" }} onClick={back}>
                  Kembali ke Daftar PO
                </button>
              </div>
            </section>
          ) : view !== "details" ? (
            <PurchaseOrderFlow
              key={order.id}
              order={order}
              stage={view}
              onStage={setView}
              inventory={inventory}
              racks={racks}
              shipments={shipments}
              manager={manager}
              suppliers={suppliers}
              onReceive={(draft2) => onReceive(order.id, draft2)}
              onRevise={(values) => onRevise(order.id, values)}
              onBack={back}
              onOpenInbound={onOpenInbound}
              onMovements={onMovements}
            />
          ) : (
            <section className="dashboard-card po-details">
              <button className="dashboard-link po-back" onClick={back}>
                ‹ Back to Purchase Orders
              </button>
              <div className="po-detail-title">
                <h2>{order.id}</h2>
                <span className={"po-status status-" + order.status.toLowerCase().replaceAll(" ", "-")}>
                  {order.status === "Pending" ? "Pending Approval" : order.status}
                </span>
                <p>
                  Created {poDate(order.created)} · {order.requestedBy}
                </p>
                <button className="inbound-primary" onClick={() => setView("pdf")}>
                  Download PO
                </button>
              </div>
              <div className="po-detail-grid">
                <section className="po-info">
                  <h2>Order Information</h2>
                  <dl>
                    {[
                      ["Supplier", order.supplier],
                      ["Requested by", order.requestedBy],
                      ["Deliver to", order.deliverTo || warehouseName],
                      ["Expected date", poDate(order.expected)],
                      ["Estimasi waktu", order.expectedTime ? `${order.expectedTime} WIB` : "-"],
                      ["Notes", order.notes || "-"],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Rekening Bank</dt>
                      <dd>
                        {(() => {
                          const orderSup = (suppliers || []).find(
                            (s) => s.name?.toLowerCase().trim() === order.supplier?.toLowerCase().trim()
                          );
                          if (orderSup?.bank_name || orderSup?.bank_account) {
                            return (
                              <div className="po-bank-detail-inline">
                                <span className="supplier-bank-badge">
                                  <span>🏦</span> {orderSup.bank_name || "Bank"}
                                </span>
                                <span className="supplier-bank-num">{orderSup.bank_account || "-"}</span>
                                {orderSup.bank_account && (
                                  <button
                                    type="button"
                                    className="btn-copy-account"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(orderSup.bank_account);
                                      setNotice(
                                        `Nomor rekening ${orderSup.bank_name ? orderSup.bank_name + " " : ""}${orderSup.bank_account} berhasil disalin!`
                                      );
                                      setTimeout(() => setNotice(""), 3500);
                                    }}
                                    title="Salin No. Rekening"
                                  >
                                    📋
                                  </button>
                                )}
                                {orderSup.bank_holder && (
                                  <span className="supplier-bank-holder">(a.n. {orderSup.bank_holder})</span>
                                )}
                              </div>
                            );
                          }
                          return <span style={{ color: "#737b6c", fontStyle: "italic" }}>Belum tercatat</span>;
                        })()}
                      </dd>
                    </div>
                  </dl>
                  {order.status !== "Rejected" && linkedShipment && (
                    <div style={{ marginTop: "14px", padding: "10px 14px", background: "var(--susuno-soft-mint, #f0fdf4)", borderRadius: "8px", border: "1px solid var(--susuno-border, #d3e0cb)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", fontSize: "12px" }}>
                      <div>
                        <span style={{ color: "var(--susuno-muted, #556052)", display: "block", textTransform: "uppercase", fontSize: "10px", fontWeight: 700, marginBottom: "2px" }}>
                          Inbound Terhubung
                        </span>
                        <strong style={{ color: "var(--susuno-primary-ink, #286b5c)", fontSize: "13px" }}>{linkedShipment.id}</strong>
                      </div>
                      <span style={{ fontSize: "12px", fontWeight: 600, padding: "4px 10px", borderRadius: "6px", background: "var(--susuno-bg-surface, #ffffff)", color: "var(--susuno-ink, #191d17)", border: "1px solid var(--susuno-border, #c5d3bd)" }}>
                        Status: {linkedShipment.status}
                      </span>
                    </div>
                  )}
                </section>
                <aside className="po-approval">
                  <h2>{order.status === "Approved" ? "✓ Order approved" : "Approval"}</h2>
                  <dl>
                    <div>
                      <dt>Status</dt>
                      <dd
                        className={
                          order.status === "Pending" || order.status === "Rejected"
                            ? "critical-text"
                            : "positive-text"
                        }
                      >
                        {order.status === "Pending" ? "Pending Review" : order.status}
                      </dd>
                    </div>
                    <div>
                      <dt>Approver</dt>
                      <dd>{order.decision?.user || "Warehouse Manager"}</dd>
                    </div>
                  </dl>
                  {order.status === "Pending" ? (
                    <div className="po-decision-buttons">
                      <button className="inbound-secondary critical-text" onClick={() => decide("Rejected")}>
                        Reject
                      </button>
                      <button className="inbound-primary" onClick={() => decide("Approved")}>
                        Approve Order
                      </button>
                    </div>
                  ) : (
                    <>
                      {order.decision && (
                        <p className="po-muted">
                          {order.decision.status} by {order.decision.user}
                        </p>
                      )}
                      {order.status !== "Rejected" && (
                        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <button className="inbound-primary" onClick={() => onOpenInbound(order.id)}>
                            {linkedShipment?.status === "Arrived"
                              ? "Proses Inspeksi di Dock (Inbound)"
                              : linkedShipment?.status === "Inspecting"
                              ? "Lanjutkan Inspeksi Inbound"
                              : linkedShipment?.status === "Received"
                              ? "Lihat Bukti Penerimaan Inbound"
                              : "Buka Pengiriman Inbound (Dock)"}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </aside>
              </div>

              <section className="po-items">
                <h2>Ordered Items</h2>
                <div className="inventory-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {["Product", "Qty", "Unit Price", "Subtotal", "Received"].map((label) => (
                          <th key={label} style={{ textAlign: "center" }}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(order.products || []).map((item) => (
                        <tr key={item.code}>
                          <td>
                            <strong>
                              {item.name} · {item.code}
                            </strong>
                          </td>
                          <td>{item.quantity}</td>
                          <td>
                            {item.unitPrice == null ? "Not provided" : poMoney(item.unitPrice, order.currency)}
                          </td>
                          <td>
                            <strong>
                              {item.unitPrice == null
                                ? "Not provided"
                                : poMoney(item.quantity * item.unitPrice, order.currency)}
                            </strong>
                          </td>
                          <td>
                            {item.received == null ? "Not recorded" : `${item.received} / ${item.quantity}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <dl className="po-total">
                  <div>
                    <dt>Subtotal</dt>
                    <dd>{poMoney(poTotal(order), order.currency)}</dd>
                  </div>
                  <div>
                    <dt>Total</dt>
                    <dd>{poMoney(poTotal(order), order.currency)}</dd>
                  </div>
                </dl>
              </section>
              {order.sampleItems && (
                <p className="po-muted">
                  Item quantities and prices are sample breakdowns matching the list total. Receipt quantities are not
                  provided.
                </p>
              )}
            </section>
          )}

          {notice && (
            <p role="status" className="form-notice">
              {notice}
            </p>
          )}
        </main>
      </div>

      {result && (
        <dialog
          ref={resultRef}
          className="dashboard-dialog po-result"
          aria-labelledby="po-result-title"
          onCancel={back}
        >
          <div className={"po-result-icon " + (result === "Rejected" ? "rejected" : "")}>
            {result === "Approved" ? "✓" : "×"}
          </div>
          <h2 id="po-result-title">Order {result}</h2>
          <button className="inbound-secondary" onClick={back}>
            Back
          </button>
        </dialog>
      )}

      {creating && (
        <dialog
          ref={createRef}
          className="dashboard-dialog po-create"
          aria-labelledby="po-create-title"
          onCancel={() => setCreating(false)}
        >
          <div className="po-modal-header">
            <h2 id="po-create-title">New Purchase Order</h2>
            <button
              type="button"
              className="po-modal-close"
              onClick={() => setCreating(false)}
              aria-label="Tutup dialog"
            >
              ✕
            </button>
          </div>
          <form onSubmit={create} noValidate className="po-create-form">
            <div className="po-modal-scroll">
              <div className="po-create-fields">
                <label>
                  <span className="po-label-title">
                    Supplier <span className="po-required">*</span>
                  </span>
                  <select
                    aria-label="New PO supplier"
                    value={draft.supplier}
                    onChange={(e) => {
                      const nextSupplier = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        supplier: nextSupplier,
                        products: [{ name: "", code: "", category: categories[0]?.name || "General", quantity: "", unitPrice: "", min_order: 0,}],
                      }));
                      setError("");
                    }}
                    required
                  >
                    <option value="">-- Pilih Supplier --</option>
                    {supplierOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    {draft.supplier && !supplierOptions.includes(draft.supplier) && (
                      <option value={draft.supplier}>{draft.supplier}</option>
                    )}
                  </select>
                </label>
                <label>
                  <span className="po-label-title">
                    Expected date <span className="po-required">*</span>
                  </span>
                  <input
                    aria-label="New PO expected date"
                    type="date"
                    min={minPoSchedule(30).rollsToTomorrow ? minPoSchedule(30).targetDate : poToday()}
                    value={draft.expected}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      const sched = minPoSchedule(30);
                      const nextTime =
                        nextDate === sched.todayStr && (!draft.expectedTime || draft.expectedTime < sched.targetTime)
                          ? sched.targetTime
                          : draft.expectedTime;
                      setDraft({ ...draft, expected: nextDate, expectedTime: nextTime });
                      if (error) setError("");
                    }}
                    required
                  />
                </label>
                <div>
                  <span className="po-label-title">Estimasi Waktu (WIB)</span>
                  {(() => {
                    const sched = minPoSchedule(30);
                    const isToday = draft.expected === sched.todayStr;
                    const [minH, minM] = sched.targetTime.split(":").map(Number);
                    const [curHStr, curMStr] = (draft.expectedTime || sched.targetTime).split(":");
                    const curH = Number(curHStr);
                    return (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <select
                          aria-label="New PO expected hour"
                          value={curHStr}
                          style={{ flex: 1, minWidth: 0 }}
                          onChange={(e) => {
                            const nextH = e.target.value;
                            let nextM = curMStr;
                            if (isToday && Number(nextH) === minH && Number(nextM) < minM) {
                              nextM = String(minM).padStart(2, "0");
                            }
                            setDraft({ ...draft, expectedTime: `${nextH}:${nextM}` });
                            if (error) setError("");
                          }}
                        >
                          {Array.from({ length: 24 }, (_, h) => {
                            const hh = String(h).padStart(2, "0");
                            const disabled = isToday && h < minH;
                            return (
                              <option key={hh} value={hh} disabled={disabled}>
                                {hh}
                              </option>
                            );
                          })}
                        </select>
                        <span style={{ fontWeight: 700 }}>:</span>
                        <select
                          aria-label="New PO expected minute"
                          value={curMStr}
                          style={{ flex: 1, minWidth: 0 }}
                          onChange={(e) => {
                            setDraft({ ...draft, expectedTime: `${curHStr}:${e.target.value}` });
                            if (error) setError("");
                          }}
                        >
                          {Array.from({ length: 60 }, (_, m) => {
                            const mm = String(m).padStart(2, "0");
                            const disabled = isToday && (curH < minH || (curH === minH && m < minM));
                            return (
                              <option key={mm} value={mm} disabled={disabled}>
                                {mm}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {matchedSupplierObj && (matchedSupplierObj.bank_name || matchedSupplierObj.bank_account) && (
                <div className="po-create-bank-card">
                  <div className="po-create-bank-inner">
                    <span className="po-create-bank-title">🏦 Rekening Tujuan Transfer:</span>
                    <span className="supplier-bank-badge">{matchedSupplierObj.bank_name || "Bank"}</span>
                    <span className="supplier-bank-num">{matchedSupplierObj.bank_account || "-"}</span>
                    {matchedSupplierObj.bank_account && (
                      <button
                        type="button"
                        className="btn-copy-account"
                        onClick={() => {
                          navigator.clipboard?.writeText(matchedSupplierObj.bank_account);
                          setNotice(
                            `Nomor rekening ${matchedSupplierObj.bank_name ? matchedSupplierObj.bank_name + " " : ""}${matchedSupplierObj.bank_account} berhasil disalin!`
                          );
                          setTimeout(() => setNotice(""), 3500);
                        }}
                        title="Salin No. Rekening"
                      >
                        📋
                      </button>
                    )}
                    {matchedSupplierObj.bank_holder && (
                      <span className="supplier-bank-holder">a.n. {matchedSupplierObj.bank_holder}</span>
                    )}
                  </div>
                </div>
              )}

              <h3>Order item</h3>
              {!draft.supplier ? (
                <div style={{ margin: "4px 0 12px", fontSize: "12px", color: "var(--olive, #449e8a)", background: "var(--sage, #bcf0ba)", padding: "8px 12px", borderRadius: "6px", border: "1px solid #d3e0cb" }}>
                  ℹ Silakan pilih Supplier / PT di atas terlebih dahulu untuk menampilkan daftar produk yang tersedia.
                </div>
              ) : supplierProducts.length === 0 ? (
                <div style={{ margin: "4px 0 12px", fontSize: "12px", color: "var(--olive, #449e8a)", background: "var(--sage, #bcf0ba)", padding: "8px 12px", borderRadius: "6px", border: "1px solid #d3e0cb" }}>
                  ℹ Belum ada produk terdaftar untuk PT <strong>{draft.supplier}</strong>. Silakan tambahkan katalog produk melalui menu Suppliers terlebih dahulu.
                </div>
              ) : null}
              {draft.products.map((row, i) => (
                <div className="po-create-item" key={i}>
                  <label>
                    <span className="po-label-title">
                      ID Produk (SKU) <span className="po-required">*</span>
                    </span>
                    <select
                      aria-label={`New PO SKU ${i + 1}`}
                      value={row.code || ""}
                      onChange={(e) => handleSelectProductSku(i, e.target.value)}
                      disabled={!draft.supplier}
                      required
                    >
                      {!draft.supplier ? (
                        <option value="">-- Pilih Supplier / PT terlebih dahulu --</option>
                      ) : supplierProducts.length === 0 ? (
                        <option value="" disabled>-- Belum ada produk dari {draft.supplier} --</option>
                      ) : (
                        <>
                          <option value="">-- Pilih ID Produk ({draft.supplier}) --</option>
                          {supplierProducts.map((p) => (
                            <option key={p.sku} value={p.sku}>
                              {p.sku} - {p.name}
                            </option>
                          ))}
                        </>
                      )}
                      {row.code && !supplierProducts.some((p) => p.sku.toLowerCase() === row.code.toLowerCase()) && (
                        <option value={row.code}>{row.code}</option>
                      )}
                    </select>
                  </label>

                  <label>
                    <span className="po-label-title">Kategori</span>
                    <input
                      type="text"
                      readOnly
                      className="po-readonly-field"
                      value={row.category || "-"}
                      placeholder="Kategori"
                      title="Kategori otomatis terisi sesuai katalog produk"
                    />
                  </label>

                  <label>
                    <span className="po-label-title">Harga Satuan (IDR)</span>
                    <input
                      type="text"
                      readOnly
                      className="po-readonly-field"
                      value={row.unitPrice ? poMoney(row.unitPrice, "IDR") : "-"}
                      title="Harga satuan otomatis terisi sesuai katalog produk"
                    />
                  </label>

                  <label className="po-qty-label">
                    <span className="po-label-title">
                      Qty <span className="po-required">*</span>
                    </span>
                    <div className="po-qty-container">
                      <div className={`po-qty-wrapper ${row.min_order > 0 && row.quantity && Number(row.quantity) < row.min_order ? 'po-qty-error' : ''}`}>
                        <input
                          aria-label={`New PO quantity ${i + 1}`}
                          type="number"
                          min="1"
                          step="1"
                          placeholder={row.min_order > 0 ? `Min ${row.min_order}` : "0"}
                          value={row.quantity}
                          onChange={(e) => changeItem(i, "quantity", e.target.value)}
                          required
                        />
                        <span className="po-unit-tag" title="Satuan kemasan produk">{row.unit || "pcs"}</span>
                      </div>
                      {row.min_order > 0 && row.quantity !== "" && Number(row.quantity) < row.min_order && (
                        <div className="po-min-order-tooltip" role="alert">
                          <span>⚠️</span> Min. pembelian: {row.min_order} {row.unit || "unit"}
                        </div>
                      )}
                    </div>
                  </label>

                  <button
                    type="button"
                    className="po-remove-btn"
                    title="Hapus baris item ini"
                    aria-label={`Hapus item ${i + 1}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        products: draft.products.filter((_, index) => index !== i),
                      })
                    }
                  >
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              ))}

              <button
                type="button"
                className="inbound-secondary"
                onClick={() => {
                  const defaultCat = categories[0]?.name || "Electronics";
                  setDraft({
                    ...draft,
                    products: [
                      ...draft.products,
                      { name: "", code: "", category: defaultCat, quantity: "", unitPrice: "", min_order: 0, unit: "pcs" },
                    ],
                  });
                }}
              >
                + Add Item
              </button>

              <label className="po-notes-label">
                <span className="po-label-title">Notes</span>
                <textarea
                  value={draft.notes}
                  maxLength={2000}
                  placeholder="Optional notes"
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </label>

              {error && (
                <p role="alert" className="field-error">
                  {error}
                </p>
              )}
            </div>

            <div className="inbound-form-actions po-modal-actions">
              <button type="button" className="inbound-secondary" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="inbound-primary" type="submit">
                Create Purchase Order
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}

export { PurchaseOrders as default };


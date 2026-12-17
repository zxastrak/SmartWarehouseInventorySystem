/**
 * Simulasi 3+ Bulan Operasional Gudang SUSUNO (2026-09-01 s/d 2026-12-17)
 * Versi Ringkas & Padat untuk AI Insight + TimesFM 2.5:
 * - 5 Produk Inti (masing-masing memakai satuan berbeda dari tabel `units`)
 * - 3 Supplier (kontras reliabilitas: sangat andal, cukup andal, sering telat)
 * - Seluruh Customer/Buyers tetap dipertahankan
 * - ~1.000 baris `stock_transactions` (minimal 15 unit per transaksi)
 * - 5 kondisi akhir kontras: 2 Kritis (Wajib PO), 1 Segera PO, 1 Sehat, 1 Overstock + Demand Drop
 *
 * Jalankan: node backend/scripts/simulate3Months.js
 */
const db = require('../config/db');

// Deterministic PRNG (Mulberry32)
function createRng(seed = 20261217) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20261218);
const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const shuffle = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

function fmtDate(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function fmtDateTime(d, hour, minute) {
  const hh = String(hour).padStart(2, '0');
  const mi = String(minute).padStart(2, '0');
  const ss = String(randInt(0, 59)).padStart(2, '0');
  return `${fmtDate(d)} ${hh}:${mi}:${ss}`;
}

function addMinutes(d, hour, minute, deltaMin) {
  const dt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, randInt(0, 59));
  dt.setMinutes(dt.getMinutes() + deltaMin);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mi = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${fmtDate(dt)} ${hh}:${mi}:${ss}`;
}

const WAREHOUSE_UNITS = [
  { name: 'karung', label: 'Karung', description: 'Kemasan karung sembako (beras, tepung)', default_weight_kg: 10 },
  { name: 'dus', label: 'Dus', description: 'Kemasan dus pabrikan (mie instan)', default_weight_kg: 12 },
  { name: 'box', label: 'Box', description: 'Kemasan box karton standar gudang', default_weight_kg: 10 },
  { name: 'karton', label: 'Karton', description: 'Kemasan karton distribusi minuman & kaleng', default_weight_kg: 15 },
  { name: 'pack', label: 'Pack', description: 'Kemasan multipack grosir', default_weight_kg: 10 },
];

// 3 Supplier utama dengan karakter reliabilitas kontras
const KEEP_SUPPLIERS = [
  { id: 1, name: 'PT Macet Bayar', lead_time_days: 5 },
  { id: 2, name: 'PT Sumber Pangan Nusantara', lead_time_days: 3 },
  { id: 3, name: 'CV Agro Makmur Jaya', lead_time_days: 2 },
];

// 5 Produk inti: 5 satuan kemasan, 5 skenario AI Insight yang kontras
const PRODUCT_CATALOG_SPECS = [
  {
    sku: 'BRSMY5',
    name: 'Beras Miya 5 KG',
    description: 'Beras premium kemasan karung 5 KG untuk distribusi grosir dan retail',
    product_type: 'Food & Beverage',
    category_id: 1,
    supplier_id: 1, // PT Macet Bayar (supplier telat -> kombinasi risiko stok + supplier)
    reorder_level: 85,
    unit: 'karung',
    price: 95000,
    cost_price: 75000,
    weight: 5,
    weight_unit: 'kg',
  },
  {
    sku: 'MIE-010',
    name: 'Mie Instan Goreng Dus (40 pcs)',
    description: 'Mie instan goreng rasa original kemasan dus isi 40 bungkus',
    product_type: 'Food & Beverage',
    category_id: 1,
    supplier_id: 2, // PT Sumber Pangan Nusantara
    reorder_level: 95,
    unit: 'dus',
    price: 118000,
    cost_price: 102000,
    weight: 3.6,
    weight_unit: 'kg',
  },
  {
    sku: 'MYK-002',
    name: 'Minyak Goreng Sawit 2 L (Box 6)',
    description: 'Minyak goreng kelapa sawit kemasan box isi 6 pouch @ 2 Liter',
    product_type: 'Condiments',
    category_id: 3,
    supplier_id: 3, // CV Agro Makmur Jaya
    reorder_level: 75,
    unit: 'box',
    price: 216000,
    cost_price: 186000,
    weight: 12,
    weight_unit: 'kg',
  },
  {
    sku: 'AIR-007',
    name: 'Air Mineral Karton 600 ML (24 Botol)',
    description: 'Air mineral pegunungan kemasan karton isi 24 botol @ 600 ML',
    product_type: 'Food & Beverage',
    category_id: 2,
    supplier_id: 2, // PT Sumber Pangan Nusantara
    reorder_level: 100,
    unit: 'karton',
    price: 48000,
    cost_price: 38000,
    weight: 14.4,
    weight_unit: 'kg',
  },
  {
    sku: 'GLP-001',
    name: 'Gula Pasir Premium 1 KG (Pack 10)',
    description: 'Gula kristal putih kemasan multipack isi 10 x 1 KG',
    product_type: 'Food & Beverage',
    category_id: 1,
    supplier_id: 3, // CV Agro Makmur Jaya
    reorder_level: 50,
    unit: 'pack',
    price: 168000,
    cost_price: 145000,
    weight: 10,
    weight_unit: 'kg',
  },
];

// Profil deret waktu yang rapi dan kontras untuk TimesFM 2.5
const SKU_PROFILES = {
  // Kritis #1: Payday spike kuat (+60%), supplier lambat, ditahan restock sejak Des 10
  BRSMY5: {
    baseQty: 26,
    trend: 0.25,
    paydayBoost: 0.6,
    weekendBoost: 0.25,
    targetMin: 180,
    targetMax: 340,
    holdoutAfter: '2026-12-09',
    endBuffer: 14,
    phase: 0.3,
  },
  // Kritis #2: Tren naik kuat (+45%), ditahan restock sejak Des 10
  'MIE-010': {
    baseQty: 28,
    trend: 0.45,
    paydayBoost: 0.45,
    weekendBoost: 0.35,
    targetMin: 200,
    targetMax: 380,
    holdoutAfter: '2026-12-09',
    endBuffer: 18,
    phase: 1.2,
  },
  // Segera PO: Stok akhir ~240-310 (habis ~7-9 hari lagi)
  'MYK-002': {
    baseQty: 22,
    trend: 0.15,
    paydayBoost: 0.45,
    weekendBoost: 0.2,
    targetMin: 240,
    targetMax: 360,
    holdoutAfter: '2026-12-13',
    endBuffer: 220,
    phase: 2.1,
  },
  // Sehat: Puncak akhir pekan kuat (+50%), stok akhir ~850-980 (cukup ~22-26 hari)
  'AIR-007': {
    baseQty: 26,
    trend: 0.1,
    paydayBoost: 0.15,
    weekendBoost: 0.52,
    targetMin: 780,
    targetMax: 1020,
    holdoutAfter: null,
    endBuffer: 750,
    phase: 0.8,
  },
  // Overstock + Demand Drop (< P10): turun tajam setelah Des 05, stok akhir ~1350-1550 (> 55 hari)
  'GLP-001': {
    baseQty: 20,
    trend: -0.2,
    paydayBoost: 0.2,
    weekendBoost: 0.1,
    dropAfter: '2026-12-05',
    targetMin: 1250,
    targetMax: 1600,
    holdoutAfter: null,
    endBuffer: 1250,
    phase: 1.7,
  },
};

// 3 Anomali promo/order besar nyata agar terdeteksi di grafik & tab anomali
const PROMO_ANOMALIES = [
  { date: '2026-12-04', sku: 'MIE-010', multiplier: 2.3 },
  { date: '2026-12-11', sku: 'BRSMY5', multiplier: 2.2 },
  { date: '2026-12-13', sku: 'AIR-007', multiplier: 2.3 },
];

const CARRIERS = ['JNE Cargo', 'Sicepat Ekspres', 'Armada Internal', 'Lalamove Box', 'Deliveree Truk'];
const DOCKS = ['DOK-01', 'DOK-02', 'D-01', 'D-02'];

function getCalendarFlags(d) {
  const dow = d.getDay();
  const dom = d.getDate();
  return {
    isSunday: dow === 0,
    isWeekendPeak: dow === 5 || dow === 6,
    isPayday: dom >= 25 || dom <= 3 || (dom >= 10 && dom <= 12),
    isPrePayday: (dom >= 7 && dom <= 9) || (dom >= 22 && dom <= 24),
  };
}

async function ensureLocationRow(conn, locationCode) {
  const code = String(locationCode).trim().toUpperCase();
  const [rows] = await conn.query('SELECT id FROM locations WHERE UPPER(TRIM(location_code)) = ? LIMIT 1', [code]);
  if (rows.length > 0) return rows[0].id;
  const zone = code.includes('-B-')
    ? 'Zone B'
    : code.includes('-C-')
    ? 'Zone C'
    : code.includes('-D-')
    ? 'Zone D'
    : 'Zone A';
  const [ins] = await conn.query('INSERT INTO locations (location_code, zone) VALUES (?, ?)', [code, zone]);
  return ins.insertId;
}

async function main() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    console.log('1. Membersihkan transaksi, shipment, PO, saldo rak, dan snapshot AI lama...');
    await conn.query('DELETE FROM stock_transactions');
    await conn.query('DELETE FROM inbound_shipment_items');
    await conn.query('DELETE FROM inbound_shipments');
    await conn.query('DELETE FROM outbound_shipment_items');
    await conn.query('DELETE FROM outbound_shipments');
    await conn.query('DELETE FROM purchase_order_items');
    await conn.query('DELETE FROM purchase_orders');
    await conn.query('DELETE FROM inventory_balances');
    await conn.query('DELETE FROM ai_forecast_snapshots').catch(() => {});
    await conn.query(
      "DELETE FROM audit_logs WHERE table_affected IN ('stock_transactions','inbound_shipments','outbound_shipments','purchase_orders')"
    );
    await conn.query('UPDATE products SET stock_quantity = 0, zone_location = NULL, location_id = NULL');

    console.log('2. Menyelaraskan satuan kemasan (`units`), 3 supplier utama, dan 5 produk inti...');
    for (const u of WAREHOUSE_UNITS) {
      const [existingUnit] = await conn.query(
        'SELECT id FROM units WHERE tenant_id = 1 AND LOWER(name) = LOWER(?) LIMIT 1',
        [u.name]
      );
      if (existingUnit.length > 0) {
        await conn.query(
          'UPDATE units SET name = ?, label = ?, description = ?, default_weight_kg = ? WHERE id = ?',
          [u.name, u.label, u.description, u.default_weight_kg, existingUnit[0].id]
        );
      } else {
        await conn.query(
          'INSERT INTO units (tenant_id, name, label, description, default_weight_kg) VALUES (1, ?, ?, ?, ?)',
          [u.name, u.label, u.description, u.default_weight_kg]
        );
      }
    }

    // Pastikan 3 supplier utama tersedia & lead_time_days terisi, lalu hapus supplier lain
    const keepSupplierIds = [];
    for (const sup of KEEP_SUPPLIERS) {
      const [found] = await conn.query('SELECT id FROM suppliers WHERE id = ? OR name = ? LIMIT 1', [sup.id, sup.name]);
      if (found.length > 0) {
        await conn.query('UPDATE suppliers SET name = ?, lead_time_days = ? WHERE id = ?', [
          sup.name,
          sup.lead_time_days,
          found[0].id,
        ]);
        keepSupplierIds.push(found[0].id);
      } else {
        const [ins] = await conn.query(
          'INSERT INTO suppliers (name, lead_time_days, tenant_id) VALUES (?, ?, 1)',
          [sup.name, sup.lead_time_days]
        );
        keepSupplierIds.push(ins.insertId);
      }
    }

    // Upsert 5 produk inti dan arahkan supplier_id-nya ke 3 supplier utama
    const keepProductIds = [];
    for (const spec of PRODUCT_CATALOG_SPECS) {
      const [bySku] = await conn.query('SELECT id FROM products WHERE sku = ? LIMIT 1', [spec.sku]);
      const supIdx = KEEP_SUPPLIERS.findIndex((s) => s.id === spec.supplier_id);
      const resolvedSupId = keepSupplierIds[supIdx >= 0 ? supIdx : 0];
      if (bySku.length > 0) {
        await conn.query(
          `UPDATE products
           SET name = ?, description = ?, product_type = ?, category_id = ?, supplier_id = ?,
               reorder_level = ?, unit = ?, price = ?, cost_price = ?, weight = ?, weight_unit = ?,
               created_at = '2026-09-01 07:00:00', updated_at = '2026-09-01 07:00:00'
           WHERE id = ?`,
          [
            spec.name,
            spec.description,
            spec.product_type,
            spec.category_id,
            resolvedSupId,
            spec.reorder_level,
            spec.unit,
            spec.price,
            spec.cost_price,
            spec.weight,
            spec.weight_unit,
            bySku[0].id,
          ]
        );
        keepProductIds.push(bySku[0].id);
      } else {
        const [ins] = await conn.query(
          `INSERT INTO products (name, description, product_type, sku, category_id, supplier_id, stock_quantity, reorder_level, unit, price, cost_price, weight, weight_unit, tenant_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1, '2026-09-01 07:00:00', '2026-09-01 07:00:00')`,
          [
            spec.name,
            spec.description,
            spec.product_type,
            spec.sku,
            spec.category_id,
            resolvedSupId,
            spec.reorder_level,
            spec.unit,
            spec.price,
            spec.cost_price,
            spec.weight,
            spec.weight_unit,
          ]
        );
        keepProductIds.push(ins.insertId);
      }
    }

    // Hapus produk & supplier berlebih agar database bersih hanya 5 produk & 3 supplier
    await conn.query('DELETE FROM products WHERE id NOT IN (?)', [keepProductIds]);
    await conn.query('DELETE FROM suppliers WHERE id NOT IN (?)', [keepSupplierIds]);

    // Rapikan buyer_type kosong tanpa menghapus customer
    await conn.query("UPDATE buyers SET buyer_type = 'HORECA' WHERE buyer_type IS NULL OR TRIM(buyer_type) = ''");

    const [users] = await conn.query('SELECT id, name, role FROM users ORDER BY id');
    const managers = users.filter((u) => u.role === 'manager');
    const staffs = users.filter((u) => u.role === 'staf');
    const managerId = managers[0]?.id || 1;

    const [suppliers] = await conn.query('SELECT id, name, lead_time_days FROM suppliers ORDER BY id');
    const supplierById = new Map(suppliers.map((s) => [s.id, s]));
    const [buyers] = await conn.query('SELECT id, name, buyer_type FROM buyers ORDER BY id');
    const [products] = await conn.query(
      'SELECT id, sku, name, unit, reorder_level, stock_quantity, cost_price, price, supplier_id FROM products ORDER BY id'
    );

    const [allSlots] = await conn.query(
      `SELECT sl.id, UPPER(TRIM(sl.location_code)) AS location_code, r.rack_code
       FROM storage_locations sl
       JOIN racks r ON sl.rack_id = r.id
       WHERE sl.retired_at IS NULL
       ORDER BY r.id ASC, sl.id ASC`
    );

    const slotsByRack = new Map();
    for (const s of allSlots) {
      if (!slotsByRack.has(s.rack_code)) slotsByRack.set(s.rack_code, []);
      slotsByRack.get(s.rack_code).push(s);
    }
    const rackCodes = Array.from(slotsByRack.keys());

    // Alokasikan masing-masing dari 5 produk ke rak-rak utamanya secara rapi
    const productHomeSlots = new Map();
    products.forEach((p, idx) => {
      const r1 = rackCodes[(idx * 2) % rackCodes.length];
      const r2 = rackCodes[(idx * 2 + 1) % rackCodes.length];
      const pool = [...(slotsByRack.get(r1) || []), ...(slotsByRack.get(r2) || [])];
      const usable = pool.slice(0, Math.min(pool.length, 48));
      productHomeSlots.set(p.id, usable.length ? usable : allSlots.slice(0, 24));
    });

    async function getProductSlotBalances(productId) {
      const [rows] = await conn.query(
        `SELECT ib.id, ib.location_id, ib.quantity, UPPER(TRIM(sl.location_code)) AS location_code
         FROM inventory_balances ib
         JOIN storage_locations sl ON ib.location_id = sl.id
         WHERE ib.product_id = ? AND ib.quantity > 0
         ORDER BY ib.quantity DESC, ib.id ASC`,
        [productId]
      );
      return rows;
    }

    async function refreshProductZoneAndStock(productId) {
      const [balRows] = await conn.query(
        `SELECT ib.quantity, UPPER(TRIM(sl.location_code)) AS location_code
         FROM inventory_balances ib
         JOIN storage_locations sl ON ib.location_id = sl.id
         WHERE ib.product_id = ? AND ib.quantity > 0
         ORDER BY ib.id ASC`,
        [productId]
      );
      const totalQty = balRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
      const codes = [...new Set(balRows.map((r) => r.location_code))];
      const zoneLoc = codes.length > 0 ? codes.join(', ') : null;
      let locId = null;
      if (codes.length > 0) {
        locId = await ensureLocationRow(conn, codes[0]);
      }
      await conn.query('UPDATE products SET stock_quantity = ?, zone_location = ?, location_id = ? WHERE id = ?', [
        totalQty,
        zoneLoc,
        locId,
        productId,
      ]);
      return totalQty;
    }

    console.log('3. Menjalankan simulasi 3+ bulan (5 produk, 3 supplier, target ~1.000 transaksi, min 15 unit/tx)...');
    const startDate = new Date(2026, 8, 1);
    const endDate = new Date(2026, 11, 17);
    const totalDays = Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1;

    let poSeq = 1;
    let inbSeq = 1;
    let outSeq = 1;
    const stats = { pos: 0, inbounds: 0, outbounds: 0, txIn: 0, txOut: 0, minTxQty: Infinity };

    for (let dayIdx = 0; dayIdx < totalDays; dayIdx++) {
      const d = new Date(startDate.getTime() + dayIdx * 86400000);
      const dateStr = fmtDate(d);
      const progress = dayIdx / Math.max(1, totalDays - 1);
      const isLastDay = dateStr === '2026-12-17';
      const cal = getCalendarFlags(d);

      // --- A. INBOUND (dikelompokkan per supplier produk agar reliabilitas supplier akurat) ---
      const prodStates = [];
      for (const p of products) {
        const [pr] = await conn.query('SELECT stock_quantity FROM products WHERE id = ?', [p.id]);
        prodStates.push({
          ...p,
          currStock: Number(pr[0].stock_quantity) || 0,
          prof: SKU_PROFILES[p.sku],
        });
      }

      const inboundBySup = new Map();
      for (const ps of prodStates) {
        const prof = ps.prof;
        let needRestock = false;
        let orderQty = 0;

        if (dateStr === '2026-09-01') {
          needRestock = true;
          orderQty = ps.sku === 'GLP-001' ? 420 : ps.sku === 'AIR-007' ? 380 : 220;
        } else if (isLastDay) {
          // Hari terakhir: 1 inbound berstatus Arrived untuk AIR-007 (non-kritis) agar alur dok tetap hidup
          if (ps.sku === 'AIR-007') {
            needRestock = true;
            orderQty = 120;
          }
        } else {
          const isHeldOut = prof.holdoutAfter && dateStr >= prof.holdoutAfter;
          if (!isHeldOut && !cal.isSunday) {
            if (ps.currStock < prof.targetMin) {
              needRestock = true;
              const gap = prof.targetMax - ps.currStock;
              orderQty = Math.max(45, Math.min(240, Math.round(gap * (0.75 + rng() * 0.3))));
            } else if (ps.sku === 'GLP-001' && dateStr >= '2026-11-18' && ps.currStock < 1500 && rng() < 0.35) {
              // Sengaja restock berlebih untuk GLP-001 agar tercipta skenario Overstock nyata
              needRestock = true;
              orderQty = randInt(140, 210);
            } else if (ps.sku === 'AIR-007' && dateStr >= '2026-11-25' && ps.currStock < 960 && rng() < 0.32) {
              needRestock = true;
              orderQty = randInt(110, 170);
            }
          }
        }

        if (needRestock && orderQty >= 15) {
          if (!inboundBySup.has(ps.supplier_id)) inboundBySup.set(ps.supplier_id, []);
          inboundBySup.get(ps.supplier_id).push({ prod: ps, orderQty });
        }
      }

      for (const [supId, entries] of inboundBySup.entries()) {
        const supplier = supplierById.get(supId) || suppliers[0];
        const staff = pick(staffs);
        const poNum = `PO-${dateStr.replace(/-/g, '')}-${String(poSeq++).padStart(3, '0')}`;
        const inbNum = `INB-${dateStr.replace(/-/g, '')}-${String(inbSeq++).padStart(3, '0')}`;

        const poHour = randInt(7, 10);
        const poMin = randInt(0, 45);
        const poCreatedAt = fmtDateTime(d, poHour, poMin);
        const poApprovedAt = addMinutes(d, poHour, poMin, randInt(8, 20));

        // Karakter reliabilitas 3 supplier:
        // Sup #1 (PT Macet Bayar): sering telat 2-3h & defect 4-6%
        // Sup #3 (CV Agro Makmur Jaya): sesekali telat 1h & defect 1-2%
        // Sup #2 (PT Sumber Pangan Nusantara): hampir selalu tepat waktu & 0% defect
        const delayDays =
          supplier.name.includes('Macet')
            ? rng() < 0.7
              ? randInt(2, 3)
              : 1
            : supplier.name.includes('Agro')
            ? rng() < 0.25
              ? 1
              : 0
            : 0;
        const expectedDateObj = new Date(d.getTime() - delayDays * 86400000);
        const poExpectedDate = fmtDate(expectedDateObj);

        let totalPoAmount = 0;
        const lineItems = entries.map(({ prod, orderQty }) => {
          const orderedQty = Math.max(15, orderQty);
          const defectRate = supplier.name.includes('Macet')
            ? rng() < 0.55
              ? 0.05
              : 0
            : supplier.name.includes('Agro')
            ? rng() < 0.2
              ? 0.02
              : 0
            : 0;
          const rawDamaged = isLastDay ? 0 : Math.floor(orderedQty * defectRate);
          const damaged = Math.min(rawDamaged, Math.max(0, orderedQty - 15));
          const accepted = orderedQty - damaged;
          const cost = Number(prod.cost_price) || 50000;
          totalPoAmount += orderedQty * cost;
          return { product: prod, ordered_qty: orderedQty, accepted_qty: accepted, damaged_qty: damaged, cost };
        });

        const poStatus = isLastDay ? 'approved' : 'received';
        const [poRes] = await conn.query(
          `INSERT INTO purchase_orders (po_number, supplier_id, created_by, status, expected_date, expected_time, total_amount, payment_terms, reference, notes, deliver_to, approved_by, approved_at, created_at, updated_at, tenant_id)
           VALUES (?, ?, ?, ?, ?, '09:00:00', ?, 'Net 30', ?, ?, 'Gudang Utama SUSUNO', ?, ?, ?, ?, 1)`,
          [
            poNum,
            supplier.id,
            managerId,
            poStatus,
            poExpectedDate,
            totalPoAmount,
            `REF-${poNum}`,
            `PO Gudang (${lineItems.map((l) => `${l.product.sku}: ${l.ordered_qty} ${l.product.unit}`).join(', ')})`,
            managerId,
            poApprovedAt,
            poCreatedAt,
            poApprovedAt,
          ]
        );
        const poId = poRes.insertId;
        stats.pos++;

        for (const li of lineItems) {
          await conn.query(
            `INSERT INTO purchase_order_items (purchase_order_id, product_id, quantity, price, discount_percent, tax_percent, received_quantity, assigned_staff)
             VALUES (?, ?, ?, ?, 0, 0, ?, ?)`,
            [poId, li.product.id, li.ordered_qty, li.cost, isLastDay ? 0 : li.accepted_qty, staff.name]
          );
        }

        const totalUnits = lineItems.reduce((s, li) => s + li.ordered_qty, 0);
        const totalAcceptedUnits = lineItems.reduce((s, li) => s + li.accepted_qty, 0);
        const inbStatus = isLastDay ? 'Arrived' : 'Complete';
        const arrivedAt = addMinutes(d, poHour, poMin, randInt(25, 45));
        const startedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(50, 70));
        const inspectedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(75, 105));
        const completedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(110, 135));

        const [inbRes] = await conn.query(
          `INSERT INTO inbound_shipments
           (inbound_number, purchase_order_id, po_number, supplier_id, supplier_name, scheduled_date, scheduled_time, dock, assigned_staff, carrier, reference, units, items_count, status, accepted_units, notes, scheduled_by, arrived_at, started_at, inspection_completed_at, completed_at, inspector, created_at, updated_at, tenant_id)
           VALUES (?, ?, ?, ?, ?, ?, '09:00:00', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            inbNum,
            poId,
            poNum,
            supplier.id,
            supplier.name,
            dateStr,
            pick(DOCKS),
            staff.name,
            pick(CARRIERS),
            `SJ-${inbNum}`,
            totalUnits,
            lineItems.length,
            inbStatus,
            isLastDay ? 0 : totalAcceptedUnits,
            isLastDay ? 'Armada tiba di dok, menunggu inspeksi staf' : 'Inspeksi & putaway rak selesai',
            managerId,
            arrivedAt,
            startedAt,
            inspectedAt,
            completedAt,
            isLastDay ? null : staff.name,
            poCreatedAt,
            completedAt || arrivedAt,
          ]
        );
        const inbId = inbRes.insertId;
        stats.inbounds++;

        await conn.query(
          `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'INBOUND_CREATED', 'inbound_shipments', ?, ?, 1)`,
          [managerId, inbId, poCreatedAt]
        );

        for (const li of lineItems) {
          if (isLastDay) {
            await conn.query(
              `INSERT INTO inbound_shipment_items (inbound_shipment_id, product_id, ordered_qty, accepted_qty, damaged_qty, notes, assigned_staff)
               VALUES (?, ?, ?, 0, 0, ?, ?)`,
              [inbId, li.product.id, li.ordered_qty, `Menunggu inspeksi dok (${li.ordered_qty} ${li.product.unit})`, staff.name]
            );
            continue;
          }

          const homeSlots = productHomeSlots.get(li.product.id);
          const currentBals = await getProductSlotBalances(li.product.id);
          const occupiedIds = new Set(currentBals.map((b) => b.location_id));
          const emptyFirst = [
            ...shuffle(homeSlots.filter((s) => !occupiedIds.has(s.id))),
            ...shuffle(homeSlots.filter((s) => occupiedIds.has(s.id))),
          ];
          const slotCount = Math.min(emptyFirst.length, randInt(3, 5));
          const chosenSlots = emptyFirst.slice(0, slotCount);
          let rem = li.accepted_qty;
          const allocs = chosenSlots.map((sl, i) => {
            const q = i === chosenSlots.length - 1 ? rem : Math.max(1, Math.floor(rem / (chosenSlots.length - i)));
            rem -= q;
            return { slot: sl, qty: q };
          });

          const putawayNote = `Putaway: ${allocs.map((a) => `${a.slot.location_code}=${a.qty}`).join(', ')} (${li.accepted_qty} ${li.product.unit})`;
          const barcodes = JSON.stringify([`${li.product.sku}-${dateStr.replace(/-/g, '')}-01`]);

          await conn.query(
            `INSERT INTO inbound_shipment_items (inbound_shipment_id, product_id, ordered_qty, accepted_qty, damaged_qty, notes, barcodes, assigned_staff)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [inbId, li.product.id, li.ordered_qty, li.accepted_qty, li.damaged_qty, putawayNote, barcodes, staff.name]
          );

          for (const a of allocs) {
            const [existIb] = await conn.query(
              'SELECT id FROM inventory_balances WHERE product_id = ? AND location_id = ? LIMIT 1',
              [li.product.id, a.slot.id]
            );
            if (existIb.length > 0) {
              await conn.query('UPDATE inventory_balances SET quantity = quantity + ?, updated_at = ? WHERE id = ?', [
                a.qty,
                completedAt,
                existIb[0].id,
              ]);
            } else {
              await conn.query(
                'INSERT INTO inventory_balances (product_id, location_id, quantity, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
                [li.product.id, a.slot.id, a.qty, completedAt, completedAt]
              );
            }
          }

          const nextStock = await refreshProductZoneAndStock(li.product.id);
          await conn.query(
            `INSERT INTO stock_transactions (product_id, user_id, type, quantity, stock_after, notes, reference, created_at, tenant_id)
             VALUES (?, ?, 'in', ?, ?, ?, ?, ?, 1)`,
            [li.product.id, managerId, li.accepted_qty, nextStock, `${putawayNote} | Inbound ${inbNum}`, inbNum, completedAt]
          );
          stats.txIn++;
          stats.minTxQty = Math.min(stats.minTxQty, li.accepted_qty);
        }

        if (!isLastDay) {
          await conn.query(
            `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'INBOUND_COMPLETED', 'inbound_shipments', ?, ?, 1)`,
            [managerId, inbId, completedAt]
          );
        }
      }

      // --- B. OUTBOUND (2-3 pengiriman/hari untuk 5 produk -> ~750-800 tx out padat + ~250 tx in ≈ 1.000 tx) ---
      const outboundWaves = isLastDay ? 1 : cal.isSunday ? 1 : cal.isPayday || cal.isWeekendPeak ? 3 : 2;

      for (let wave = 0; wave < outboundWaves; wave++) {
        const outItems = [];
        const buyer = pick(buyers);
        const staff = pick(staffs);

        // Pilih 3-4 produk per gelombang agar total transaksi mencapai ~1.000+ selama 3 bulan
        const shuffledProds = shuffle(products);
        const maxPick = isLastDay ? 2 : cal.isSunday ? 3 : cal.isPayday || cal.isWeekendPeak ? 4 : 3;

        for (const p of shuffledProds) {
          if (outItems.length >= maxPick) break;
          const prof = SKU_PROFILES[p.sku];
          if (prof.dropAfter && dateStr >= prof.dropAfter && (wave > 0 || rng() < 0.72)) {
            continue; // Simulasikan penurunan demand tajam GLP-001 di 2 minggu terakhir
          }

          const bals = await getProductSlotBalances(p.id);
          const availTotal = bals.reduce((s, b) => s + (Number(b.quantity) || 0), 0);
          const buffer = dateStr >= '2026-12-12' ? prof.endBuffer : 15;
          const maxCanTake = Math.max(0, availTotal - buffer);
          if (maxCanTake < 15) continue;

          const cyclic = 1 + 0.12 * Math.sin(dayIdx * 0.42 + prof.phase);
          const trendMult = 1 + prof.trend * progress;
          const paydayMult = cal.isPayday ? 1 + prof.paydayBoost : cal.isPrePayday ? 1 + prof.paydayBoost * 0.4 : 1;
          const weekendMult = cal.isWeekendPeak ? 1 + prof.weekendBoost : cal.isSunday ? 0.72 : 1;
          const promoMatch = wave === 0 ? PROMO_ANOMALIES.find((a) => a.date === dateStr && a.sku === p.sku) : null;
          const promoMult = promoMatch ? promoMatch.multiplier : 1;
          const noise = 0.88 + rng() * 0.24;

          const desired = Math.round(prof.baseQty * cyclic * trendMult * paydayMult * weekendMult * promoMult * noise);
          const qty = Math.min(maxCanTake, Math.max(15, desired));
          outItems.push({ product: p, bals, qty });
        }

        if (outItems.length === 0) continue;

        const outNum = `OUT-${dateStr.replace(/-/g, '')}-${String(outSeq++).padStart(3, '0')}`;
        const outHour = Math.min(17, 10 + wave * 2 + randInt(0, 1));
        const outMin = randInt(0, 45);
        const outCreatedAt = fmtDateTime(d, outHour, outMin);
        const arrivedAt = addMinutes(d, outHour, outMin, randInt(10, 20));
        const startedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(22, 38));
        const inspectedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(42, 65));
        const dispatchedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(70, 95));

        const totalOutUnits = outItems.reduce((s, it) => s + it.qty, 0);
        const carrier = pick(CARRIERS);
        const priority = cal.isPayday ? pick(['High', 'Urgent', 'Normal']) : pick(['Normal', 'Normal', 'High']);

        const [outRes] = await conn.query(
          `INSERT INTO outbound_shipments
           (outbound_number, outbound_type, destination, reference, scheduled_date, scheduled_time, assigned_staff, status, units, items_count, priority, notes, carrier, tracking_number, created_by, dock, arrived_at, started_at, inspection_completed_at, completed_at, shipped_at, inspector, fulfilled_units, created_at, updated_at, tenant_id)
           VALUES (?, 'Customer order', ?, ?, ?, '14:00:00', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            outNum,
            buyer.name,
            `DO-${outNum}`,
            dateStr,
            staff.name,
            isLastDay ? 'Scheduled' : 'Shipped',
            totalOutUnits,
            outItems.length,
            priority,
            isLastDay
              ? `Menunggu picking (${outItems.map((i) => `${i.product.sku}: ${i.qty} ${i.product.unit}`).join(', ')})`
              : 'Picking rak & pengiriman selesai',
            carrier,
            `TRK-${outNum}`,
            managerId,
            pick(DOCKS),
            isLastDay ? null : arrivedAt,
            startedAt,
            inspectedAt,
            dispatchedAt,
            dispatchedAt,
            isLastDay ? null : staff.name,
            isLastDay ? 0 : totalOutUnits,
            outCreatedAt,
            dispatchedAt || outCreatedAt,
          ]
        );
        const outId = outRes.insertId;
        stats.outbounds++;

        await conn.query(
          `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'OUTBOUND_CREATED', 'outbound_shipments', ?, ?, 1)`,
          [managerId, outId, outCreatedAt]
        );

        for (const it of outItems) {
          if (isLastDay) {
            await conn.query(
              `INSERT INTO outbound_shipment_items (outbound_shipment_id, product_id, quantity, ordered_qty, shipped_qty, fulfilled_qty, damaged_qty, notes, assigned_staff)
               VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?)`,
              [outId, it.product.id, it.qty, it.qty, `Menunggu picking rak (${it.qty} ${it.product.unit})`, staff.name]
            );
            continue;
          }

          let rem = it.qty;
          const pickAllocs = [];
          for (const bal of it.bals) {
            if (rem <= 0) break;
            const avail = Number(bal.quantity) || 0;
            if (avail <= 0) continue;
            const take = Math.min(avail, rem);
            pickAllocs.push({ bal, take });
            rem -= take;
          }

          const actualTaken = pickAllocs.reduce((s, a) => s + a.take, 0);
          if (actualTaken < 15) continue;

          const pickingNote = `Picking: ${pickAllocs.map((a) => `${a.bal.location_code}=${a.take}`).join(', ')} (${actualTaken} ${it.product.unit})`;
          const barcodes = JSON.stringify([`${it.product.sku}-OUT-${dateStr.replace(/-/g, '')}`]);

          await conn.query(
            `INSERT INTO outbound_shipment_items (outbound_shipment_id, product_id, quantity, ordered_qty, shipped_qty, fulfilled_qty, damaged_qty, notes, barcodes, assigned_staff)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
            [outId, it.product.id, it.qty, it.qty, actualTaken, actualTaken, pickingNote, barcodes, staff.name]
          );

          for (const pa of pickAllocs) {
            await conn.query('UPDATE inventory_balances SET quantity = quantity - ?, updated_at = ? WHERE id = ?', [
              pa.take,
              dispatchedAt,
              pa.bal.id,
            ]);
          }

          const nextStock = await refreshProductZoneAndStock(it.product.id);
          await conn.query(
            `INSERT INTO stock_transactions (product_id, user_id, type, quantity, stock_after, notes, reference, created_at, tenant_id)
             VALUES (?, ?, 'out', ?, ?, ?, ?, ?, 1)`,
            [it.product.id, managerId, actualTaken, nextStock, `${pickingNote} | Outbound ${outNum}`, outNum, dispatchedAt]
          );
          stats.txOut++;
          stats.minTxQty = Math.min(stats.minTxQty, actualTaken);
        }

        if (!isLastDay) {
          await conn.query(
            `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'OUTBOUND_DISPATCHED', 'outbound_shipments', ?, ?, 1)`,
            [managerId, outId, dispatchedAt]
          );
        }
      }
    }

    await conn.commit();
    console.log('\n✅ Reseed 5 produk & 3 supplier selesai & di-commit!', {
      ...stats,
      totalTransactions: stats.txIn + stats.txOut,
    });

    const [stSummary] = await conn.query(
      `SELECT type, COUNT(*) rows_cnt, MIN(quantity) min_qty, MAX(quantity) max_qty, SUM(quantity) total_qty
       FROM stock_transactions GROUP BY type`
    );
    const [prodSummary] = await conn.query(
      `SELECT p.sku, p.name, p.unit, s.name AS supplier, p.stock_quantity, p.reorder_level,
              COUNT(CASE WHEN st.type = 'out' THEN 1 END) AS tx_out,
              COALESCE(SUM(CASE WHEN st.type = 'out' THEN st.quantity ELSE 0 END), 0) AS total_out
       FROM products p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN stock_transactions st ON st.product_id = p.id
       GROUP BY p.id, p.sku, p.name, p.unit, s.name, p.stock_quantity, p.reorder_level
       ORDER BY total_out DESC`
    );
    const [mismatch] = await conn.query(
      `SELECT p.id, p.sku, p.stock_quantity, COALESCE(SUM(ib.quantity), 0) AS rack_sum
       FROM products p
       LEFT JOIN inventory_balances ib ON ib.product_id = p.id
       GROUP BY p.id, p.sku, p.stock_quantity
       HAVING p.stock_quantity != rack_sum`
    );

    console.log('Stock Transactions Summary:');
    console.table(stSummary);
    console.log('Products (5) & Suppliers (3) Summary:');
    console.table(prodSummary);
    console.log('Product vs Rack balance mismatches:', mismatch.length);
  } catch (err) {
    await conn.rollback();
    console.error('❌ Simulasi gagal, rollback dilakukan:', err);
    process.exitCode = 1;
  } finally {
    conn.release();
    await db.end();
  }
}

main();

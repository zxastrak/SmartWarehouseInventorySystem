/**
 * Simulasi 3+ Bulan Operasional Gudang SUSUNO (2026-09-01 s/d 2026-12-17)
 * Mencakup: Purchase Order -> Inbound (Putaway Rak) -> Inventory Balances -> Outbound (Picking Rak) -> Stock Transactions & Audit Logs
 *
 * Jalankan: node backend/scripts/simulate3Months.js
 */
const db = require('../config/db');

// Deterministic PRNG (Mulberry32)
function createRng(seed = 20260901) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20260901);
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

const NEW_PRODUCTS = [
  {
    sku: 'SKM-009',
    name: 'Susu Kental Manis Kaleng 370 G',
    description: 'Susu kental manis putih kemasan kaleng 370 gram (karton isi 48 kaleng)',
    product_type: 'Food & Beverage',
    category_id: 2, // Minuman
    supplier_id: 2,
    reorder_level: 25,
    unit: 'box',
    price: 14500,
    cost_price: 11800,
    weight: 18,
    weight_unit: 'kg',
  },
  {
    sku: 'MIE-010',
    name: 'Mie Instan Goreng Dus (40 pcs)',
    description: 'Mie instan goreng rasa original kemasan dus isi 40 bungkus',
    product_type: 'Food & Beverage',
    category_id: 1, // Sembako
    supplier_id: 4,
    reorder_level: 20,
    unit: 'box',
    price: 118000,
    cost_price: 102000,
    weight: 3.6,
    weight_unit: 'kg',
  },
  {
    sku: 'BMB-011',
    name: 'Bumbu Kaldu Ayam Sachet Pack',
    description: 'Bumbu penyedap kaldu ayam serbaguna kemasan pack isi 120 sachet',
    product_type: 'Condiments',
    category_id: 3, // Minyak & Bumbu
    supplier_id: 3,
    reorder_level: 30,
    unit: 'box',
    price: 24000,
    cost_price: 18500,
    weight: 1.5,
    weight_unit: 'kg',
  },
  {
    sku: 'STR-012',
    name: 'Sarden Kaleng Saus Tomat 425 G',
    description: 'Ikan sarden kaleng saus tomat kemasan besar 425 gram (dus isi 24 kaleng)',
    product_type: 'Food & Beverage',
    category_id: 1, // Sembako
    supplier_id: 2,
    reorder_level: 20,
    unit: 'box',
    price: 26500,
    cost_price: 21000,
    weight: 11,
    weight_unit: 'kg',
  },
];

const CARRIERS = ['JNE Cargo', 'Sicepat Ekspres', 'Armada Internal', 'Lalamove Box', 'Deliveree Truk', 'Wahana Logistik'];
const DOCKS = ['DOK-01', 'DOK-02', 'D-01', 'D-02'];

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

    console.log('1. Memeriksa & membersihkan data simulasi sebelumnya (prefix SIM-) jika ada...');
    await conn.query("DELETE FROM stock_transactions WHERE reference LIKE 'SIM-%'");
    await conn.query("DELETE isi FROM inbound_shipment_items isi JOIN inbound_shipments i ON isi.inbound_shipment_id = i.id WHERE i.inbound_number LIKE 'SIM-%'");
    await conn.query("DELETE osi FROM outbound_shipment_items osi JOIN outbound_shipments o ON osi.outbound_shipment_id = o.id WHERE o.outbound_number LIKE 'SIM-%'");
    await conn.query("DELETE poi FROM purchase_order_items poi JOIN purchase_orders po ON poi.purchase_order_id = po.id WHERE po.po_number LIKE 'SIM-%'");
    await conn.query("DELETE FROM inbound_shipments WHERE inbound_number LIKE 'SIM-%'");
    await conn.query("DELETE FROM outbound_shipments WHERE outbound_number LIKE 'SIM-%'");
    await conn.query("DELETE FROM purchase_orders WHERE po_number LIKE 'SIM-%'");
    await conn.query("DELETE FROM inventory_balances");
    await conn.query("UPDATE products SET stock_quantity = 0, zone_location = NULL, location_id = NULL");

    console.log('2. Memastikan 4 produk baru tersedia...');
    for (const np of NEW_PRODUCTS) {
      const [exists] = await conn.query('SELECT id FROM products WHERE sku = ? LIMIT 1', [np.sku]);
      if (exists.length === 0) {
        await conn.query(
          `INSERT INTO products (name, description, product_type, sku, category_id, supplier_id, stock_quantity, reorder_level, unit, price, cost_price, weight, weight_unit, tenant_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1, '2026-09-01 07:00:00', '2026-09-01 07:00:00')`,
          [np.name, np.description, np.product_type, np.sku, np.category_id, np.supplier_id, np.reorder_level, np.unit, np.price, np.cost_price, np.weight, np.weight_unit]
        );
        console.log(`   + Produk baru dibuat: ${np.sku} - ${np.name}`);
      }
    }

    const [users] = await conn.query('SELECT id, name, role FROM users ORDER BY id');
    const managers = users.filter((u) => u.role === 'manager');
    const staffs = users.filter((u) => u.role === 'staf');
    const managerId = managers[0]?.id || 1;

    const [suppliers] = await conn.query('SELECT id, name FROM suppliers ORDER BY id');
    const [buyers] = await conn.query('SELECT id, name FROM buyers ORDER BY id');
    const [products] = await conn.query('SELECT id, sku, name, stock_quantity, cost_price, price, supplier_id, zone_location, location_id FROM products ORDER BY id');

    // Load semua slot rak aktif dari storage_locations dikelompokkan per rack_code (A..J)
    const [allSlots] = await conn.query(
      `SELECT sl.id, UPPER(TRIM(sl.location_code)) AS location_code, r.rack_code
       FROM storage_locations sl
       JOIN racks r ON sl.rack_id = r.id
       WHERE sl.retired_at IS NULL
       ORDER BY r.id ASC, sl.id ASC`
    );

    const slotsByRack = new Map();
    const slotByCode = new Map();
    for (const s of allSlots) {
      if (!slotsByRack.has(s.rack_code)) slotsByRack.set(s.rack_code, []);
      slotsByRack.get(s.rack_code).push(s);
      slotByCode.set(s.location_code, s);
    }
    const rackCodes = Array.from(slotsByRack.keys());

    // Klasifikasi kecepatan perputaran produk: fast (>80 tx), medium (35-60 tx), slow (20-28 tx)
    const FAST_SKUS = new Set(['BRSMY5', 'BRSMY3', 'GLP-001', 'MIE-010']);
    const SLOW_SKUS = new Set(['DSFSDF', 'KPI-005', 'THM-006', 'GRM-008', 'BMB-011']);
    const getTier = (sku) => (FAST_SKUS.has(sku) ? 'fast' : SLOW_SKUS.has(sku) ? 'slow' : 'medium');

    // Petakan setiap produk ke ~60% slot di rack utamanya agar gudang terlihat terisi realistis (~55-65%)
    const productHomeSlots = new Map();
    products.forEach((p, idx) => {
      const rackCode = rackCodes[idx % rackCodes.length];
      const rackSlots = slotsByRack.get(rackCode) || allSlots;
      const usableCount = Math.max(15, Math.floor(rackSlots.length * 0.62));
      const usablePool = rackSlots.slice(0, usableCount);
      const prodsInThisRack = products.filter((_, i) => i % rackCodes.length === idx % rackCodes.length).length;
      const posInRack = Math.floor(idx / rackCodes.length);
      const chunkSize = Math.max(15, Math.ceil(usablePool.length / prodsInThisRack));
      const start = (posInRack * chunkSize) % usablePool.length;
      const slice = [];
      for (let k = 0; k < Math.min(usablePool.length, chunkSize); k++) {
        slice.push(usablePool[(start + k) % usablePool.length]);
      }
      productHomeSlots.set(p.id, slice);
    });

    console.log('3. Menyelaraskan saldo awal inventory_balances dengan products.stock_quantity...');
    for (const p of products) {
      const [balRows] = await conn.query(
        'SELECT ib.id, ib.location_id, ib.quantity, UPPER(TRIM(sl.location_code)) AS location_code FROM inventory_balances ib JOIN storage_locations sl ON ib.location_id = sl.id WHERE ib.product_id = ?',
        [p.id]
      );
      const currentBalSum = balRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
      const masterStock = Number(p.stock_quantity) || 0;

      if (masterStock > currentBalSum) {
        const diff = masterStock - currentBalSum;
        const candidateSlots = productHomeSlots.get(p.id);
        // Coba taruh ke slot pertama dari zone_location jika valid, atau home slot pertama
        let targetSlot = null;
        if (p.zone_location) {
          const firstCode = String(p.zone_location).split(',')[0].trim().toUpperCase();
          if (slotByCode.has(firstCode)) targetSlot = slotByCode.get(firstCode);
        }
        if (!targetSlot) targetSlot = candidateSlots[0];

        const [existBal] = await conn.query(
          'SELECT id, quantity FROM inventory_balances WHERE product_id = ? AND location_id = ? LIMIT 1',
          [p.id, targetSlot.id]
        );
        if (existBal.length > 0) {
          await conn.query('UPDATE inventory_balances SET quantity = quantity + ? WHERE id = ?', [diff, existBal[0].id]);
        } else {
          await conn.query(
            'INSERT INTO inventory_balances (product_id, location_id, quantity, created_at, updated_at) VALUES (?, ?, ?, "2026-09-01 07:00:00", "2026-09-01 07:00:00")',
            [p.id, targetSlot.id, diff]
          );
        }
      }
    }

    // Helper: baca stok produk & saldo slot saat ini dari DB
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
      await conn.query(
        'UPDATE products SET stock_quantity = ?, zone_location = ?, location_id = ? WHERE id = ?',
        [totalQty, zoneLoc, locId, productId]
      );
      return totalQty;
    }

    console.log('4. Menjalankan simulasi kronologis 2026-09-01 s/d 2026-12-17...');
    const startDate = new Date(2026, 8, 1); // 2026-09-01
    const endDate = new Date(2026, 11, 17); // 2026-12-17

    let poSeq = 1;
    let inbSeq = 1;
    let outSeq = 1;
    let stats = { pos: 0, inbounds: 0, outbounds: 0, txIn: 0, txOut: 0 };

    // Peluang harian per tier agar tercapai: fast (>80 tx), medium (30-60 tx), slow (20-28 tx)
    const INBOUND_PROB = { fast: 0.58, medium: 0.22, slow: 0.13 };
    const OUTBOUND_PROB = { fast: 0.72, medium: 0.27, slow: 0.15 };
    // Produk yang sengaja ditahan restock-nya di 12 hari terakhir agar kondisi akhir realistis (campuran Kritis/Wajib PO & Overstock)
    const LOW_STOCK_TARGET_SKUS = new Set(['KPI-005', 'THM-006', 'SKM-009', 'TPG-003']);

    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = fmtDate(d);
      const dayOfWeek = d.getDay(); // 0 = Sun
      const isLastDay = dateStr === '2026-12-17';
      const isLateWindow = dateStr >= '2026-11-28';

      // --- A. INBOUND (hampir setiap hari kerja agar flow cepat & lancar) ---
      const shouldInbound = dateStr === '2026-09-01' || isLastDay || (dayOfWeek !== 0 && rng() < 0.85);
      if (shouldInbound) {
        const supplier = pick(suppliers);
        const staff = pick(staffs);

        const prodWithStock = [];
        for (const p of products) {
          const [pr] = await conn.query('SELECT stock_quantity FROM products WHERE id = ?', [p.id]);
          prodWithStock.push({ ...p, currStock: Number(pr[0].stock_quantity) || 0, tier: getTier(p.sku) });
        }

        let chosenProducts;
        if (dateStr === '2026-09-01') {
          chosenProducts = prodWithStock; // Hari pertama isi semua produk
        } else {
          chosenProducts = prodWithStock.filter((p) => {
            if (isLateWindow && LOW_STOCK_TARGET_SKUS.has(p.sku)) return false;
            const boost = p.currStock < 25 ? 0.25 : 0;
            return rng() < INBOUND_PROB[p.tier] + boost;
          });
          if (chosenProducts.length === 0) {
            const fallbackPool = prodWithStock.filter((p) => p.tier === 'fast' && !(isLateWindow && LOW_STOCK_TARGET_SKUS.has(p.sku)));
            chosenProducts = [pick(fallbackPool.length ? fallbackPool : prodWithStock)];
          }
          if (chosenProducts.length > 8) {
            chosenProducts = shuffle(chosenProducts).slice(0, 8);
          }
        }

        const poNum = `PO-${dateStr.replace(/-/g, '')}-${String(poSeq++).padStart(3, '0')}`;
        const inbNum = `INB-${dateStr.replace(/-/g, '')}-${String(inbSeq++).padStart(3, '0')}`;

        const poHour = randInt(7, 10);
        const poMin = randInt(0, 45);
        const poCreatedAt = fmtDateTime(d, poHour, poMin);
        const poApprovedAt = addMinutes(d, poHour, poMin, randInt(10, 30));

        // Variasi keterlambatan & defect supplier untuk skor reliabilitas realistis
        const delayDays = supplier.id === 1 ? (rng() < 0.65 ? randInt(1, 4) : 0) : supplier.id === 3 ? (rng() < 0.3 ? 1 : 0) : 0;
        const expectedDateObj = new Date(d.getTime() - delayDays * 86400000);
        const poExpectedDate = fmtDate(expectedDateObj);

        let totalPoAmount = 0;
        const lineItems = chosenProducts.map((p) => {
          const qty = p.tier === 'fast' ? randInt(35, 75) : p.tier === 'medium' ? randInt(25, 55) : randInt(15, 35);
          const defectRate = supplier.id === 1 && rng() < 0.45 ? 0.06 : supplier.id === 3 && rng() < 0.2 ? 0.03 : 0;
          const damaged = isLastDay ? 0 : Math.floor(qty * defectRate);
          const accepted = qty - damaged;
          const cost = Number(p.cost_price) || 15000;
          totalPoAmount += qty * cost;
          return { product: p, ordered_qty: qty, accepted_qty: accepted, damaged_qty: damaged, cost };
        });

        const poStatus = isLastDay ? 'approved' : 'received';
        const [poRes] = await conn.query(
          `INSERT INTO purchase_orders (po_number, supplier_id, created_by, status, expected_date, expected_time, total_amount, payment_terms, reference, notes, deliver_to, approved_by, approved_at, created_at, updated_at, tenant_id)
           VALUES (?, ?, ?, ?, ?, '09:00:00', ?, 'Net 30', ?, 'Simulasi pengadaan stok gudang', 'Gudang Utama SUSUNO', ?, ?, ?, ?, 1)`,
          [poNum, supplier.id, managerId, poStatus, poExpectedDate, totalPoAmount, `REF-${poNum}`, managerId, poApprovedAt, poCreatedAt, poApprovedAt]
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
        const arrivedAt = addMinutes(d, poHour, poMin, randInt(35, 65));
        const startedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(70, 95));
        const inspectedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(100, 140));
        const completedAt = isLastDay ? null : addMinutes(d, poHour, poMin, randInt(145, 180));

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
               VALUES (?, ?, ?, 0, 0, 'Menunggu inspeksi dok', ?)`,
              [inbId, li.product.id, li.ordered_qty, staff.name]
            );
            continue;
          }

          // Bagi alokasi putaway ke 4-8 slot rak milik produk (prioritaskan slot yang masih kosong agar rak 3D terisi merata)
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

          const putawayNote = `Putaway: ${allocs.map((a) => `${a.slot.location_code}=${a.qty}`).join(', ')}`;
          const barcodes = JSON.stringify([`${li.product.sku}-${dateStr.replace(/-/g, '')}-01`]);

          await conn.query(
            `INSERT INTO inbound_shipment_items (inbound_shipment_id, product_id, ordered_qty, accepted_qty, damaged_qty, notes, barcodes, assigned_staff)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [inbId, li.product.id, li.ordered_qty, li.accepted_qty, li.damaged_qty, putawayNote, barcodes, staff.name]
          );

          // Update inventory_balances di setiap slot rak
          for (const a of allocs) {
            const [existIb] = await conn.query(
              'SELECT id FROM inventory_balances WHERE product_id = ? AND location_id = ? LIMIT 1',
              [li.product.id, a.slot.id]
            );
            if (existIb.length > 0) {
              await conn.query(
                'UPDATE inventory_balances SET quantity = quantity + ?, updated_at = ? WHERE id = ?',
                [a.qty, completedAt, existIb[0].id]
              );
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
        }

        if (!isLastDay) {
          await conn.query(
            `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'INBOUND_COMPLETED', 'inbound_shipments', ?, ?, 1)`,
            [managerId, inbId, completedAt]
          );
        }
      }

      // --- B. OUTBOUND (hampir setiap hari kerja agar barang terus keluar) ---
      const shouldOutbound = isLastDay || (dayOfWeek !== 0 && rng() < 0.92);
      if (shouldOutbound) {
        // Cari produk yang punya saldo > 4 di inventory_balances
        const availableProds = [];
        for (const p of products) {
          const bals = await getProductSlotBalances(p.id);
          const sum = bals.reduce((s, b) => s + (Number(b.quantity) || 0), 0);
          if (sum >= 5) availableProds.push({ product: p, total: sum, bals, tier: getTier(p.sku) });
        }

        if (availableProds.length > 0) {
          const buyer = pick(buyers);
          const staff = pick(staffs);
          let selected = availableProds.filter((ap) => {
            const p = isLateWindow && LOW_STOCK_TARGET_SKUS.has(ap.product.sku) ? 0.65 : OUTBOUND_PROB[ap.tier];
            return rng() < p;
          });
          if (selected.length === 0) {
            selected = [pick(availableProds)];
          }
          if (selected.length > 8) {
            selected = shuffle(selected).slice(0, 8);
          }

          const outNum = `OUT-${dateStr.replace(/-/g, '')}-${String(outSeq++).padStart(3, '0')}`;
          const outHour = randInt(11, 15);
          const outMin = randInt(0, 45);
          const outCreatedAt = fmtDateTime(d, outHour, outMin);
          const arrivedAt = addMinutes(d, outHour, outMin, randInt(10, 20));
          const startedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(25, 45));
          const inspectedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(50, 80));
          const dispatchedAt = isLastDay ? null : addMinutes(d, outHour, outMin, randInt(85, 115));

          const outItems = selected.map((sel) => {
            const maxTake = Math.max(2, Math.floor(sel.total * 0.45));
            const cap = sel.tier === 'fast' ? 40 : sel.tier === 'medium' ? 28 : 18;
            const qty = Math.min(sel.total, randInt(3, Math.min(cap, maxTake)));
            return { ...sel, qty };
          });
          const totalOutUnits = outItems.reduce((s, it) => s + it.qty, 0);
          const carrier = pick(CARRIERS);
          const priority = pick(['Normal', 'Normal', 'High', 'Urgent']);

          const [outRes] = await conn.query(
            `INSERT INTO outbound_shipments
             (outbound_number, outbound_type, destination, reference, scheduled_date, scheduled_time, assigned_staff, status, units, items_count, priority, notes, carrier, tracking_number, created_by, dock, arrived_at, started_at, inspection_completed_at, completed_at, shipped_at, inspector, fulfilled_units, created_at, updated_at, tenant_id)
             VALUES (?, 'Customer order', ?, ?, ?, '13:00:00', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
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
              isLastDay ? 'Menunggu picking dari rak oleh staf' : 'Picking rak & pengiriman selesai',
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
                 VALUES (?, ?, ?, ?, 0, 0, 0, 'Menunggu picking rak', ?)`,
                [outId, it.product.id, it.qty, it.qty, staff.name]
              );
              continue;
            }

            // Picking dari slot yang benar-benar ada saldo di inventory_balances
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
            const pickingNote = `Picking: ${pickAllocs.map((a) => `${a.bal.location_code}=${a.take}`).join(', ')}`;
            const barcodes = JSON.stringify([`${it.product.sku}-OUT-${dateStr.replace(/-/g, '')}`]);

            await conn.query(
              `INSERT INTO outbound_shipment_items (outbound_shipment_id, product_id, quantity, ordered_qty, shipped_qty, fulfilled_qty, damaged_qty, notes, barcodes, assigned_staff)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
              [outId, it.product.id, it.qty, it.qty, actualTaken, actualTaken, pickingNote, barcodes, staff.name]
            );

            for (const pa of pickAllocs) {
              await conn.query(
                'UPDATE inventory_balances SET quantity = quantity - ?, updated_at = ? WHERE id = ?',
                [pa.take, dispatchedAt, pa.bal.id]
              );
            }

            const nextStock = await refreshProductZoneAndStock(it.product.id);
            await conn.query(
              `INSERT INTO stock_transactions (product_id, user_id, type, quantity, stock_after, notes, reference, created_at, tenant_id)
               VALUES (?, ?, 'out', ?, ?, ?, ?, ?, 1)`,
              [it.product.id, managerId, actualTaken, nextStock, `${pickingNote} | Outbound ${outNum}`, outNum, dispatchedAt]
            );
            stats.txOut++;
          }

          if (!isLastDay) {
            await conn.query(
              `INSERT INTO audit_logs (user_id, action, table_affected, record_id, created_at, tenant_id) VALUES (?, 'OUTBOUND_DISPATCHED', 'outbound_shipments', ?, ?, 1)`,
              [managerId, outId, dispatchedAt]
            );
          }
        }
      }
    }

    await conn.commit();
    console.log('\n✅ Simulasi 3+ bulan selesai & di-commit!', stats);

    // Verifikasi akhir
    const [inbRange] = await conn.query('SELECT MIN(scheduled_date) min_d, MAX(scheduled_date) max_d, COUNT(*) cnt FROM inbound_shipments');
    const [outRange] = await conn.query('SELECT MIN(scheduled_date) min_d, MAX(scheduled_date) max_d, COUNT(*) cnt FROM outbound_shipments');
    const [stRange] = await conn.query('SELECT MIN(created_at) min_d, MAX(created_at) max_d, COUNT(*) cnt FROM stock_transactions');
    const [rackStats] = await conn.query(
      `SELECT r.rack_code, COUNT(DISTINCT ib.location_id) active_slots, COALESCE(SUM(ib.quantity), 0) total_units
       FROM racks r
       LEFT JOIN storage_locations sl ON sl.rack_id = r.id AND sl.retired_at IS NULL
       LEFT JOIN inventory_balances ib ON ib.location_id = sl.id AND ib.quantity > 0
       GROUP BY r.id, r.rack_code ORDER BY r.id`
    );
    const [mismatch] = await conn.query(
      `SELECT p.id, p.sku, p.stock_quantity, COALESCE(SUM(ib.quantity), 0) AS rack_sum
       FROM products p
       LEFT JOIN inventory_balances ib ON ib.product_id = p.id
       GROUP BY p.id, p.sku, p.stock_quantity
       HAVING p.stock_quantity != rack_sum`
    );

    console.log('Inbound range:', inbRange[0]);
    console.log('Outbound range:', outRange[0]);
    console.log('StockTransactions range:', stRange[0]);
    console.log('Rack utilization (A..J):');
    console.table(rackStats);
    const [txPerProd] = await conn.query(
      `SELECT p.sku, p.name, p.stock_quantity,
              SUM(CASE WHEN st.type = 'in' THEN 1 ELSE 0 END) AS tx_in,
              SUM(CASE WHEN st.type = 'out' THEN 1 ELSE 0 END) AS tx_out,
              COUNT(st.id) AS total_tx
       FROM products p
       LEFT JOIN stock_transactions st ON st.product_id = p.id AND st.reference LIKE 'SIM-%'
       GROUP BY p.id, p.sku, p.name, p.stock_quantity
       ORDER BY total_tx DESC, p.id ASC`
    );
    console.log('Transactions per product (SIM- 3 months):');
    console.table(txPerProd);
    console.log('Product vs Rack balance mismatches:', mismatch.length);
    if (mismatch.length > 0) console.table(mismatch);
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

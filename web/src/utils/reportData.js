import { stockStatus } from "../data/inventory.js";

const DATE_KEY_FMT = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Jakarta",
});

const READABLE_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

const DATE_KEY_CACHE = new Map();

function parseDate(value) {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  const str = String(value);
  return new Date(/(Z|[+-]\d{2}:\d{2})$/.test(str) ? str : (str.length === 10 ? str + "T00:00:00" : str) + "+07:00");
}

const dateKey = (value) => {
  if (!value) return DATE_KEY_FMT.format(new Date());
  const key = String(value);
  const cached = DATE_KEY_CACHE.get(key);
  if (cached !== undefined) return cached;
  const formatted = DATE_KEY_FMT.format(parseDate(key));
  if (DATE_KEY_CACHE.size > 12000) DATE_KEY_CACHE.clear();
  DATE_KEY_CACHE.set(key, formatted);
  return formatted;
};

const todayKey = () => DATE_KEY_FMT.format(new Date());

const readableDate = (value) => READABLE_DATE_FMT.format(parseDate(value));

function periodBounds(period, records, custom = {}) {
  const today = todayKey();
  if (period === "custom") return { start: custom.start, end: custom.end };
  if (period === "today") return { start: today, end: today };
  if (period === "month") return { start: today.slice(0, 7) + "-01", end: today };
  let minDate = null;
  for (let i = 0; i < (records || []).length; i++) {
    const dk = dateKey(records[i].date);
    if (!minDate || dk < minDate) minDate = dk;
  }
  return { start: minDate || today, end: today };
}

function inventoryReport(items) {
  return (items || []).map((item) => {
    const unitVal = Number.isFinite(item.unitCost)
      ? item.unitCost
      : Number.isFinite(item.cost_price)
      ? item.cost_price
      : Number.isFinite(item.price)
      ? item.price
      : null;
    const currency = item.costCurrency || "IDR";
    return {
      ...item,
      status: stockStatus(item),
      value: unitVal !== null && unitVal >= 0 && currency === "IDR" ? item.current * unitVal : null,
    };
  });
}

function inventorySummary(rows) {
  let healthy = 0;
  let zero = 0;
  let valueSum = 0;
  let allValued = true;
  const cats = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.status === "In Stock") healthy++;
    else if (r.status === "Out of Stock") zero++;
    if (r.value === null) allValued = false;
    else valueSum += r.value;
    cats.add(r.category);
  }
  return {
    count: rows.length,
    healthy,
    zero,
    low: rows.length - healthy - zero,
    value: allValued ? valueSum : null,
    categories: cats.size,
  };
}

function movementSummary(rows) {
  let inbound = 0;
  let outbound = 0;
  let adjustment = 0;
  let adjustmentRecords = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.type === "Inbound received") inbound += Math.max(0, row.change);
    else if (row.type === "Outbound shipped") outbound += Math.abs(Math.min(0, row.change));
    else if (row.type === "Stock adjustment") {
      adjustment += row.change;
      adjustmentRecords++;
    }
  }
  return { inbound, outbound, adjustment, adjustmentRecords };
}

function movementChart(rows) {
  const byDate = new Map();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const d = dateKey(row.date);
    let bucket = byDate.get(d);
    if (!bucket) {
      bucket = { date: d, inbound: 0, outbound: 0 };
      byDate.set(d, bucket);
    }
    if (row.type === "Inbound received") bucket.inbound += Math.max(0, row.change);
    else if (row.type === "Outbound shipped") bucket.outbound += Math.abs(Math.min(0, row.change));
  }
  return Array.from(byDate.values()).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function supplierReport(orders) {
  const bySup = new Map();
  for (let i = 0; i < orders.length; i++) {
    const row = orders[i];
    let entry = bySup.get(row.supplier);
    if (!entry) {
      entry = { supplier: row.supplier, orders: 0, received: 0, ordered: 0, completed: 0, unknown: 0 };
      bySup.set(row.supplier, entry);
    }
    entry.orders++;
    if (row.status === "Received") entry.completed++;
    const isKnown = !row.receiptQuantitiesUnknown && Array.isArray(row.products) && row.products.every((item) => item.received != null);
    if (isKnown) {
      for (let j = 0; j < row.products.length; j++) {
        entry.received += row.products[j].received || 0;
        entry.ordered += row.products[j].quantity || 0;
      }
    } else {
      entry.unknown++;
    }
  }
  return Array.from(bySup.values()).map((e) => ({
    ...e,
    fulfilment: e.ordered ? +((e.received / e.ordered) * 100).toFixed(1) : null,
  }));
}

export {
  dateKey,
  inventoryReport,
  inventorySummary,
  movementChart,
  movementSummary,
  parseDate,
  periodBounds,
  readableDate,
  supplierReport,
  todayKey,
};

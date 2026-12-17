import { outboundTypes } from "../data/outbound.js";
function validateOutboundDetails(draft) {
  const type = outboundTypes.find((row) => row.name === draft.type);
  if (!type) return "Choose an outbound type.";
  if (!draft.destination?.trim() || draft.destination.trim().length > 120) return "Enter a destination for this outbound request.";
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) && !Number.isNaN(Date.parse(draft.date)) && new Date(draft.date).toISOString().slice(0, 10) === draft.date;
  if (!validDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) return "Choose a valid ship date and time.";
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (draft.date < todayStr) return "Ship date cannot be in the past.";
  const selectedAt = new Date(`${draft.date}T${draft.time}:00`);
  if (Number.isNaN(selectedAt.getTime()) || selectedAt.getTime() < now.getTime() + 30 * 60 * 1000) {
    return "Ship time must be at least 30 minutes from now.";
  }
  if (!["Normal", "High", "Urgent"].includes(draft.priority)) return "Choose a priority.";
  return "";
}
function validateOutboundItems(products, inventory) {
  if (!products?.length) return "Add at least one product.";
  const seen = /* @__PURE__ */ new Set();
  for (const row of products) {
    const item = inventory.find((value) => value.sku === row.sku);
    if (!item || seen.has(row.sku)) return "A selected product is unavailable or duplicated.";
    seen.add(row.sku);
    if (!Number.isSafeInteger(Number(row.quantity)) || Number(row.quantity) <= 0) return `Enter a whole quantity greater than zero for ${item.name}.`;
    if (Number(row.quantity) > item.current) return `${item.name}: quantity exceeds available stock (${item.current}).`;
  }
  return "";
}
function createOutboundRecord({ draft, shipments, inventory, user, date }) {
  const error = validateOutboundDetails(draft) || validateOutboundItems(draft.products, inventory);
  if (error) return { error };
  const dateCompact = String(draft.date || new Date().toISOString().slice(0, 10)).replace(/-/g, "");
  const prefix = `OUT-${dateCompact}-`;
  const seq = shipments.reduce((max, row) => {
    const id = String(row.id || "");
    if (!id.startsWith(prefix)) return max;
    const n = Number(id.slice(prefix.length)) || 0;
    return Math.max(max, n);
  }, 0) + 1;
  const seqStr = String(seq).padStart(3, "0");
  const type = outboundTypes.find((row) => row.name === draft.type);
  const reference = draft.reference.trim() || `${type.prefix}-${dateCompact}-${seqStr}`;
  if (shipments.some((row) => row.reference.toLowerCase() === reference.toLowerCase())) return { error: "This request reference already has an outbound shipment." };
  const products = draft.products.map((row) => {
    const item = inventory.find((value) => value.sku === row.sku);
    return { sku: item.sku, name: item.name, category: item.category, rack: item.rack, quantity: Number(row.quantity), availableAtCreation: item.current };
  });
  return { shipment: { id: `${prefix}${seqStr}`, type: draft.type, destination: draft.destination.trim(), reference, date: draft.date, time: draft.time, dock: draft.dock || "1", priority: draft.priority, notes: draft.notes.trim(), products, items: products.length, units: products.reduce((sum, row) => sum + row.quantity, 0), status: "Scheduled", staff: draft.staff?.trim() || "Semua Staf Lapangan", createdAt: date } };
}
function downloadOutboundList(rows) {
  const keys = ["id", "reference", "type", "destination", "date", "time", "items", "units", "status", "staff"];
  const escape = (value) => '"' + String(value ?? "").replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"';
  const csv = "\uFEFF" + [keys, ...rows.map((row) => keys.map((key) => row[key]))].map((row) => row.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "susuno-outbound-list.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
export {
  createOutboundRecord,
  downloadOutboundList,
  validateOutboundDetails,
  validateOutboundItems
};

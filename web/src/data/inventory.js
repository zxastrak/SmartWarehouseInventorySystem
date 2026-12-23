// Clean inventory state ready for API data
export const inventorySeed = [];

export const categories = [
  "Electronics",
  "PPE",
  "Equipment",
  "Storage",
  "Safety",
  "Hardware",
  "Accessories"
];

export function isActiveInventoryItem(item) {
  if (!item) return false;
  if (item.is_in_inventory === false) return false;
  if (Number(item.current || 0) === 0 && item.pending_inbound) {
    const rack = String(item.rack || '');
    if (!item.location_id || rack === 'Unassigned' || rack === 'Dock Staging') {
      return false;
    }
  }
  return true;
}

export function stockStatus(item) {
  if (!item || Number(item.current || 0) === 0) return "Out of Stock";
  const reorder = Number(item.reorder) > 0 ? Number(item.reorder) : 15;
  if (item.current < Math.min(reorder, 15)) return "Critical";
  if (item.current < reorder) return "Low";
  return "In Stock";
}

export const movementSeed = [];

export const movementTypes = [
  "Inbound received",
  "Inbound damaged",
  "Outbound shipped",
  "Rack transfer",
  "Stock adjustment"
];

export const movementColumns = [
  ["date", "Date & time"],
  ["type", "Movement type"],
  ["reference", "Reference"],
  ["change", "Quantity"],
  ["rack", "Warehouse & rack"],
  ["user", "Created by"],
  ["reason", "Reason"],
  ["after", "Balance"]
];

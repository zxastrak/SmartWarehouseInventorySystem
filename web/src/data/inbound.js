export const inboundSeed = [];

export const purchaseOrders = [];

export const inboundStatuses = ["Scheduled", "Order", "Arrived", "Inspect", "Inspecting", "Inspected", "Review", "Complete", "Received", "Issue"];

export const orderUnits = (order) => (order.products || []).reduce((sum, item) => sum + item.quantity, 0);

export function inboundDate(date, long = false) {
  if (!date) return '-';
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '-';
  return new Intl.DateTimeFormat("en-US", {
    month: long ? "long" : "short",
    day: "numeric",
    ...(long ? { year: "numeric" } : {})
  }).format(parsed);
}

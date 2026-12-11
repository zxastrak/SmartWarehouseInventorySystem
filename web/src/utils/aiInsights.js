export const insightUsageAssumptions = {};
const kinds = {};
export function computeDailyUsageMap(movements = [], windowDays = 14) {
  const cutoff = Date.now() - windowDays * 86400000;
  const totals = {};
  for (const m of movements || []) {
    const qty = Number(m.change);
    if (!m.sku || !Number.isFinite(qty) || qty >= 0) continue;
    const ts = Date.parse(m.date);
    if (!Number.isNaN(ts) && ts < cutoff) continue;
    totals[m.sku] = (totals[m.sku] || 0) + Math.abs(qty);
  }
  const usageMap = {};
  for (const [sku, sumOut] of Object.entries(totals)) {
    if (sumOut > 0) usageMap[sku] = Number((sumOut / windowDays).toFixed(2));
  }
  return usageMap;
}

export function buildInventoryInsights(items = [], movements = []) {
  const dynamicUsage = computeDailyUsageMap(movements);
  const products = (items || []).map(item => {
    const dailyUsage = dynamicUsage[item.sku] || insightUsageAssumptions[item.sku] || null;
    const daysLeft = dailyUsage ? Math.ceil(item.current / dailyUsage) : (item.current === 0 ? 0 : null);
    const kind = kinds[item.sku] || (item.current <= 0 ? 'restock' : item.current < item.reorder ? 'restock' : 'reorder');
    return {
      ...item,
      dailyUsage,
      daysLeft,
      gap: Math.max(0, item.reorder - item.current),
      kind,
    };
  });
  const atRisk = products.filter(item => item.current < item.reorder || (item.daysLeft !== null && item.daysLeft <= 14))
    .sort((a, b) => a.current - b.current || a.name.localeCompare(b.name));
  const modeled = products.filter(item => item.dailyUsage);
  const forecast = Array.from({ length: 15 }, (_, day) => {
    const stockouts = modeled.filter(item => item.current - item.dailyUsage * day <= 0).length;
    return { day, stockouts, percent: modeled.length ? (stockouts / modeled.length) * 100 : 0 };
  });
  return {
    atRisk,
    modeled,
    forecast,
    critical: atRisk.filter(item => item.current === 0 || (item.daysLeft !== null && item.daysLeft <= 4)).length,
    actions: atRisk.length,
  };
}
export const insightActionLabels = { restock: 'Review restock', location: 'Review location', reorder: 'Review reorder' };

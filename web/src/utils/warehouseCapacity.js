export function countUniqueOccupiedSlots(slots = []) {
  if (!Array.isArray(slots)) return 0;
  const uniqueCodes = new Set(
    slots
      .map((s) =>
        String(
          s?.location_code ||
            s?.address_code ||
            s?.code ||
            s?.slot_code ||
            `${s?.rack_id}:${s?.bay_number}:${s?.level_number}:${s?.position_number}`
        )
          .trim()
          .toUpperCase()
      )
      .filter(Boolean)
  );
  return uniqueCodes.size;
}

export function computeWarehouseCapacity({
  activeInventory = [],
  warehouse = null,
  layoutSnapshot = null,
  layoutOccupiedCount = null,
} = {}) {
  const occupied = new Set();
  activeInventory.forEach((item) => {
    if ((Number(item.current) || 0) > 0) {
      const rawSlot = item.slot || item.location_code || item.rack || item.id || item.sku;
      if (typeof rawSlot === "string" && rawSlot.includes(",")) {
        rawSlot
          .split(",")
          .map((t) => t.trim())
          .filter((t) => t && t.toUpperCase() !== "UNASSIGNED")
          .forEach((t) => occupied.add(t));
      } else if (rawSlot && String(rawSlot).trim().toUpperCase() !== "UNASSIGNED") {
        occupied.add(rawSlot);
      }
    }
  });

  const snapshotOccupied = Array.isArray(layoutSnapshot?.occupied_slots)
    ? countUniqueOccupiedSlots(layoutSnapshot.occupied_slots)
    : Array.isArray(warehouse?.occupied_slots)
      ? warehouse.occupied_slots.length
      : null;

  const used =
    layoutOccupiedCount !== null
      ? layoutOccupiedCount
      : snapshotOccupied !== null
        ? snapshotOccupied
        : occupied.size;

  const racks = layoutSnapshot?.racks || warehouse?.layout?.racks || warehouse?.racks || [];
  const layoutSlots = Array.isArray(racks)
    ? racks
        .filter((r) => !r.retired_at)
        .reduce((sum, r) => {
          const levels = Number(r.level_count ?? r.levels) || 0;
          const bays = Number(r.bay_count ?? r.bays) || 0;
          const isRot = Number(r.rotation) === 90 || Number(r.rotation) === 270;
          const rawLen = Number(r.length_mm) || 0;
          const rawDep = Number(r.depth_mm) || 0;
          const rw = isRot ? rawDep : rawLen;
          const rl = isRot ? rawLen : rawDep;
          const isVertical = Boolean(r.slot_rotated || isRot || rl > rw);
          const shortDim = isVertical ? rw : rl;
          const slotDepthSpan = Number(r.slot_depth_mm) || 500;
          const hasExplicitDepthUnit = Number(r.slot_depth_mm) > 0 || r.merge_slots !== undefined;
          const positionsPerBay = r.merge_slots
            ? 1
            : Number(r.positions_per_bay ?? r.positionsPerBay) ||
              (hasExplicitDepthUnit && shortDim > 0
                ? Math.max(1, Math.round(shortDim / Math.max(100, slotDepthSpan)))
                : 1);
          return sum + (Number(r.slots?.length ?? r.totalSlots ?? (levels && bays ? levels * bays * positionsPerBay : 0)) || 0);
        }, 0)
    : 0;

  const total = Number(layoutSnapshot?.warehouse?.total_slots || warehouse?.totalSlots || warehouse?.total_slots || layoutSlots) || 0;
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

  return {
    usedSlots: used,
    totalSlots: total,
    usedPercent: pct,
    availableSlots: Math.max(0, total - used),
  };
}

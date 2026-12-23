/**
 * Helper untuk menghubungkan rak secara otomatis ke lorong (aisle) terdekat
 * pada gudang yang sama melalui tabel rack_aisle_access (is_primary = 1).
 */

async function autoLinkNearestAisle(conn, warehouseId, rack) {
  if (!conn || !warehouseId || !rack?.id) return null;

  const [existing] = await conn.query(
    `SELECT raa.aisle_id, a.aisle_code, a.name AS aisle_name
     FROM rack_aisle_access raa
     JOIN aisles a ON a.id = raa.aisle_id
     WHERE raa.rack_id = ? AND raa.is_primary = 1 AND a.retired_at IS NULL
     LIMIT 1`,
    [rack.id]
  );
  if (existing.length > 0) {
    return existing[0];
  }

  const [aisles] = await conn.query(
    `SELECT id, aisle_code, name, x_mm, y_mm, width_mm, length_mm
     FROM aisles
     WHERE warehouse_id = ? AND retired_at IS NULL
     ORDER BY id ASC`,
    [warehouseId]
  );
  if (!aisles || aisles.length === 0) return null;

  const rot = Number(rack.rotation || 0);
  const rW = rot === 90 || rot === 270 ? Number(rack.depth_mm || 0) : Number(rack.length_mm || 0);
  const rH = rot === 90 || rot === 270 ? Number(rack.length_mm || 0) : Number(rack.depth_mm || 0);
  const rx1 = Number(rack.x_mm || 0);
  const ry1 = Number(rack.y_mm || 0);
  const rx2 = rx1 + rW;
  const ry2 = ry1 + rH;
  const rCx = (rx1 + rx2) / 2;

  let best = null;
  let bestDist = Infinity;

  for (const a of aisles) {
    const ax1 = Number(a.x_mm || 0);
    const ay1 = Number(a.y_mm || 0);
    const ax2 = ax1 + Number(a.width_mm || 0);
    const ay2 = ay1 + Number(a.length_mm || 0);

    const dx = Math.max(0, ax1 - rx2, rx1 - ax2);
    const dy = Math.max(0, ay1 - ry2, ry1 - ay2);
    const dist = Math.hypot(dx, dy);

    if (dist < bestDist) {
      bestDist = dist;
      best = a;
    }
  }

  if (!best) return null;

  const aCx = Number(best.x_mm || 0) + Number(best.width_mm || 0) / 2;
  const accessSide = aCx <= rCx ? 'left' : 'right';

  await conn.query(
    `INSERT IGNORE INTO rack_aisle_access (rack_id, aisle_id, access_side, is_primary)
     VALUES (?, ?, ?, 1)`,
    [rack.id, best.id, accessSide]
  );

  return {
    aisle_id: best.id,
    aisle_code: best.aisle_code,
    aisle_name: best.name,
  };
}

module.exports = { autoLinkNearestAisle };

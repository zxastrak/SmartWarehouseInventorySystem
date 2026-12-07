/**
 * Utilitas Copy & Paste entitas tata letak gudang (Rack, Aisle, Layout Object, Zone).
 * Menangani pencarian posisi kosong bebas benturan serta penomoran kode unik otomatis.
 */

import geometry from '../../../../../shared/layout-core/src/geometry.js';
import { getNextRackCode } from './rackNaming.js';

const { footprint, overlaps } = geometry;

export function allocateUniqueCodeFromList(existingItems = [], codeField = 'rack_code', preferredCode = 'R-01') {
  const used = new Set(
    (existingItems || [])
      .map((r) => String(r?.[codeField] || r?.code || '').trim().toUpperCase())
      .filter(Boolean)
  );
  const cleanPreferred = String(preferredCode || 'ITEM-01').trim().toUpperCase() || 'ITEM-01';
  if (!used.has(cleanPreferred)) {
    return cleanPreferred;
  }
  const match = cleanPreferred.match(/^(.*?)(\d+)$/);
  if (match) {
    const [, prefix, digits] = match;
    let num = Number(digits) + 1;
    while (used.has(`${prefix}${String(num).padStart(digits.length, '0')}`)) {
      num += 1;
    }
    return `${prefix}${String(num).padStart(digits.length, '0')}`;
  }
  let suffix = 2;
  while (used.has(`${cleanPreferred}-${suffix}`)) {
    suffix += 1;
  }
  return `${cleanPreferred}-${suffix}`;
}

export function getEntityRect(type, item) {
  const x = Math.round(Number(item?.x_mm) || 0);
  const y = Math.round(Number(item?.y_mm) || 0);
  if (type === 'rack') {
    const rot = Number(item?.rotation) || 0;
    const len = Math.max(100, Math.round(Number(item?.length_mm) || 2400));
    const dep = Math.max(100, Math.round(Number(item?.depth_mm) || 1000));
    const fp = footprint(len, dep, rot);
    return { x, y, width: fp.width, depth: fp.depth };
  }
  if (type === 'layout_object') {
    const rot = Number(item?.rotation) || 0;
    const w = Math.max(100, Math.round(Number(item?.width_mm) || 2000));
    const l = Math.max(100, Math.round(Number(item?.length_mm) || 2000));
    const fp = footprint(w, l, rot);
    return { x, y, width: fp.width, depth: fp.depth };
  }
  return {
    x,
    y,
    width: Math.max(100, Math.round(Number(item?.width_mm) || 2000)),
    depth: Math.max(100, Math.round(Number(item?.length_mm) || 5000)),
  };
}

function isPasteShiftValid(entries, dx, dy, store, warehouse) {
  const whW = Math.max(1000, Number(warehouse?.width_mm) || 50000);
  const whL = Math.max(1000, Number(warehouse?.length_mm) || 80000);
  const shiftedRects = [];

  for (const { type, rect } of entries) {
    const sx = rect.x + dx;
    const sy = rect.y + dy;
    if (sx < 0 || sy < 0 || sx + rect.width > whW || sy + rect.depth > whL) {
      return false;
    }

    const candidateRect = { x: sx, y: sy, width: rect.width, depth: rect.depth };

    if (type !== 'zone' && store?.spatialHash) {
      const hits = store.spatialHash.query(candidateRect);
      if (type === 'aisle') {
        if (hits.some((k) => String(k).startsWith('rack:'))) {
          return false;
        }
      } else if (hits.length > 0) {
        return false;
      }
    }

    // Pastikan antar-item hasil tempel tidak saling menimpa (kecuali sesama aisle atau zone)
    if (type !== 'zone') {
      for (const prev of shiftedRects) {
        if (type === 'aisle' && prev.type === 'aisle') continue;
        if (prev.type !== 'zone' && overlaps(candidateRect, prev.rect)) {
          return false;
        }
      }
    }

    shiftedRects.push({ type, rect: candidateRect });
  }

  return true;
}

export function findNonCollidingPasteOffset(clipboardItems, store, { pasteStep = 1, slotConfig = null } = {}) {
  const wh = store?.snapshot?.warehouse || { width_mm: 50000, length_mm: 80000 };
  const entries = clipboardItems.map(({ type, item }) => ({
    type,
    item,
    rect: getEntityRect(type, item),
  }));

  if (entries.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { rect } of entries) {
    if (rect.x < minX) minX = rect.x;
    if (rect.y < minY) minY = rect.y;
    if (rect.x + rect.width > maxX) maxX = rect.x + rect.width;
    if (rect.y + rect.depth > maxY) maxY = rect.y + rect.depth;
  }

  const groupW = Math.max(500, maxX - minX);
  const groupD = Math.max(500, maxY - minY);
  const stepN = Math.max(1, Number(pasteStep) || 1);
  const gridStepX = Math.max(250, Math.round(Number(slotConfig?.depthMm) || 500));
  const gridStepY = Math.max(250, Math.round(Number(slotConfig?.depthMm) || 500));

  const tried = new Set();
  const tryOffset = (dx, dy) => {
    const rdx = Math.round(dx);
    const rdy = Math.round(dy);
    const key = `${rdx}:${rdy}`;
    if (tried.has(key)) return null;
    tried.add(key);
    return isPasteShiftValid(entries, rdx, rdy, store, wh) ? { dx: rdx, dy: rdy } : null;
  };

  // 1. Prioritaskan posisi berdampingan langsung (kanan, bawah, kiri, atas) sesuai kelipatan pasteStep
  const primaryCandidates = [
    [groupW * stepN, 0],
    [0, groupD * stepN],
    [groupW, 0],
    [0, groupD],
    [-groupW * stepN, 0],
    [0, -groupD * stepN],
    [groupW + gridStepX, 0],
    [0, groupD + gridStepY],
  ];

  for (const [dx, dy] of primaryCandidates) {
    const hit = tryOffset(dx, dy);
    if (hit) return hit;
  }

  // 2. Pindai grid gudang dari area terdekat untuk mencari ruang kosong
  for (let gy = 0; gy + groupD <= wh.length_mm; gy += gridStepY) {
    for (let gx = 0; gx + groupW <= wh.width_mm; gx += gridStepX) {
      const hit = tryOffset(gx - minX, gy - minY);
      if (hit) return hit;
    }
  }

  // 3. Fallback zona tetap diperbolehkan meskipun di atas lantai terisi
  if (entries.every((e) => e.type === 'zone')) {
    return tryOffset(500 * stepN, 500 * stepN) || { dx: 0, dy: 0 };
  }

  return null;
}

export function pasteClipboardItems(
  clipboardItems,
  store,
  { slotConfig = null, rackNamingFormat = null, pasteStep = 1 } = {}
) {
  if (!Array.isArray(clipboardItems) || clipboardItems.length === 0 || !store) {
    return { ok: false, reason: 'EMPTY_CLIPBOARD', created: [] };
  }

  const offset = findNonCollidingPasteOffset(clipboardItems, store, { pasteStep, slotConfig });
  if (!offset) {
    return {
      ok: false,
      reason: 'NO_SPACE',
      message: 'Tidak ada ruang kosong di gudang untuk menempel item tanpa tumpang tindih.',
      created: [],
    };
  }

  const created = [];
  for (const { type, item } of clipboardItems) {
    const targetX = Math.round((Number(item.x_mm) || 0) + offset.dx);
    const targetY = Math.round((Number(item.y_mm) || 0) + offset.dy);

    if (type === 'rack') {
      const rackCode = rackNamingFormat?.enabled
        ? getNextRackCode(rackNamingFormat, store.snapshot?.racks || [])
        : allocateUniqueCodeFromList(store.snapshot?.racks || [], 'rack_code', item.rack_code || 'R-01');

      const newRack = store.addRack({
        rack_code: rackCode,
        zone_id: item.zone_id || null,
        x_mm: targetX,
        y_mm: targetY,
        length_mm: item.length_mm,
        depth_mm: item.depth_mm,
        height_mm: item.height_mm,
        rotation: item.rotation || 0,
        color_hex: item.color_hex || '#449e8a',
        level_count: item.level_count || 3,
        bay_count: item.bay_count || 1,
        slot_width_mm: item.slot_width_mm,
        slot_depth_mm: item.slot_depth_mm,
        merge_slots: Boolean(item.merge_slots),
        slot_rotated: item.slot_rotated,
      });
      created.push({ type: 'rack', item: newRack });
    } else if (type === 'aisle') {
      const aisleCode = allocateUniqueCodeFromList(
        store.snapshot?.aisles || [],
        'aisle_code',
        item.aisle_code || 'A-01'
      );
      const res = store.addAisle({
        aisle_code: aisleCode,
        name: item.name || aisleCode,
        x_mm: targetX,
        y_mm: targetY,
        width_mm: item.width_mm,
        length_mm: item.length_mm,
        direction: item.direction || 'two_way',
        type: item.type,
        is_both: item.is_both,
        skipAutoMerge: true,
      });
      if (res && !res.error) {
        const addedAisle = res.aisle || res;
        created.push({ type: 'aisle', item: addedAisle });
      }
    } else if (type === 'layout_object') {
      const newObj = store.addLayoutObject({
        object_type: item.object_type,
        name: item.name,
        x_mm: targetX,
        y_mm: targetY,
        width_mm: item.width_mm,
        length_mm: item.length_mm,
        height_mm: item.height_mm,
        rotation: item.rotation || 0,
        clearance_mm: item.clearance_mm || 500,
      });
      created.push({ type: 'layout_object', item: newObj });
    } else if (type === 'zone') {
      const zoneCode = allocateUniqueCodeFromList(
        store.snapshot?.zones || [],
        'zone_code',
        item.zone_code || 'Z-01'
      );
      const newZone = store.addZone({
        zone_code: zoneCode,
        name: item.name,
        color_hex: item.color_hex,
        x_mm: targetX,
        y_mm: targetY,
        width_mm: item.width_mm,
        length_mm: item.length_mm,
      });
      created.push({ type: 'zone', item: newZone });
    }
  }

  // Pilih semua item hasil tempel agar bisa langsung digeser bersama
  if (created.length > 0) {
    store.clearSelection();
    for (const { type, item } of created) {
      if (item?.id != null) {
        store.select(type, item.id, true);
      }
    }
  }

  return { ok: created.length > 0, created };
}

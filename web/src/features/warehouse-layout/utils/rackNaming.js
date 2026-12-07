/**
 * Utilitas Format Penomoran Kode Rak Gudang
 * Mendukung mode angka (01, 02, ...) dan huruf (A, B, ...) dengan prefix, pemisah, dan jumlah digit.
 */

export const DEFAULT_RACK_NAMING_FORMAT = {
  enabled: false,
  mode: 'number', // 'number' | 'letter'
  prefix: 'R',
  separator: '-',
  digits: 2,
  startNumber: 1,
  startLetter: 'A',
};

const ALLOWED_SEPARATORS = new Set(['-', '_', '/', '.', '']);

export function indexToLetters(index) {
  let n = Math.max(0, Math.floor(Number(index) || 0));
  let result = '';
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

export function lettersToIndex(letters) {
  const clean = String(letters || 'A').trim().toUpperCase().replace(/[^A-Z]/g, '') || 'A';
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return Math.max(0, result - 1);
}

export function normalizeRackNamingFormat(raw = {}) {
  const mode = raw.mode === 'letter' ? 'letter' : 'number';
  const prefix = String(raw.prefix ?? 'R').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const separator = ALLOWED_SEPARATORS.has(raw.separator) ? raw.separator : '-';
  const digits = Math.max(1, Math.min(4, Number(raw.digits) || 2));
  const startNumber = Math.max(0, Math.min(9999, Number.isFinite(Number(raw.startNumber)) ? Number(raw.startNumber) : 1));
  const startLetter = String(raw.startLetter || 'A').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'A';

  return {
    enabled: Boolean(raw.enabled),
    mode,
    prefix,
    separator,
    digits,
    startNumber,
    startLetter,
  };
}

export function formatRackCodeByIndex(format, index = 0) {
  const norm = normalizeRackNamingFormat(format);
  const offset = Math.max(0, Math.floor(Number(index) || 0));

  let seq = '';
  if (norm.mode === 'letter') {
    const startIdx = lettersToIndex(norm.startLetter);
    seq = indexToLetters(startIdx + offset);
  } else {
    const num = norm.startNumber + offset;
    seq = String(num).padStart(norm.digits, '0');
  }

  return norm.prefix ? `${norm.prefix}${norm.separator}${seq}` : seq;
}

export function generateRackRenamePlan(racks = [], format = DEFAULT_RACK_NAMING_FORMAT) {
  const sorted = [...racks].sort((a, b) => {
    const dy = (Number(a.y_mm) || 0) - (Number(b.y_mm) || 0);
    if (Math.abs(dy) > 50) return dy;
    return (Number(a.x_mm) || 0) - (Number(b.x_mm) || 0);
  });

  return sorted.map((rack, idx) => ({
    id: rack.id,
    oldCode: rack.rack_code || rack.code || String(rack.id),
    newCode: formatRackCodeByIndex(format, idx),
  }));
}

export function getNextRackCode(format, existingRacks = []) {
  const used = new Set(
    existingRacks.map((r) => String(r.rack_code || r.code || '').trim().toUpperCase()).filter(Boolean)
  );
  for (let i = 0; i < existingRacks.length + 100; i++) {
    const candidate = formatRackCodeByIndex(format, i);
    if (!used.has(candidate.toUpperCase())) {
      return candidate;
    }
  }
  return formatRackCodeByIndex(format, existingRacks.length);
}

/**
 * Menghitung struktur kolom (Bay), tingkat (Level), dan seluruh daftar slot fisik + DB untuk sebuah rak.
 * Konsisten dengan geometri 3D pada Warehouse3DCanvas.jsx.
 */
export function getRackColumnsAndSlots(rack = {}, slotConfig = {}, dbLocations = []) {
  const rot = Number(rack.rotation) || 0;
  const isRot = rot === 90 || rot === 270;
  const rawLen = Number(rack.length_mm) || (rack.width_mm && !rack.depth_mm ? Number(rack.width_mm) : 2400);
  const rawDep = Number(rack.depth_mm) || (rack.width_mm && rack.depth_mm ? Number(rack.width_mm) : 1000);
  const rw = isRot ? rawDep : rawLen;
  const rl = isRot ? rawLen : rawDep;
  const isVertical = Boolean(rack.slot_rotated || isRot || rl > rw);

  const cfgLen = Number(slotConfig?.lengthMm) || 1000;
  const cfgDep = Number(slotConfig?.depthMm) || 500;
  const slotBaySpan = Number(rack.slot_width_mm) || cfgLen;
  const slotDepthSpan = Number(rack.slot_depth_mm) || cfgDep;
  const longDim = isVertical ? rl : rw;
  const shortDim = isVertical ? rw : rl;
  const isMerged = Boolean(rack.merge_slots);
  const explicitBays = Number(rack.bay_count);
  const baseBayCount = explicitBays > 0 ? Math.max(1, Math.floor(explicitBays)) : Math.max(1, Math.round(longDim / slotBaySpan));
  const baseLevelCount = Math.max(1, Math.floor(Number(rack.level_count) || 3));
  const hasExplicitDepthUnit = Number(rack.slot_depth_mm) > 0 || rack.merge_slots !== undefined;
  const rawDepthSlots = Math.max(1, Math.round(shortDim / Math.max(100, slotDepthSpan)));
  const depthSlotCount = isMerged ? 1 : (hasExplicitDepthUnit ? rawDepthSlots : 1);

  const safeDb = Array.isArray(dbLocations) ? dbLocations : [];
  let maxDbBay = 0;
  let maxDbLevel = 0;
  const dbByCoord = new Map();
  const maxDbPosByCell = new Map();

  for (const loc of safeDb) {
    const b = Number(loc.bay_number) || 0;
    const l = Number(loc.level_number) || 0;
    const p = Number(loc.position_number) || 1;
    if (b > maxDbBay) maxDbBay = b;
    if (l > maxDbLevel) maxDbLevel = l;
    if (b > 0 && l > 0) {
      dbByCoord.set(`${b}:${l}:${p}`, loc);
      const cellKey = `${b}:${l}`;
      maxDbPosByCell.set(cellKey, Math.max(maxDbPosByCell.get(cellKey) || 0, p));
    }
  }

  const bayCount = Math.max(baseBayCount, maxDbBay);
  const levelCount = Math.max(baseLevelCount, maxDbLevel);
  const stepSpan = longDim / Math.max(baseBayCount, 1);
  const lengthPositions = isMerged ? 1 : (stepSpan >= 1800 ? 2 : 1);
  const defaultPositionsPerCell = isMerged ? 1 : lengthPositions * depthSlotCount;

  const rackCode = String(rack?.rack_code || rack?.code || 'R-01').trim().toUpperCase();
  const aisleList = Array.isArray(rack?.aisle_access) ? rack.aisle_access : [];
  const primaryAisle = aisleList.find((a) => a.is_primary) || aisleList[0];
  const aisleCode = String(primaryAisle?.aisle_code || rack?.aisle_code || '').trim().toUpperCase();
  const pad2 = (n) => String(n).padStart(2, '0');

  const columns = [];
  const allSlots = [];
  let registeredCount = 0;

  for (let b = 1; b <= bayCount; b++) {
    const colSlots = [];
    for (let l = 1; l <= levelCount; l++) {
      const posCount = Math.max(defaultPositionsPerCell, maxDbPosByCell.get(`${b}:${l}`) || 0);
      for (let p = 1; p <= posCount; p++) {
        const dbLoc = dbByCoord.get(`${b}:${l}:${p}`) || null;
        if (dbLoc) registeredCount += 1;

        const computedCode = aisleCode
          ? `${aisleCode}-${rackCode}-B${pad2(b)}-L${pad2(l)}-P${pad2(p)}`
          : `${rackCode}-B${pad2(b)}-L${pad2(l)}-P${pad2(p)}`;

        const slotObj = {
          key: `${rackCode}-B${b}-L${l}-P${p}`,
          code: dbLoc?.location_code || computedCode,
          bayNumber: b,
          levelNumber: l,
          positionNumber: p,
          isRegistered: Boolean(dbLoc),
          status: dbLoc?.manual_status || null,
          dbLocation: dbLoc,
        };
        colSlots.push(slotObj);
        allSlots.push(slotObj);
      }
    }

    columns.push({
      bayNumber: b,
      label: `Kolom ${b}`,
      slotCount: colSlots.length,
      slots: colSlots,
    });
  }

  return {
    rackCode,
    bayCount,
    levelCount,
    depthSlotCount,
    rawDepthSlots,
    isMerged,
    positionsPerCell: defaultPositionsPerCell,
    totalSlots: allSlots.length,
    registeredCount,
    columns,
    slots: allSlots,
  };
}

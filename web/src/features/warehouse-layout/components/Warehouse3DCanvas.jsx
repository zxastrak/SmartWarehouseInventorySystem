/**
 * Warehouse 3D Canvas Viewport Component
 * Focused strictly on RACKS and CARDBOARD BOXES (Kardus & Palet).
 * Zero vehicles (no excavator/forklift), no mezzanine/clutter.
 *
 * Guaranteed 100% Solid Cardboard Boxes:
 * - Uses 2D screen cross-product back-face culling on all 6 cuboid faces.
 * - Always renders the facing front, side, and top faces so boxes are NEVER hollow or see-through.
 *
 * Clean Rack Proportions:
 * - Shelf levels start directly near the floor (80mm base, no hovering bottom stilts or empty legs).
 * - Exact level count matching user settings (default 3 levels).
 * - Camera Orbit: 360° horizontal rotation (kanan-kiri), vertical pitch clamped 15° to 88° (strictly above floor).
 */

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  LAYOUT_API_BASE_URL as API_BASE_URL,
  getLayoutAuthToken as getAuthToken,
} from '../utils/layoutApi.js';
import LayoutQrCode from './LayoutQrCode.jsx';
import { downloadQrLabelPng } from '../utils/qrLabel.js';

const matchesRackCodeFilter = (value, rackCode) => {
  const normalizedValue = String(value || '').trim().toUpperCase();
  const normalizedCode = String(rackCode || '').trim().toUpperCase();
  if (!normalizedValue || !normalizedCode) return false;
  return (
    normalizedValue === normalizedCode ||
    normalizedValue.startsWith(`${normalizedCode}-`) ||
    normalizedValue.includes(`-${normalizedCode}-`)
  );
};

// Design Palette matching reference photos
const PALETTE_3D = {
  sky: '#f6f8f3',
  floor: '#e5e9df',
  floorGrid: '#cbd5be',
  floorBorder: '#64748b',
  slotGridPurple: '#7c3aed', // Garis slot horizontal & vertikal ungu (violet)

  // Racking System
  rackUprightBlue: '#1d4ed8',     // Deep industrial blue
  rackUprightDark: '#1e3a8a',     // Shaded side of upright
  rackUprightLight: '#3b82f6',    // Top/highlight of upright
  rackBeamOrange: '#ea580c',      // Vibrant safety orange beam
  rackBeamDark: '#c2410c',        // Shaded beam face
  rackBeamTop: '#f97316',         // Top beam face
  rackBrace: '#60a5fa',           // Diagonal cross bracing

  // Pallet & Cardboard Boxes (Kardus)
  palletBlue: '#0284c7',          // Pallet blue base
  palletWood: '#92400e',          // Pallet wood runner
  boxTop: '#f4dec3',              // Light warm kraft top face
  boxFront: '#e5c497',            // Medium warm kraft front face
  boxSide: '#cca16d',             // Shaded kraft side face
  boxOutline: '#7c4f1d',          // Cardboard border outline
  boxTape: '#fde68a',             // Center sealing tape line

  // Warehouse Doors (Pintu Masuk, Keluar, Akses & Kusen Baja)
  doorFrameTop: '#475569',
  doorFrameFront: '#334155',
  doorFrameSide: '#1e293b',
  doorFrameStroke: '#0f172a',

  doorEntryTop: '#bcf0ba',
  doorEntryFront: '#449e8a',
  doorEntrySide: '#449e8a',
  doorEntryStroke: '#047857',

  doorExitTop: '#dc2626',
  doorExitFront: '#dc2626',
  doorExitSide: '#dc2626',
  doorExitStroke: '#dc2626',

  doorBothTop: '#93c5fd',
  doorBothFront: '#3b82f6',
  doorBothSide: '#1d4ed8',
  doorBothStroke: '#1e3a8a',

  doorGlassTop: '#e0f2fe',
  doorGlassFront: '#7dd3fc',
  doorGlassSide: '#38bdf8',
  doorGlassStroke: '#0284c7',

  selectedGlow: '#0284c7',
};

// 3D Perspective Projection (aligned 1:1 with 2D top-down map: X right, Y=0 North/Top -> Y=max South/Bottom)
function ensureCameraTrig(camera) {
  if (camera._trigYaw !== camera.yaw) {
    const radYaw = (-camera.yaw * Math.PI) / 180;
    camera._cosY = Math.cos(radYaw);
    camera._sinY = Math.sin(radYaw);
    camera._trigYaw = camera.yaw;
  }
  if (camera._trigPitch !== camera.pitch) {
    const radPitch = (camera.pitch * Math.PI) / 180;
    camera._cosP = Math.cos(radPitch);
    camera._sinP = Math.sin(radPitch);
    camera._trigPitch = camera.pitch;
  }
}

function projectPoint(x, y, z, camera, width, height) {
  ensureCameraTrig(camera);
  const dx = x - camera.targetX;
  const dy = camera.targetY - y;
  const dz = z - camera.targetZ;

  // Yaw rotation around vertical Z axis: 0=Depan(South), 90=Kanan(East), 180=Belakang(North), 270=Kiri(West)
  const cosY = camera._cosY;
  const sinY = camera._sinY;
  const x1 = dx * cosY - dy * sinY;
  const y1 = dx * sinY + dy * cosY;
  const z1 = dz;

  // Pitch rotation around horizontal axis (strictly clamped 15° to 88°)
  const cosP = camera._cosP;
  const sinP = camera._sinP;
  const x2 = x1;
  const y2 = y1 * cosP - z1 * sinP;
  const z2 = y1 * sinP + z1 * cosP;

  const fov = 1300;
  const depth = camera.distance + y2;
  if (depth <= 40) return null; // Clipped behind camera

  const scale = fov / depth;
  const screenX = width / 2 + x2 * scale + camera.panX;
  const screenY = height / 2 - z2 * scale + camera.panY;

  return { x: screenX, y: screenY, depth, scale };
}

function toCameraSpace(x, y, z, camera) {
  ensureCameraTrig(camera);
  const dx = x - camera.targetX;
  const dy = camera.targetY - y;
  const dz = z - camera.targetZ;

  const cosY = camera._cosY;
  const sinY = camera._sinY;
  const x1 = dx * cosY - dy * sinY;
  const y1 = dx * sinY + dy * cosY;
  const z1 = dz;

  const cosP = camera._cosP;
  const sinP = camera._sinP;
  const x2 = x1;
  const y2 = y1 * cosP - z1 * sinP;
  const z2 = y1 * sinP + z1 * cosP;

  return { x2, z2, depth: camera.distance + y2 };
}

function projectCameraSpace(pt, camera, width, height) {
  const fov = 1300;
  const scale = fov / pt.depth;
  return {
    x: width / 2 + pt.x2 * scale + camera.panX,
    y: height / 2 - pt.z2 * scale + camera.panY,
  };
}

function projectPolygonClipped(pts3D, camera, width, height) {
  const near = 40;
  let poly = pts3D.map((p) => toCameraSpace(p[0], p[1], p[2], camera));
  const clipped = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currIn = curr.depth >= near;
    const prevIn = prev.depth >= near;
    if (currIn !== prevIn) {
      const t = (near - prev.depth) / (curr.depth - prev.depth);
      clipped.push({
        x2: prev.x2 + t * (curr.x2 - prev.x2),
        z2: prev.z2 + t * (curr.z2 - prev.z2),
        depth: near,
      });
    }
    if (currIn) {
      clipped.push(curr);
    }
  }
  if (clipped.length < 3) return null;
  return clipped.map((pt) => projectCameraSpace(pt, camera, width, height));
}

function projectSegmentClipped(x1, y1, z1, x2, y2, z2, camera, width, height) {
  const near = 40;
  let a = toCameraSpace(x1, y1, z1, camera);
  let b = toCameraSpace(x2, y2, z2, camera);
  if (a.depth < near && b.depth < near) return null;
  if (a.depth < near) {
    const t = (near - a.depth) / (b.depth - a.depth);
    a = { x2: a.x2 + t * (b.x2 - a.x2), z2: a.z2 + t * (b.z2 - a.z2), depth: near };
  } else if (b.depth < near) {
    const t = (near - b.depth) / (a.depth - b.depth);
    b = { x2: b.x2 + t * (a.x2 - b.x2), z2: b.z2 + t * (a.z2 - b.z2), depth: near };
  }
  return [
    projectCameraSpace(a, camera, width, height),
    projectCameraSpace(b, camera, width, height),
  ];
}

// 2D Screen Cross Product for Back-Face Culling
function cross2D(p0, p1, p2) {
  return (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
}

// Draw shaded polygon
function drawPoly(ctx, pts, fillColor, strokeColor = null, lineWidth = 1) {
  if (!pts || pts.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function getVisibleCuboidFaces(x, y, z, w, l, h, camera, width, height) {
  const c000 = projectPoint(x, y, z, camera, width, height);
  const c100 = projectPoint(x + w, y, z, camera, width, height);
  const c110 = projectPoint(x + w, y + l, z, camera, width, height);
  const c010 = projectPoint(x, y + l, z, camera, width, height);

  const c001 = projectPoint(x, y, z + h, camera, width, height);
  const c101 = projectPoint(x + w, y, z + h, camera, width, height);
  const c111 = projectPoint(x + w, y + l, z + h, camera, width, height);
  const c011 = projectPoint(x, y + l, z + h, camera, width, height);

  if (!c000 || !c100 || !c110 || !c010 || !c001 || !c101 || !c111 || !c011) return null;

  const faces = [
    { type: 'top', pts: [c001, c011, c111, c101] },
    { type: 'bottom', pts: [c000, c100, c110, c010] },
    { type: 'front', pts: [c100, c000, c001, c101] },
    { type: 'back', pts: [c010, c110, c111, c011] },
    { type: 'right', pts: [c110, c100, c101, c111] },
    { type: 'left', pts: [c000, c010, c011, c001] },
  ];

  return {
    corners: { c000, c100, c110, c010, c001, c101, c111, c011 },
    visibleFaces: faces.filter((face) => cross2D(face.pts[0], face.pts[1], face.pts[2]) < 0),
  };
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function formatSlotAddress(rack, bayNumber, levelNumber, positionNumber) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const rackCode = String(rack?.rack_code || 'R-01').trim().toUpperCase();
  const aisleList = Array.isArray(rack?.aisle_access) ? rack.aisle_access : [];
  const primaryAisle = aisleList.find((a) => a.is_primary) || aisleList[0];
  const aisleCode = String(primaryAisle?.aisle_code || rack?.aisle_code || '').trim().toUpperCase();
  const slotSegment = `B${pad2(bayNumber)}-L${pad2(levelNumber)}-P${pad2(positionNumber)}`;
  return {
    addressCode: aisleCode ? `${aisleCode}-${rackCode}-${slotSegment}` : `${rackCode}-${slotSegment}`,
    rackCode,
    aisleCode,
  };
}

/**
 * Draws a 100% Solid 3D Cuboid with Dynamic Back-Face Culling.
 * Evaluates all 6 faces in screen coordinates so that whichever faces are pointing
 * towards the viewer are ALWAYS rendered, guaranteeing the box is NEVER hollow or see-through!
 */
function draw3DSolidCuboid(ctx, x, y, z, w, l, h, camera, width, height, colors) {
  const projected = getVisibleCuboidFaces(x, y, z, w, l, h, camera, width, height);
  if (!projected) return;

  const { corners, visibleFaces } = projected;
  const faceColorMap = {
    top: colors.top,
    bottom: colors.side || colors.front,
    front: colors.front,
    back: colors.front,
    right: colors.side,
    left: colors.side,
  };

  // Draw every face that is oriented towards the viewer (cross2D < 0 in canvas screen coords)
  for (const face of visibleFaces) {
    drawPoly(ctx, face.pts, faceColorMap[face.type], colors.stroke || '#7c4f1d', colors.lineWidth || 1);
  }

  // Draw top sealing tape line if requested and top face is visible
  if (colors.drawTape && cross2D(corners.c001, corners.c011, corners.c111) < 0) {
    const tapeP1 = projectPoint(x + w / 2, y, z + h, camera, width, height);
    const tapeP2 = projectPoint(x + w / 2, y + l, z + h, camera, width, height);
    if (tapeP1 && tapeP2) {
      ctx.strokeStyle = colors.tape || PALETTE_3D.boxTape;
      ctx.lineWidth = Math.max(2 * (corners.c001.scale * 90), 1.5);
      ctx.beginPath();
      ctx.moveTo(tapeP1.x, tapeP1.y);
      ctx.lineTo(tapeP2.x, tapeP2.y);
      ctx.stroke();
    }
  }
}

/**
 * Draws 3D Floor Markings for Aisles and Docks (Z=0 on floor plane).
 * Supports base fills, true 3D perspective hazard diagonal stripes, borders, and labels.
 */
function draw3DFloorZone(ctx, x, y, w, l, camera, width, height, style) {
  const p1 = projectPoint(x, y, 0, camera, width, height);
  const p2 = projectPoint(x + w, y, 0, camera, width, height);
  const p3 = projectPoint(x + w, y + l, 0, camera, width, height);
  const p4 = projectPoint(x, y + l, 0, camera, width, height);

  if (!p1 || !p2 || !p3 || !p4) return;

  ctx.save();

  // 1. Base Footprint Polygon
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.closePath();

  if (style.baseColor) {
    ctx.fillStyle = style.baseColor;
    ctx.fill();
  }

  // 2. 3D Perspective Diagonal Hazard Stripes
  if (style.hasStripes && style.stripeColor) {
    ctx.clip(); // Keep stripes strictly within zone bounds

    ctx.strokeStyle = style.stripeColor;
    ctx.lineWidth = style.stripeWidth || 3;

    const spacing = style.stripeSpacing || 800; // mm
    const totalSpan = w + l;
    for (let s = -totalSpan; s <= totalSpan * 2; s += spacing) {
      const pA = projectPoint(x + s, y - 200, 0, camera, width, height);
      const pB = projectPoint(x + s + l, y + l + 200, 0, camera, width, height);
      if (pA && pB) {
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
      }
    }
  }

  ctx.restore();

  // 3. Perimeter Border
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.closePath();
  ctx.strokeStyle = style.borderColor || '#334155';
  ctx.lineWidth = style.borderWidth || 2;
  ctx.stroke();

  // 4. Readable Zone Label
  if (style.label) {
    const centerProj = projectPoint(x + w / 2, y + l / 2, 0, camera, width, height);
    if (centerProj) {
      ctx.font = 'bold 10px sans-serif';
      const textW = ctx.measureText(style.label).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.beginPath();
      ctx.roundRect(centerProj.x - textW / 2 - 5, centerProj.y - 7, textW + 10, 14, 3);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(style.label, centerProj.x, centerProj.y);
    }
  }
  ctx.restore();
}

export default function Warehouse3DCanvas({
  apiRef = null,
  snapshot,
  onSwitchTo2D,
  activeRoute = null,
  selectedKeys = new Set(),
  sorotHighlight = null,
  inspectedLocationCode = null,
  highlightedSlotCodes = null,
  hiddenLayers = new Set(),
  showGrid = true,
  showMeterGrid = true,
  showGridHorizontal = true,
  showGridVertical = true,
  showSlotGrid = true,
  showSlotHorizontal = true,
  showSlotVertical = false,
  slotConfig = null,
  slotRotated = false,
  onToggleGridMatrix = null,
  onToggleMeterGrid = null,
  onToggleSlotGrid = null,
  onInspectLocation = null,
  onInspectRack = null,
  onZoomChange = null,
}) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const renderRafRef = useRef(null);
  const renderSceneRef = useRef(null);
  const dprRef = useRef(1);
  const yawTextRef = useRef(null);
  const pitchTextRef = useRef(null);
  const hoverTooltipRef = useRef(null);
  const hoveredSlotKeyRef = useRef(null);

  const [isGridActive, setIsGridActive] = useState(Boolean(showGrid));
  const [isMeterActive, setIsMeterActive] = useState(showMeterGrid !== false);
  const [isSlotGridActive, setIsSlotGridActive] = useState(Boolean(showSlotGrid));

  // Sync internal state: independen untuk Matriks (50cm), Grid Meter (1m), dan Garis Slot
  useEffect(() => {
    if (showGrid !== undefined) {
      setIsGridActive(Boolean(showGrid));
    }
  }, [showGrid]);

  useEffect(() => {
    if (showMeterGrid !== undefined) {
      setIsMeterActive(showMeterGrid !== false);
    }
  }, [showMeterGrid]);

  useEffect(() => {
    if (showSlotGrid !== undefined) setIsSlotGridActive(Boolean(showSlotGrid));
  }, [showSlotGrid]);

  const warehouse = snapshot?.warehouse || {
    name: 'Main Warehouse',
    width_mm: 50000,
    length_mm: 80000,
    height_mm: 8000,
  };

  const whW = warehouse.width_mm || 50000;
  const whL = warehouse.length_mm || 80000;
  const whH = warehouse.height_mm || 8000;

  // Initial camera setup angled cleanly on the racks
  const initialDist = Math.max(whW, whL) * 1.35;
  const cameraRef = useRef({
    yaw: 42, // 42° perspective angle
    pitch: 36, // 36° elevation looking down from above (clamped 15° to 88°)
    distance: initialDist,
    panX: 0,
    panY: 30,
    targetX: whW / 2,
    targetY: whL / 2,
    targetZ: whH * 0.25,
  });

  const [cameraState, setCameraState] = useState({
    yaw: 42,
    pitch: 36,
  });

  // Pointer dragging & slot click inspection tracking
  const isDraggingRef = useRef(false);
  const dragModeRef = useRef('orbit'); // 'orbit' | 'pan'
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const pointerDownStartRef = useRef({ x: 0, y: 0, onCanvas: false });
  const slotHitboxesRef = useRef([]);
  const rackBadgeHitboxesRef = useRef([]);
  const rackHitboxesRef = useRef([]);
  const rackMetaMapRef = useRef(new Map());
  const rackFetchAbortRef = useRef(null);

  const [selectedSlot, setSelectedSlot] = useState(null);
  const [copiedSlotCode, setCopiedSlotCode] = useState(false);
  const [selectedRack, setSelectedRack] = useState(null);
  const [rackInventory, setRackInventory] = useState(null);
  const [loadingRackInventory, setLoadingRackInventory] = useState(false);
  const [rackInventoryError, setRackInventoryError] = useState('');

  const selectedSlotKey = selectedSlot?.key || null;
  const selectedRackKey = selectedRack?.key || null;

  const highlightedSlotMatchers = useMemo(() => {
    if (!highlightedSlotCodes) return null;
    const arr = (Array.isArray(highlightedSlotCodes) ? highlightedSlotCodes : Array.from(highlightedSlotCodes))
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean);
    if (arr.length === 0) return null;
    return { exact: new Set(arr), list: arr };
  }, [highlightedSlotCodes]);

  useEffect(() => {
    return () => {
      if (rackFetchAbortRef.current) {
        rackFetchAbortRef.current.abort();
      }
      if (renderRafRef.current) {
        cancelAnimationFrame(renderRafRef.current);
      }
    };
  }, []);

  const loadRackInventory = useCallback(async (rackMeta) => {
    if (!rackMeta) return;
    if (rackFetchAbortRef.current) {
      rackFetchAbortRef.current.abort();
    }
    const controller = new AbortController();
    rackFetchAbortRef.current = controller;

    setLoadingRackInventory(true);
    setRackInventoryError('');

    const token = getAuthToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const rackCode = String(rackMeta.rackCode || '').trim();
    const rawId = rackMeta.id;
    const numericId =
      rawId !== null && rawId !== undefined && Number.isFinite(Number(rawId)) && Number(rawId) > 0
        ? Number(rawId)
        : 0;
    const querySuffix = rackCode ? `?rack_code=${encodeURIComponent(rackCode)}` : '';

    try {
      const response = await fetch(
        `${API_BASE_URL}/warehouse-layout/racks/${numericId}/inventory${querySuffix}`,
        { headers, signal: controller.signal }
      );
      if (response.ok) {
        const json = await response.json();
        if (json?.success && json.data) {
          setRackInventory(json.data);
          setLoadingRackInventory(false);
          return;
        }
      }

      // Fallback ke endpoint produk inventori bila rack belum tersimpan / endpoint khusus gagal
      const fallbackRes = await fetch(`${API_BASE_URL}/products?inventory_only=1`, {
        headers,
        signal: controller.signal,
      });
      if (!fallbackRes.ok) {
        throw new Error(`Gagal memuat data barang rak (${response.status})`);
      }
      const fallbackJson = await fallbackRes.json();
      const rawProducts = Array.isArray(fallbackJson?.data)
        ? fallbackJson.data
        : Array.isArray(fallbackJson)
        ? fallbackJson
        : [];
      const matched = rawProducts
        .filter((p) => {
          const zoneLoc = p.zone_location || '';
          const locCode = p.location_code || '';
          return matchesRackCodeFilter(zoneLoc, rackCode) || matchesRackCodeFilter(locCode, rackCode);
        })
        .map((p) => ({
          product_id: p.id,
          name: p.name,
          sku: p.sku || '',
          stock_quantity: Number(p.stock_quantity) || 0,
          unit: p.unit || 'pcs',
          price: Number(p.price) || 0,
          category_name: p.category_name || '',
          supplier_name: p.supplier_name || '',
          slot_code: p.location_code || p.zone_location || rackCode,
          bay_number: null,
          level_number: null,
          position_number: null,
          image_url: p.image_url || null,
        }));

      setRackInventory({
        rack: {
          id: numericId || null,
          warehouse_id: snapshot?.warehouse?.id || null,
          rack_code: rackCode,
        },
        total_items: matched.length,
        total_units: matched.reduce((sum, item) => sum + (Number(item.stock_quantity) || 0), 0),
        items: matched,
      });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setRackInventoryError(err?.message || 'Gagal memuat data barang pada rak ini.');
      setRackInventory(null);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingRackInventory(false);
      }
    }
  }, [snapshot?.warehouse?.id]);

  const selectWholeRack = useCallback(
    (rackMeta) => {
      if (!rackMeta) return;
      setSelectedSlot(null);
      setCopiedSlotCode(false);
      if (onInspectRack) {
        setSelectedRack(null);
        onInspectRack(rackMeta);
        return;
      }
      setSelectedRack(rackMeta);
      setRackInventory(null);
      loadRackInventory(rackMeta);
    },
    [loadRackInventory, onInspectRack]
  );

  const findInteractiveTargetAtPoint = useCallback((clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // 1. Prioritas tertinggi: Badge identifikasi rak di atas rak (mis. "A [V]") -> pilih keseluruhan rak
    for (const badge of rackBadgeHitboxesRef.current) {
      if (
        px >= badge.x &&
        px <= badge.x + badge.width &&
        py >= badge.y &&
        py <= badge.y + badge.height
      ) {
        return { kind: 'rack', rack: badge.rack };
      }
    }

    // 2. Prioritas kedua: Kardus slot individu -> tampilkan alamat slot
    for (const hb of slotHitboxesRef.current) {
      for (const face of hb.faces) {
        if (pointInPolygon(px, py, face.pts)) {
          return { kind: 'slot', slot: hb.slot };
        }
      }
    }

    // 3. Prioritas ketiga: Struktur/rangka keseluruhan rak (tiang, balok, celah antar kardus) -> pilih keseluruhan rak
    for (const hb of rackHitboxesRef.current) {
      for (const face of hb.faces) {
        if (pointInPolygon(px, py, face.pts)) {
          return { kind: 'rack', rack: hb.rack };
        }
      }
    }

    return null;
  }, []);

  // Pre-index occupied_slots into O(1) Sets instead of O(TotalSlots * OccupiedSlots) + regex per frame
  const occupiedSlotIndex = useMemo(() => {
    const exactCodes = new Set();
    const suffixCodes = new Set();
    const rackOnlyCodes = new Set();
    const coordKeys = new Set();
    const list = Array.isArray(snapshot?.occupied_slots) ? snapshot.occupied_slots : [];
    const slotSegmentRe = /-(?:B\d+-L\d+-P\d+|\d{2}-\d{2}-\d{2})$/i;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const sCode = String(s.location_code || s.address_code || s.code || s.slot_code || '').trim().toUpperCase();
      if (sCode) {
        exactCodes.add(sCode);
        const match = sCode.match(slotSegmentRe);
        if (match) {
          suffixCodes.add(match[0].slice(1));
        } else if (!s.bay_number && !s.level_number && !s.position_number) {
          rackOnlyCodes.add(sCode);
        }
      }
      if (s.rack_id !== undefined && s.rack_id !== null) {
        coordKeys.add(`${s.rack_id}:${Number(s.bay_number)}:${Number(s.level_number)}:${Number(s.position_number)}`);
      }
    }
    return { exactCodes, suffixCodes, rackOnlyCodes, coordKeys, hasAny: list.length > 0 };
  }, [snapshot?.occupied_slots]);

  // Render 3D Scene
  const renderScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = dprRef.current || Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    if (width <= 0 || height <= 0) return;
    const camera = cameraRef.current;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 1. Subtle, Clean Radial Gradient Background
    const bgGrad = ctx.createRadialGradient(
      width / 2,
      height / 2 - 40,
      120,
      width / 2,
      height / 2,
      Math.max(width, height)
    );
    bgGrad.addColorStop(0, '#fafbf8');
    bgGrad.addColorStop(1, '#e3e7dc');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // List of 3D draw items for depth sorting & interactive rack/slot hitboxes
    const drawItems = [];
    const overlayCallouts = [];
    const nextHitboxes = [];
    const nextRackBadgeHitboxes = [];
    const nextRackHitboxes = [];
    const nextRackMetaMap = new Map();

    // Helper to push individual cuboids with deterministic order tie-breaker
    const pushCuboid = (cx, cy, cz, cw, cl, ch, colors) => {
      const cProj = projectPoint(cx + cw / 2, cy + cl / 2, cz + ch / 2, camera, width, height);
      if (!cProj) return;
      drawItems.push({
        depth: cProj.depth,
        order: drawItems.length,
        render: () => draw3DSolidCuboid(ctx, cx, cy, cz, cw, cl, ch, camera, width, height, colors),
      });
    };

    // Split tall uprights per level so Z-order matches each bay's beams & boxes without popping
    const pushSegmentedUpright = (ux, uy, uw, ul, totalHeight, levelCount, bottomOffset, lvlStep, colors) => {
      const bounds = [0];
      for (let lvl = 1; lvl < levelCount; lvl++) {
        bounds.push(bottomOffset + lvl * lvlStep);
      }
      bounds.push(totalHeight);
      for (let i = 0; i < bounds.length - 1; i++) {
        const z0 = bounds[i];
        const segH = bounds[i + 1] - z0;
        if (segH > 1) {
          pushCuboid(ux, uy, z0, uw, ul, segH, colors);
        }
      }
    };

    // Shared helper to draw a rack slot (full bottom pallet + cardboard box when occupied),
    // register its 3D hitbox, and highlight + label it when selected by the user.
    const pushSlotBox = ({
      rack,
      b,
      lvl,
      k,
      boxesPerBay,
      palletX,
      palletY,
      palletW,
      palletL,
      boxX,
      boxY,
      boxZ,
      boxW,
      boxL,
      boxH,
      slotLengthMm,
      slotDepthMm,
      slotHeightMm,
    }) => {
      const bayNumber = b + 1;
      const levelNumber = lvl + 1;
      const positionNumber = k + 1;
      const slotIndexInLevel = b * boxesPerBay + k + 1;
      const { addressCode, rackCode, aisleCode } = formatSlotAddress(rack, bayNumber, levelNumber, positionNumber);
      const slotKey = `${rack.id ?? rackCode}:${bayNumber}:${levelNumber}:${positionNumber}`;
      const isSlotSorot =
        Boolean(sorotHighlight?.slotCode) &&
        String(sorotHighlight.slotCode).toUpperCase() === String(addressCode).toUpperCase() &&
        performance.now() - sorotHighlight.startedAt < sorotHighlight.durationMs;
      const slotSegment = `B${String(bayNumber).padStart(2, '0')}-L${String(levelNumber).padStart(2, '0')}-P${String(positionNumber).padStart(2, '0')}`;
      const numericSlotSegment = `${String(bayNumber).padStart(2, '0')}-${String(levelNumber).padStart(2, '0')}-${String(positionNumber).padStart(2, '0')}`;
      const baseSlotCode = `${rackCode}-${slotSegment}`;
      const numericSlotSuffix = `${rackCode}-${numericSlotSegment}`;
      const normalizedInspected = inspectedLocationCode
        ? String(inspectedLocationCode).trim().toUpperCase()
        : '';
      const isSlotInspected =
        Boolean(normalizedInspected) &&
        (normalizedInspected === String(addressCode).toUpperCase() ||
          normalizedInspected === baseSlotCode ||
          normalizedInspected === numericSlotSuffix ||
          normalizedInspected.endsWith(`-${numericSlotSuffix}`));
      const upperAddress = String(addressCode).toUpperCase();
      const isSlotHighlighted = Boolean(
        highlightedSlotMatchers &&
          (highlightedSlotMatchers.exact.has(upperAddress) ||
            highlightedSlotMatchers.exact.has(baseSlotCode) ||
            highlightedSlotMatchers.exact.has(numericSlotSuffix) ||
            highlightedSlotMatchers.list.some((c) => c.endsWith(`-${numericSlotSuffix}`)))
      );
      const isSlotSelected = selectedSlotKey === slotKey || isSlotSorot || isSlotInspected || isSlotHighlighted;
      const isSlotHovered = hoveredSlotKeyRef.current === slotKey;
      const isSlotOccupied = occupiedSlotIndex.hasAny && (
        occupiedSlotIndex.exactCodes.has(String(addressCode).toUpperCase()) ||
        occupiedSlotIndex.exactCodes.has(baseSlotCode) ||
        occupiedSlotIndex.exactCodes.has(numericSlotSuffix) ||
        occupiedSlotIndex.suffixCodes.has(numericSlotSuffix) ||
        occupiedSlotIndex.rackOnlyCodes.has(rackCode) ||
        (aisleCode && occupiedSlotIndex.rackOnlyCodes.has(`${aisleCode}-${rackCode}`)) ||
        occupiedSlotIndex.coordKeys.has(`${rack.id}:${bayNumber}:${levelNumber}:${positionNumber}`)
      );

      const slotInfo = {
        key: slotKey,
        addressCode,
        rackId: rack.id ?? null,
        rackCode,
        aisleCode,
        zoneName: rack.zone_name || rack.zone_code || '',
        bayNumber,
        levelNumber,
        positionNumber,
        slotIndexInLevel,
        isOccupied: isSlotOccupied,
        widthCm: Math.round((slotLengthMm ?? boxW) / 10),
        depthCm: Math.round((slotDepthMm ?? boxL) / 10),
        heightCm: Math.round((slotHeightMm ?? boxH) / 10),
      };

      const pX = palletX ?? boxX;
      const pY = palletY ?? boxY;
      const pW = palletW ?? boxW;
      const pL = palletL ?? boxL;
      const palletHeight = 30;

      // Full Bottom Pallet Base (selalu penuh di setiap slot/level rak)
      pushCuboid(
        pX,
        pY,
        boxZ,
        pW,
        pL,
        palletHeight,
        {
          front: PALETTE_3D.palletBlue,
          side: '#0369a1',
          top: '#38bdf8',
          stroke: '#075985',
          lineWidth: 0.8,
        }
      );

      // Register visible faces of slot box volume for pixel-accurate 3D slot click hit-testing
      const cProj = projectPoint(boxX + boxW / 2, boxY + boxL / 2, boxZ + palletHeight + boxH / 2, camera, width, height);
      const projectedBox = getVisibleCuboidFaces(boxX, boxY, boxZ + palletHeight, boxW, boxL, boxH, camera, width, height);
      if (cProj && projectedBox && projectedBox.visibleFaces.length > 0) {
        nextHitboxes.push({
          depth: cProj.depth,
          faces: projectedBox.visibleFaces,
          slot: slotInfo,
        });
      }

      // 3D Slot Box:
      // - Terisi: kardus padat 100% warna standar
      // - Kosong: tint tipis cokelat transparan sebagai penanda ruang slot
      // - Terpilih: highlight hijau SUSUNO
      pushCuboid(
        boxX,
        boxY,
        boxZ + palletHeight,
        boxW,
        boxL,
        boxH,
        isSlotSelected
          ? {
              front: '#bcf0ba',
              side: '#86efac',
              top: '#dcfce7',
              stroke: '#2e5b32',
              lineWidth: 2.2,
              drawTape: false,
            }
          : isSlotHovered
            ? {
                front: 'rgba(56, 189, 248, 0.45)',
                side: 'rgba(14, 165, 233, 0.35)',
                top: 'rgba(186, 230, 253, 0.55)',
                stroke: '#0284c7',
                lineWidth: 1.8,
                drawTape: false,
              }
            : isSlotOccupied
            ? {
                front: '#d4a373',
                side: '#c89666',
                top: '#fde68a',
                stroke: '#8c5828',
                lineWidth: 1,
                drawTape: true,
              }
            : {
                front: 'rgba(212, 163, 115, 0.13)',
                side: 'rgba(200, 150, 102, 0.10)',
                top: 'rgba(244, 222, 195, 0.16)',
                stroke: 'rgba(140, 88, 40, 0.24)',
                lineWidth: 0.7,
                drawTape: false,
              }
      );

      if (isSlotSelected) {
        const boxCenterZ = boxZ + palletHeight + boxH / 2;
        const calloutTopZ = boxZ + palletHeight + boxH + 180;
        const boxCenterProj = projectPoint(boxX + boxW / 2, boxY + boxL / 2, boxCenterZ, camera, width, height);
        const calloutProj = projectPoint(boxX + boxW / 2, boxY + boxL / 2, calloutTopZ, camera, width, height);
        if (calloutProj) {
          overlayCallouts.push(() => {
            ctx.save();
            if (boxCenterProj) {
              ctx.strokeStyle = '#2e5b32';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(boxCenterProj.x, boxCenterProj.y);
              ctx.lineTo(calloutProj.x, calloutProj.y);
              ctx.stroke();

              ctx.fillStyle = '#bcf0ba';
              ctx.beginPath();
              ctx.arc(boxCenterProj.x, boxCenterProj.y, 3, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }

            ctx.font = 'bold 11px sans-serif';
            const textW = ctx.measureText(addressCode).width;
            const padX = 8;
            const boxWidth = textW + padX * 2;
            const boxHeight = 20;
            const bx = calloutProj.x - boxWidth / 2;
            const by = calloutProj.y - boxHeight / 2;

            ctx.fillStyle = '#2e5b32';
            ctx.beginPath();
            ctx.roundRect(bx, by, boxWidth, boxHeight, 6);
            ctx.fill();

            ctx.strokeStyle = '#bcf0ba';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(addressCode, calloutProj.x, calloutProj.y);
            ctx.restore();
          });
        }
      }
    };

    // --- A. Warehouse Floor Plane & Grid Lines ---
    const floorPts = projectPolygonClipped(
      [[0, 0, 0], [whW, 0, 0], [whW, whL, 0], [0, whL, 0]],
      camera,
      width,
      height
    );

    if (floorPts) {
      // 1. Base Floor Polygon Fill
      ctx.beginPath();
      ctx.moveTo(floorPts[0].x, floorPts[0].y);
      for (let i = 1; i < floorPts.length; i++) {
        ctx.lineTo(floorPts[i].x, floorPts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = PALETTE_3D.floor;
      ctx.fill();

      // 2. Visible Grid Lines & Floor Matrix (Terpisah: Matriks 50cm² vs Grid Meter 1m vs Garis Slot)
      // A0. Matriks 50cm² (500mm x 500mm Pathfinding Mesh - Distinct Slate Tint)
      if (isGridActive) {
        ctx.save();
        const step50cm = 500;
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.40)'; // Cool slate fine mesh
        ctx.lineWidth = 0.55;

        if (showGridVertical !== false) {
          for (let x = step50cm; x < whW; x += step50cm) {
            const p1 = projectPoint(x, 0, 0, camera, width, height);
            const p2 = projectPoint(x, whL, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }

        if (showGridHorizontal !== false) {
          for (let y = step50cm; y < whL; y += step50cm) {
            const p1 = projectPoint(0, y, 0, camera, width, height);
            const p2 = projectPoint(whW, y, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }

      // A1. Grid Meteran Lantai (1-Meter Minor & 5-Meter Major Lines - Architectural Warm Forest Palette)
      if (isMeterActive) {
        ctx.save();
        const step1m = 1000;
        ctx.strokeStyle = '#9ca894';
        ctx.lineWidth = 0.9;

        // Vertical meter grid lines (along X axis)
        if (showGridVertical !== false) {
          for (let x = step1m; x < whW; x += step1m) {
            if (x % 5000 === 0) continue; // Skip 5m multiples (drawn below)
            const p1 = projectPoint(x, 0, 0, camera, width, height);
            const p2 = projectPoint(x, whL, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }

        // Horizontal meter grid lines (along Y axis)
        if (showGridHorizontal !== false) {
          for (let y = step1m; y < whL; y += step1m) {
            if (y % 5000 === 0) continue;
            const p1 = projectPoint(0, y, 0, camera, width, height);
            const p2 = projectPoint(whW, y, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }

        // 5-Meter Major Grid Lines
        const step5m = 5000;
        ctx.strokeStyle = '#526049';
        ctx.lineWidth = 1.7;

        if (showGridVertical !== false) {
          for (let x = 0; x <= whW; x += step5m) {
            const p1 = projectPoint(x, 0, 0, camera, width, height);
            const p2 = projectPoint(x, whL, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }

        if (showGridHorizontal !== false) {
          for (let y = 0; y <= whL; y += step5m) {
            const p1 = projectPoint(0, y, 0, camera, width, height);
            const p2 = projectPoint(whW, y, 0, camera, width, height);
            if (p1 && p2) {
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
        }

        // Coordinate Labels (0m, 5m, 10m...)
        ctx.font = 'bold 9px sans-serif';
        ctx.fillStyle = '#4b5563';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let x = 0; x <= whW; x += step5m) {
          const p = projectPoint(x, -250, 0, camera, width, height);
          if (p) ctx.fillText(`${x / 1000}m`, p.x, p.y);
        }
        for (let y = 0; y <= whL; y += step5m) {
          const p = projectPoint(-250, y, 0, camera, width, height);
          if (p) ctx.fillText(`${y / 1000}m`, p.x, p.y);
        }
        ctx.restore();
      }

      // B. Slot Grid Lines (Horizontal & Vertikal berwarna ungu!)
      if (isSlotGridActive) {
        ctx.save();
        const isSlotVerticalActive = Boolean(showSlotVertical || slotRotated);
        const sW = isSlotVerticalActive ? (slotConfig?.depthMm || 500) : (slotConfig?.lengthMm || 1000);
        const sD = isSlotVerticalActive ? (slotConfig?.lengthMm || 1000) : (slotConfig?.depthMm || 500);

        ctx.strokeStyle = PALETTE_3D.slotGridPurple || '#7c3aed'; // Ungu cerah (Purple / Violet)
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);

        for (let x = sW; x < whW; x += sW) {
          const p1 = projectPoint(x, 0, 0, camera, width, height);
          const p2 = projectPoint(x, whL, 0, camera, width, height);
          if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }
        for (let y = sD; y < whL; y += sD) {
          const p1 = projectPoint(0, y, 0, camera, width, height);
          const p2 = projectPoint(whW, y, 0, camera, width, height);
          if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 3. Thick Floor Perimeter Border Line
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(floorPts[0].x, floorPts[0].y);
      for (let i = 1; i < floorPts.length; i++) {
        ctx.lineTo(floorPts[i].x, floorPts[i].y);
      }
      ctx.closePath();
      ctx.stroke();

      // 4. Warehouse Wall Boundary 3D Outlines (Garis Batas Dinding Gudang)
      const wallH = Math.min(whH, 4500);
      const p00 = projectPoint(0, 0, 0, camera, width, height);
      const pW0 = projectPoint(whW, 0, 0, camera, width, height);
      const pWL = projectPoint(whW, whL, 0, camera, width, height);
      const p0L = projectPoint(0, whL, 0, camera, width, height);
      const p00_top = projectPoint(0, 0, wallH, camera, width, height);
      const pW0_top = projectPoint(whW, 0, wallH, camera, width, height);
      const pWL_top = projectPoint(whW, whL, wallH, camera, width, height);
      const p0L_top = projectPoint(0, whL, wallH, camera, width, height);

      if (p00_top && pW0_top && pWL_top && p0L_top) {
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);

        const wallPillars = [
          [p00, p00_top],
          [pW0, pW0_top],
          [pWL, pWL_top],
          [p0L, p0L_top],
        ];
        wallPillars.forEach(([bot, top]) => {
          if (bot && top) {
            ctx.beginPath();
            ctx.moveTo(bot.x, bot.y);
            ctx.lineTo(top.x, top.y);
            ctx.stroke();
          }
        });

        // Top Wall Rim
        ctx.beginPath();
        ctx.moveTo(p00_top.x, p00_top.y);
        ctx.lineTo(pW0_top.x, pW0_top.y);
        ctx.lineTo(pWL_top.x, pWL_top.y);
        ctx.lineTo(p0L_top.x, p0L_top.y);
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // --- B. Aisles & Dock Zones (Jalan & Area Dok 3D Floor Markings) ---
    // User Rules:
    // 1. Jalan untuk orang: Warna HIJAU
    // 2. Jalan forklift: Warna KUNING dan DIAGONAL KUNING
    // 3. Jalan keduanya: Warna HIJAU BERGARIS KUNING
    // 4. Area Dok: Garis PUTIH DIAGONAL
    const getAisleTypeAndStyle = (aisle) => {
      const name = String(aisle.name || '').toLowerCase();
      const code = String(aisle.aisle_code || '').toLowerCase();
      const type = String(aisle.type || aisle.aisle_type || '').toLowerCase();
      const dir = String(aisle.direction || '').toLowerCase();

      // Check "keduanya" (shared / both)
      const isBoth =
        type === 'both' ||
        type === 'shared' ||
        dir === 'both' ||
        dir === 'shared' ||
        name.includes('keduanya') ||
        name.includes('both') ||
        name.includes('shared') ||
        name.includes('campur') ||
        name.includes('gabungan');

      const isHoriz = (Number(aisle.width_mm) || 1500) >= (Number(aisle.length_mm) || 5000);
      const orientBadge = isHoriz ? 'H' : 'V';

      if (isBoth) {
        return {
          category: 'both',
          baseColor: 'rgba(250, 204, 21, 0.85)',       // Kuning
          hasStripes: true,
          stripeColor: '#449e8a',                     // Garis hijau (Kuning bergaris hijau)
          stripeWidth: 3.5,
          borderColor: '#047857',
          label: aisle.aisle_code ? `${aisle.aisle_code} • Bersama [${orientBadge}]` : `Bersama [${orientBadge}]`,
        };
      }

      // Check "forklift"
      const isForklift =
        type === 'forklift' ||
        dir === 'forklift' ||
        name.includes('forklift') ||
        code.includes('fk') ||
        code.includes('forklift');

      if (isForklift) {
        return {
          category: 'forklift',
          baseColor: 'rgba(250, 204, 21, 0.85)',      // Kuning
          hasStripes: false,                          // Forklift jalan kuning
          borderColor: '#ca8a04',
          label: aisle.aisle_code ? `${aisle.aisle_code} • Forklift [${orientBadge}]` : `Forklift [${orientBadge}]`,
        };
      }

      // Default: Jalan untuk orang (Pejalan full hijau)
      return {
        category: 'person',
        baseColor: 'rgba(68,158,138, 0.85)',         // Full Hijau
        hasStripes: false,
        borderColor: '#047857',
        label: aisle.aisle_code ? `${aisle.aisle_code} • Pejalan [${orientBadge}]` : `Pejalan [${orientBadge}]`,
      };
    };

    // Area Dok Style: Garis PUTIH DIAGONAL
    const getDockStyle = (dock) => {
      return {
        baseColor: 'rgba(37, 99, 235, 0.75)',         // Biru area dok
        hasStripes: true,
        stripeColor: '#ffffff',                       // Garis putih diagonal
        stripeWidth: 3.5,
        borderColor: '#1d4ed8',
        label: `${dock.name || dock.code || 'AREA DOK'}`,
      };
    };

    const rawAisles = Array.isArray(snapshot?.aisles) ? snapshot.aisles : [];
    const rawDocks = (Array.isArray(snapshot?.layout_objects)
      ? snapshot.layout_objects.filter((o) => String(o.object_type || '').toLowerCase().includes('dock'))
      : []
    ).concat(Array.isArray(snapshot?.docks) ? snapshot.docks : []);

    const rawDoors = (Array.isArray(snapshot?.layout_objects)
      ? snapshot.layout_objects.filter((o) => {
          const t = String(o.object_type || '').toLowerCase();
          return (
            t.includes('door') ||
            t.includes('entry') ||
            t.includes('exit') ||
            t.includes('pintu')
          ) && !t.includes('dock');
        })
      : []
    ).concat(Array.isArray(snapshot?.doors) ? snapshot.doors : []);

    // Hanya render entitas aktual gudang tanpa injeksi denah demo palsu
    const aislesToRender = rawAisles.filter(
      (a) => !hiddenLayers.has('aisle') && !hiddenLayers.has(a.id)
    );
    const docksToRender = rawDocks.filter(
      (d) => !hiddenLayers.has('dock') && !hiddenLayers.has(d.id)
    );
    const doorsToRender = rawDoors.filter(
      (d) => !hiddenLayers.has('door') && !hiddenLayers.has(d.id)
    );

    // Render Aisles on Floor Plane (Z = 0): Pejalan digambar lebih dulu agar jalur Forklift mendominasi di atasnya
    const orderedAisles = [...aislesToRender].sort((a, b) => {
      const rank = (item) => {
        const cat = getAisleTypeAndStyle(item).category;
        if (cat === 'person') return 0;
        if (cat === 'forklift') return 1;
        return 2;
      };
      return rank(a) - rank(b);
    });

    orderedAisles.forEach((aisle) => {
      const ax = aisle.x_mm || 0;
      const ay = aisle.y_mm || 0;
      const aw = aisle.width_mm || 1500;
      const al = aisle.length_mm || 5000;
      const style = getAisleTypeAndStyle(aisle);
      draw3DFloorZone(ctx, ax, ay, aw, al, camera, width, height, style);
    });

    // Render Collision / Intersection Markers (Kuning dominan + garis diagonal hijau hanya untuk pertemuan tipe berbeda)
    for (let i = 0; i < orderedAisles.length; i++) {
      const a = orderedAisles[i];
      const catA = getAisleTypeAndStyle(a).category;
      const ax = a.x_mm || 0;
      const ay = a.y_mm || 0;
      const aw = a.width_mm || 1500;
      const al = a.length_mm || 5000;
      for (let j = i + 1; j < orderedAisles.length; j++) {
        const b = orderedAisles[j];
        if (catA === getAisleTypeAndStyle(b).category) continue;
        const bx = b.x_mm || 0;
        const by = b.y_mm || 0;
        const bw = b.width_mm || 1500;
        const bl = b.length_mm || 5000;

        const ix1 = Math.max(ax, bx);
        const iy1 = Math.max(ay, by);
        const ix2 = Math.min(ax + aw, bx + bw);
        const iy2 = Math.min(ay + al, by + bl);
        const iw = ix2 - ix1;
        const ih = iy2 - iy1;

        if (iw > 10 && ih > 10) {
          draw3DFloorZone(ctx, ix1, iy1, iw, ih, camera, width, height, {
            baseColor: 'rgba(250, 204, 21, 0.85)',
            hasStripes: true,
            stripeColor: '#449e8a',
            stripeWidth: 3.5,
            borderColor: '#ca8a04',
          });
        }
      }
    }

    // Render Docks on Floor Plane (Z = 0)
    docksToRender.forEach((dock) => {
      const dx = dock.x_mm || 0;
      const dy = dock.y_mm || 0;
      const dw = dock.width_mm || 4000;
      const dl = dock.length_mm || 6000;
      const style = getDockStyle(dock);
      draw3DFloorZone(ctx, dx, dy, dw, dl, camera, width, height, style);
    });

    // --- C. Racks and Cardboard Boxes (Kardus & Palet) ---
    const racksToRender = (Array.isArray(snapshot?.racks) ? snapshot.racks : []).filter(
      (r) => !hiddenLayers.has('rack') && !hiddenLayers.has(r.id)
    );

    racksToRender.forEach((rack) => {
      const rx = rack.x_mm || 0;
      const ry = rack.y_mm || 0;
      const rot = Number(rack.rotation) || 0;
      const isRot = rot === 90 || rot === 270;

      // Extract accurate physical length and depth dimensions
      const rawLen = Number(rack.length_mm) || (rack.width_mm && !rack.depth_mm ? Number(rack.width_mm) : 2400);
      const rawDep = Number(rack.depth_mm) || (rack.width_mm && rack.depth_mm ? Number(rack.depth_mm) : 1000);

      // Floor footprint dimensions along X (rw) and along Y (rl)
      const rw = isRot ? rawDep : rawLen; // Bounding width along X
      const rl = isRot ? rawLen : rawDep; // Bounding length along Y

      // Determine orientation:
      // Vertical: extends along Y (rl > rw, or explicitly rotated 90/270, or rack.slot_rotated)
      // Horizontal: extends along X (rw >= rl)
      const isVertical = Boolean(rack.slot_rotated || isRot || (rl > rw));

      // Modular slot size when rack was created (or fallback to active slotConfig)
      const cfgLen = Number(slotConfig?.lengthMm) || 1000;
      const cfgDep = Number(slotConfig?.depthMm) || 500;
      const slotBaySpan = Number(rack.slot_width_mm) || cfgLen;
      const slotDepthSpan = Number(rack.slot_depth_mm) || cfgDep;

      // Level count strictly follows setting (default 3 levels)
      const levelCount = Math.max(Number(rack.level_count) || 3, 1);
      const rackH = rack.height_mm || levelCount * 1300 + 100;
      const rackCodeLabel = String(rack.rack_code || 'A-01').trim();
      const rackKey = `rack:${rack.id ?? rackCodeLabel}`;
      const isSelected = selectedKeys.has(`rack:${rack.id}`);
      const isWholeRackSelected = selectedRackKey === rackKey;
      const isSorotTarget =
        Boolean(sorotHighlight) &&
        sorotHighlight.key === rackKey &&
        performance.now() - sorotHighlight.startedAt < sorotHighlight.durationMs;
      const sorotElapsed = isSorotTarget ? performance.now() - sorotHighlight.startedAt : 0;
      const sorotFadeStart = isSorotTarget ? Math.max(0, sorotHighlight.durationMs - 600) : 0;
      const sorotRawFade = isSorotTarget && sorotElapsed > sorotFadeStart
        ? Math.max(0, 1 - (sorotElapsed - sorotFadeStart) / 600)
        : 1;
      const sorotSmoothFade = sorotRawFade * sorotRawFade * (3 - 2 * sorotRawFade);
      const sorotBlink = isSorotTarget
        ? (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(sorotElapsed * 0.015))) * sorotSmoothFade
        : 1;
      const isRackHighlighted = isSelected || isWholeRackSelected || (isSorotTarget && !sorotHighlight?.slotCode);
      const uprightBaseColor = rack.color_hex || PALETTE_3D.rackUprightBlue;

      // Shelf levels start directly near floor (40mm base plate) - NO floating stilts!
      const bottomOffset = 40;
      const usableH = Math.max(rackH - bottomOffset - 80, levelCount * 700);
      const lvlStep = usableH / levelCount;
      const beamThick = Math.max(70, Math.min(110, rackH / (levelCount * 8)));

      // 0. Garis-garis tipis pembagi slot/kompartemen bentuk rak di lantai (tetap tampil apapun gridnya)
      const longDim = isVertical ? rl : rw;
      const explicitBays = Number(rack.bay_count);
      const calcBayCount = explicitBays > 0 ? explicitBays : Math.max(1, Math.round(longDim / slotBaySpan));
      const isMerged = Boolean(rack.merge_slots);
      const shortDim = isVertical ? rw : rl;
      const hasExplicitDepthUnit = Number(rack.slot_depth_mm) > 0 || rack.merge_slots !== undefined;
      const depthSlotCount = isMerged
        ? 1
        : (hasExplicitDepthUnit ? Math.max(1, Math.round(shortDim / Math.max(100, slotDepthSpan))) : 1);
      const rackMeta = {
        key: rackKey,
        id: rack.id ?? null,
        rackCode: rackCodeLabel,
        aisleCode: rack.aisle_code || '',
        zoneName: rack.zone_name || rack.zone_code || '',
        bayCount: calcBayCount,
        levelCount,
        positionsPerBay: depthSlotCount,
        isVertical,
      };
      nextRackMetaMap.set(rackKey, rackMeta);

      // Register whole-rack cuboid hitbox (for clicking uprights, beams, or rack frame)
      const rackCenterProj = projectPoint(rx + rw / 2, ry + rl / 2, rackH / 2, camera, width, height);
      const projectedRackCuboid = getVisibleCuboidFaces(rx, ry, 0, rw, rl, rackH + 70, camera, width, height);
      if (rackCenterProj && projectedRackCuboid && projectedRackCuboid.visibleFaces.length > 0) {
        nextRackHitboxes.push({
          depth: rackCenterProj.depth,
          faces: projectedRackCuboid.visibleFaces,
          rack: rackMeta,
        });
      }
      const stepSlotX = isVertical ? (isMerged ? rw : (rw > slotDepthSpan * 1.5 ? slotDepthSpan : rw)) : (rw / calcBayCount);
      const stepSlotY = isVertical ? (rl / calcBayCount) : (isMerged ? rl : (rl > slotDepthSpan * 1.5 ? slotDepthSpan : rl));

      const floorBaseProj = projectPoint(rx + rw / 2, ry + rl / 2, 0, camera, width, height);
      if (floorBaseProj) {
        drawItems.push({
          depth: floorBaseProj.depth + 10,
          render: () => {
            ctx.save();
            ctx.strokeStyle = '#a78bfa'; // Garis ungu muda pembagi slot
            ctx.lineWidth = 1.1;

            // Garis horizontal pembatas slot
            if (stepSlotY > 80 && stepSlotY < rl - 30) {
              for (let y = ry + stepSlotY; y <= ry + rl - 30; y += stepSlotY) {
                const pL = projectPoint(rx, y, 1, camera, width, height);
                const pR = projectPoint(rx + rw, y, 1, camera, width, height);
                if (pL && pR) {
                  ctx.beginPath();
                  ctx.moveTo(pL.x, pL.y);
                  ctx.lineTo(pR.x, pR.y);
                  ctx.stroke();
                }
              }
            }

            // Garis vertikal pembatas slot
            if (stepSlotX > 80 && stepSlotX < rw - 30) {
              for (let x = rx + stepSlotX; x <= rx + rw - 30; x += stepSlotX) {
                const pF = projectPoint(x, ry, 1, camera, width, height);
                const pB = projectPoint(x, ry + rl, 1, camera, width, height);
                if (pF && pB) {
                  ctx.beginPath();
                  ctx.moveTo(pF.x, pF.y);
                  ctx.lineTo(pB.x, pB.y);
                  ctx.stroke();
                }
              }
            }
            ctx.restore();
          },
        });
      }

      if (!isVertical) {
        // =========================================================================
        // A. HORIZONTAL RACK (Bays span along X axis)
        // Dibuat simetris penuh: Depan, Belakang, Kiri & Kanan memiliki balok oranye & tiang biru identik
        // =========================================================================
        const bayCount = calcBayCount;
        const stepX = rw / Math.max(bayCount, 1);
        const postThick = Math.max(50, Math.min(80, stepX * 0.05, rl * 0.08));
        const boxesPerBay = isMerged ? 1 : (stepX >= 1800 ? 2 : 1);
        const depthCount = depthSlotCount;
        const totalPositions = boxesPerBay * depthCount;

        // 1. Blue Upright Steel Posts (Tiang Biru Vertikal)
        for (let b = 0; b <= bayCount; b++) {
          const bx = rx + b * stepX;

          // Plat Kaki Bawah (Base Foot Accent)
          pushCuboid(
            bx - (postThick + 14) / 2,
            ry - 3,
            0,
            postThick + 14,
            postThick + 6,
            24,
            { front: '#2563eb', side: '#1d4ed8', top: '#60a5fa', stroke: '#1e3a8a', lineWidth: 0.8 }
          );
          pushCuboid(
            bx - (postThick + 14) / 2,
            ry + rl - postThick - 3,
            0,
            postThick + 14,
            postThick + 6,
            24,
            { front: '#2563eb', side: '#1d4ed8', top: '#60a5fa', stroke: '#1e3a8a', lineWidth: 0.8 }
          );

          // Tiang Depan & Belakang tersegmentasi per level agar kedalaman stabil
          pushSegmentedUpright(
            bx - postThick / 2,
            ry,
            postThick,
            postThick,
            rackH + 70,
            levelCount,
            bottomOffset,
            lvlStep,
            {
              front: uprightBaseColor,
              side: PALETTE_3D.rackUprightDark,
              top: PALETTE_3D.rackUprightLight,
              stroke: '#1e3a8a',
              lineWidth: 1,
            }
          );

          pushSegmentedUpright(
            bx - postThick / 2,
            ry + rl - postThick,
            postThick,
            postThick,
            rackH + 70,
            levelCount,
            bottomOffset,
            lvlStep,
            {
              front: uprightBaseColor,
              side: PALETTE_3D.rackUprightDark,
              top: PALETTE_3D.rackUprightLight,
              stroke: '#1e3a8a',
              lineWidth: 1,
            }
          );
        }

        // 2. Horizontal Safety Orange Beams tersegmentasi per bay (anti popping / Z-fighting)
        const bayW = rw / bayCount;
        const boxMarginX = Math.max(12, bayW * 0.03);
        const singleBoxW = (bayW - boxMarginX * (boxesPerBay + 1)) / boxesPerBay;
        const usableDepthL = rl - postThick * 2 - 20;
        const boxGapY = depthCount > 1 ? Math.max(14, usableDepthL * 0.03) : 0;
        const singleBoxL = (usableDepthL - boxGapY * (depthCount - 1)) / depthCount;
        const singleBoxH = Math.max(lvlStep - beamThick - 35, 500);

        for (let lvl = 0; lvl < levelCount; lvl++) {
          const zBeam = bottomOffset + lvl * lvlStep;
          const beamColors = {
            front: PALETTE_3D.rackBeamOrange,
            side: PALETTE_3D.rackBeamDark,
            top: PALETTE_3D.rackBeamTop,
            stroke: '#9a3412',
            lineWidth: 1,
          };

          // Segmentasi balok depan & belakang per bay agar kedalaman selalu konsisten terhadap kardus bay tersebut
          for (let b = 0; b < bayCount; b++) {
            const segX = rx + b * stepX;
            pushCuboid(segX, ry, zBeam, stepX, postThick, beamThick, beamColors);
            pushCuboid(segX, ry + rl - postThick, zBeam, stepX, postThick, beamThick, beamColors);
          }

          // Balok Sisi Kiri & Kanan
          pushCuboid(rx, ry + postThick, zBeam, postThick, rl - postThick * 2, beamThick, beamColors);
          pushCuboid(rx + rw - postThick, ry + postThick, zBeam, postThick, rl - postThick * 2, beamThick, beamColors);

          // Balok Sekat Penghubung Tiang Antar-Bay (Intermediate Cross Beams)
          for (let b = 1; b < bayCount; b++) {
            const bx = rx + b * stepX;
            pushCuboid(
              bx - postThick / 2,
              ry + postThick,
              zBeam,
              postThick,
              rl - postThick * 2,
              beamThick,
              {
                front: PALETTE_3D.rackBeamOrange,
                side: PALETTE_3D.rackBeamDark,
                top: PALETTE_3D.rackBeamTop,
                stroke: '#9a3412',
                lineWidth: 1,
              }
            );
          }

          // 3. Full Bottom Pallet + Kardus Padat (Solid Cardboard Boxes saat terisi) di Setiap Level
          const slotHeightMm = rack.height_mm ? rackH / levelCount : (Number(slotConfig?.heightMm) || rackH / levelCount);
          const innerBayW = Math.max(80, bayW - postThick);
          const innerDepthL = Math.max(80, rl - postThick * 2);
          const fullPalletW = innerBayW / boxesPerBay;
          const fullPalletL = innerDepthL / depthCount;
          for (let b = 0; b < bayCount; b++) {
            for (let k = 0; k < boxesPerBay; k++) {
              for (let d = 0; d < depthCount; d++) {
                pushSlotBox({
                  rack,
                  b,
                  lvl,
                  k: k * depthCount + d,
                  boxesPerBay: totalPositions,
                  palletX: rx + b * bayW + postThick / 2 + k * fullPalletW,
                  palletY: ry + postThick + d * fullPalletL,
                  palletW: fullPalletW,
                  palletL: fullPalletL,
                  boxX: rx + b * bayW + boxMarginX + k * (singleBoxW + boxMarginX),
                  boxY: ry + postThick + 10 + d * (singleBoxL + boxGapY),
                  boxZ: zBeam + beamThick,
                  boxW: singleBoxW,
                  boxL: singleBoxL,
                  boxH: singleBoxH,
                  slotLengthMm: bayW / boxesPerBay,
                  slotDepthMm: rl / depthCount,
                  slotHeightMm,
                });
              }
            }
          }
        }
      } else {
        // =========================================================================
        // B. VERTICAL RACK (Bays, orange beams, & boxes span along Y axis)
        // =========================================================================
        const bayCount = calcBayCount;
        const stepY = rl / Math.max(bayCount, 1);
        const postThick = Math.max(50, Math.min(80, stepY * 0.05, rw * 0.08));
        const boxesPerBay = isMerged ? 1 : (stepY >= 1800 ? 2 : 1);
        const depthCount = depthSlotCount;
        const totalPositions = boxesPerBay * depthCount;

        // 1. Blue Upright Steel Posts (Tiang Biru Vertikal di sisi kiri & kanan pada tiap bay)
        for (let b = 0; b <= bayCount; b++) {
          const by = ry + b * stepY;

          // Plat Kaki Bawah (Base Foot Accent)
          pushCuboid(
            rx - 3,
            by - (postThick + 14) / 2,
            0,
            postThick + 6,
            postThick + 14,
            24,
            { front: '#2563eb', side: '#1d4ed8', top: '#60a5fa', stroke: '#1e3a8a', lineWidth: 0.8 }
          );
          pushCuboid(
            rx + rw - postThick - 3,
            by - (postThick + 14) / 2,
            0,
            postThick + 6,
            postThick + 14,
            24,
            { front: '#2563eb', side: '#1d4ed8', top: '#60a5fa', stroke: '#1e3a8a', lineWidth: 0.8 }
          );

          // Left & Right Upright Posts tersegmentasi per level
          pushSegmentedUpright(
            rx,
            by - postThick / 2,
            postThick,
            postThick,
            rackH + 70,
            levelCount,
            bottomOffset,
            lvlStep,
            {
              front: uprightBaseColor,
              side: PALETTE_3D.rackUprightDark,
              top: PALETTE_3D.rackUprightLight,
              stroke: '#1e3a8a',
              lineWidth: 1,
            }
          );

          pushSegmentedUpright(
            rx + rw - postThick,
            by - postThick / 2,
            postThick,
            postThick,
            rackH + 70,
            levelCount,
            bottomOffset,
            lvlStep,
            {
              front: uprightBaseColor,
              side: PALETTE_3D.rackUprightDark,
              top: PALETTE_3D.rackUprightLight,
              stroke: '#1e3a8a',
              lineWidth: 1,
            }
          );

        }

        // 2. Horizontal Safety Orange Beams tersegmentasi per bay (anti popping / Z-fighting)
        const bayL = rl / bayCount;
        const boxMarginY = Math.max(12, bayL * 0.03);
        const singleBoxL = (bayL - boxMarginY * (boxesPerBay + 1)) / boxesPerBay;
        const usableWidthW = rw - postThick * 2 - 20;
        const boxGapX = depthCount > 1 ? Math.max(14, usableWidthW * 0.03) : 0;
        const singleBoxW = (usableWidthW - boxGapX * (depthCount - 1)) / depthCount;
        const singleBoxH = Math.max(lvlStep - beamThick - 35, 500);

        for (let lvl = 0; lvl < levelCount; lvl++) {
          const zBeam = bottomOffset + lvl * lvlStep;
          const beamColors = {
            front: PALETTE_3D.rackBeamOrange,
            side: PALETTE_3D.rackBeamDark,
            top: PALETTE_3D.rackBeamTop,
            stroke: '#9a3412',
            lineWidth: 1,
          };

          // Segmentasi balok kiri & kanan per bay sepanjang Y agar tidak memotong kardus antar bay
          for (let b = 0; b < bayCount; b++) {
            const segY = ry + b * stepY;
            pushCuboid(rx, segY, zBeam, postThick, stepY, beamThick, beamColors);
            pushCuboid(rx + rw - postThick, segY, zBeam, postThick, stepY, beamThick, beamColors);
          }

          // Balok Depan & Belakang (ujung Y awal & akhir sepanjang X)
          pushCuboid(rx + postThick, ry, zBeam, rw - postThick * 2, postThick, beamThick, beamColors);
          pushCuboid(rx + postThick, ry + rl - postThick, zBeam, rw - postThick * 2, postThick, beamThick, beamColors);

          // Balok Sekat Penghubung Tiang Antar-Bay (Intermediate Cross Beams along X)
          for (let b = 1; b < bayCount; b++) {
            const by = ry + b * stepY;
            pushCuboid(
              rx + postThick,
              by - postThick / 2,
              zBeam,
              rw - postThick * 2,
              postThick,
              beamThick,
              {
                front: PALETTE_3D.rackBeamOrange,
                side: PALETTE_3D.rackBeamDark,
                top: PALETTE_3D.rackBeamTop,
                stroke: '#9a3412',
                lineWidth: 1,
              }
            );
          }

          // 3. Full Bottom Pallet + Kardus Padat (Solid Cardboard Boxes saat terisi) di Setiap Level
          const slotHeightMm = rack.height_mm ? rackH / levelCount : (Number(slotConfig?.heightMm) || rackH / levelCount);
          const innerWidthW = Math.max(80, rw - postThick * 2);
          const innerBayL = Math.max(80, bayL - postThick);
          const fullPalletW = innerWidthW / depthCount;
          const fullPalletL = innerBayL / boxesPerBay;
          for (let b = 0; b < bayCount; b++) {
            for (let k = 0; k < boxesPerBay; k++) {
              for (let d = 0; d < depthCount; d++) {
                pushSlotBox({
                  rack,
                  b,
                  lvl,
                  k: k * depthCount + d,
                  boxesPerBay: totalPositions,
                  palletX: rx + postThick + d * fullPalletW,
                  palletY: ry + b * bayL + postThick / 2 + k * fullPalletL,
                  palletW: fullPalletW,
                  palletL: fullPalletL,
                  boxX: rx + postThick + 10 + d * (singleBoxW + boxGapX),
                  boxY: ry + b * bayL + boxMarginY + k * (singleBoxL + boxMarginY),
                  boxZ: zBeam + beamThick,
                  boxW: singleBoxW,
                  boxL: singleBoxL,
                  boxH: singleBoxH,
                  slotLengthMm: bayL / boxesPerBay,
                  slotDepthMm: rw / depthCount,
                  slotHeightMm,
                });
              }
            }
          }
        }
      }

      // Rack Identification Badge (Floating above top) — klik badge untuk lihat data barang keseluruhan rak
      const labelTop = projectPoint(rx + rw / 2, ry + rl / 2, rackH + 350, camera, width, height);
      if (labelTop) {
        const rackOrientSym = isVertical ? 'V' : 'H';
        const labelText = `${rackCodeLabel} [${rackOrientSym}]`;
        ctx.save();
        ctx.font = 'bold 11px sans-serif';
        const textWidth = ctx.measureText(labelText).width;
        ctx.restore();
        const badgeW = textWidth + 16;
        const badgeH = 20;
        const badgeX = labelTop.x - badgeW / 2;
        const badgeY = labelTop.y - badgeH / 2;

        nextRackBadgeHitboxes.push({
          depth: labelTop.depth - 50,
          x: badgeX - 4,
          y: badgeY - 4,
          width: badgeW + 8,
          height: badgeH + 8,
          rack: rackMeta,
        });

        drawItems.push({
          depth: labelTop.depth - 50, // Slightly in front
          render: () => {
            ctx.save();
            ctx.font = 'bold 11px sans-serif';
            ctx.fillStyle = isWholeRackSelected ? '#2e5b32' : isSelected ? '#16a34a' : '#1e293b';
            ctx.beginPath();
            ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
            ctx.fill();

            if (isSorotTarget && sorotBlink > 0.01) {
              ctx.fillStyle = `rgba(22, 163, 74, ${sorotBlink.toFixed(3)})`;
              ctx.fill();
            }

            if (isRackHighlighted && (!isSorotTarget || sorotBlink > 0.01)) {
              ctx.strokeStyle = isSorotTarget ? `rgba(187, 247, 208, ${sorotBlink.toFixed(3)})` : '#bbf7d0';
              ctx.lineWidth = 2;
              ctx.stroke();
            }

            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labelText, labelTop.x, labelTop.y);
            ctx.restore();
          },
        });
      }

      // Prominent Full-Rack Highlight Shroud & Floor Halo (rendered at front-most rack depth so it wraps the entire rack)
      if (isRackHighlighted && projectedRackCuboid) {
        const cornerDepths = Object.values(projectedRackCuboid.corners).map((c) => c.depth);
        const frontMostDepth = Math.min(...cornerDepths) - 6;
        const alphaMult = isSorotTarget ? sorotBlink : 1;

        drawItems.push({
          depth: frontMostDepth,
          render: () => {
            ctx.save();

            // 1. Wide bright green floor halo around rack footprint
            const haloPad = 120;
            const h1 = projectPoint(rx - haloPad, ry - haloPad, 4, camera, width, height);
            const h2 = projectPoint(rx + rw + haloPad, ry - haloPad, 4, camera, width, height);
            const h3 = projectPoint(rx + rw + haloPad, ry + rl + haloPad, 4, camera, width, height);
            const h4 = projectPoint(rx - haloPad, ry + rl + haloPad, 4, camera, width, height);
            if (h1 && h2 && h3 && h4) {
              drawPoly(
                ctx,
                [h1, h2, h3, h4],
                `rgba(34, 197, 94, ${(0.24 * alphaMult).toFixed(2)})`,
                `rgba(21, 128, 61, ${alphaMult.toFixed(2)})`,
                3
              );
            }

            // 2. Full-rack translucent emerald shroud covering the entire 3D rack volume
            draw3DSolidCuboid(ctx, rx, ry, 0, rw, rl, rackH + 40, camera, width, height, {
              front: `rgba(34, 197, 94, ${(0.30 * alphaMult).toFixed(2)})`,
              side: `rgba(22, 163, 74, ${(0.24 * alphaMult).toFixed(2)})`,
              top: `rgba(134, 239, 172, ${(0.38 * alphaMult).toFixed(2)})`,
              stroke: `rgba(22, 163, 74, ${alphaMult.toFixed(2)})`,
              lineWidth: 2.8,
            });

            // 3. Crisp top rim border
            const cT1 = projectPoint(rx, ry, rackH + 40, camera, width, height);
            const cT2 = projectPoint(rx + rw, ry, rackH + 40, camera, width, height);
            const cT3 = projectPoint(rx + rw, ry + rl, rackH + 40, camera, width, height);
            const cT4 = projectPoint(rx, ry + rl, rackH + 40, camera, width, height);
            if (cT1 && cT2 && cT3 && cT4) {
              ctx.strokeStyle = `rgba(187, 247, 208, ${alphaMult.toFixed(2)})`;
              ctx.lineWidth = 2.6;
              ctx.setLineDash([7, 4]);
              drawPoly(ctx, [cT1, cT2, cT3, cT4], null, `rgba(21, 128, 61, ${alphaMult.toFixed(2)})`, 3);
              ctx.setLineDash([]);
            }

            ctx.restore();
          },
        });
      }
    });

    // --- D. Warehouse Doors (Pintu Gudang 3D: Kusen Baja, Shutter Sectional, Beacon & Plang) ---
    doorsToRender.forEach((door) => {
      const dx = Number(door.x_mm) || 0;
      const dy = Number(door.y_mm) || 0;
      const dw = Number(door.width_mm) || 3000;
      const dl = Number(door.length_mm) || 600;
      const dh = Math.max(1800, Math.min(whH, Number(door.height_mm) || 2800));

      const type = String(door.object_type || '').toLowerCase();
      const isBoth = type.includes('both') || type === 'door' || (type.includes('masuk') && type.includes('keluar'));
      const isEntry = !isBoth && (type.includes('entry') || type.includes('masuk'));
      const isExit = !isBoth && (type.includes('exit') || type.includes('keluar'));

      const isSelected =
        selectedKeys.has(`door:${door.id}`) ||
        selectedKeys.has(`layout_object:${door.id}`) ||
        selectedKeys.has(door.id);

      // Orientasi Pintu:
      // dw >= dl -> Horizontal (menempel di dinding utara/selatan, lebar X, tebal Y)
      // dl > dw  -> Vertikal (menempel di dinding barat/timur, panjang Y, tebal X)
      const isHoriz = dw >= dl;

      const frameColors = {
        top: PALETTE_3D.doorFrameTop,
        front: PALETTE_3D.doorFrameFront,
        side: PALETTE_3D.doorFrameSide,
        stroke: PALETTE_3D.doorFrameStroke,
        lineWidth: 1.2,
      };

      let panelColors, badgeColor, beaconColor, badgeLabel;
      if (isEntry) {
        panelColors = {
          top: PALETTE_3D.doorEntryTop,
          front: PALETTE_3D.doorEntryFront,
          side: PALETTE_3D.doorEntrySide,
          stroke: PALETTE_3D.doorEntryStroke,
          lineWidth: 1,
        };
        badgeColor = '#047857';
        beaconColor = '#449e8a';
        badgeLabel = 'PINTU MASUK';
      } else if (isExit) {
        panelColors = {
          top: PALETTE_3D.doorExitTop,
          front: PALETTE_3D.doorExitFront,
          side: PALETTE_3D.doorExitSide,
          stroke: PALETTE_3D.doorExitStroke,
          lineWidth: 1,
        };
        badgeColor = '#dc2626';
        beaconColor = '#dc2626';
        badgeLabel = 'PINTU KELUAR';
      } else {
        panelColors = {
          top: PALETTE_3D.doorBothTop,
          front: PALETTE_3D.doorBothFront,
          side: PALETTE_3D.doorBothSide,
          stroke: PALETTE_3D.doorBothStroke,
          lineWidth: 1,
        };
        badgeColor = '#1d4ed8';
        beaconColor = '#3b82f6';
        badgeLabel = 'PINTU AKSES ⇅';
      }

      const glassColors = {
        top: PALETTE_3D.doorGlassTop,
        front: PALETTE_3D.doorGlassFront,
        side: PALETTE_3D.doorGlassSide,
        stroke: PALETTE_3D.doorGlassStroke,
        lineWidth: 1,
      };

      // Proporsi Kusen Baja & Bukaan Pintu
      const postThick = Math.min(220, Math.max(120, (isHoriz ? dw : dl) * 0.08));
      const lintelH = Math.min(320, Math.max(180, dh * 0.1));
      const openH = dh - lintelH;

      if (isHoriz) {
        // 1. Kusen Kiri (Tiang Barat)
        pushCuboid(dx, dy, 0, postThick, dl, dh, frameColors);

        // 2. Kusen Kanan (Tiang Timur)
        pushCuboid(dx + dw - postThick, dy, 0, postThick, dl, dh, frameColors);

        // 3. Balok Atas (Lintel Header)
        pushCuboid(dx, dy, dh - lintelH, dw, dl, lintelH, frameColors);

        // 4. Daun Pintu Shutter Sectional Roll-Up
        const panelThick = Math.max(80, Math.min(dl, 160));
        const panelY = dy + (dl - panelThick) / 2;
        const panelW = dw - 2 * postThick;
        const panelX = dx + postThick;
        pushCuboid(panelX, panelY, 0, panelW, panelThick, openH, panelColors);

        // 5. Jendela Intip Akrilik (Vision Glass Slit)
        if (panelW >= 600 && openH >= 1200) {
          const winW = Math.min(panelW * 0.55, 1400);
          const winX = panelX + (panelW - winW) / 2;
          const winH = 260;
          const winZ = Math.min(openH - 300, 1350);
          pushCuboid(winX, panelY - 4, winZ, winW, panelThick + 8, winH, glassColors);
        }

        // 6. Garis-garis Slat Shutter (Ribbed Sections)
        const slatProj = projectPoint(panelX + panelW / 2, panelY + panelThick / 2, openH / 2, camera, width, height);
        if (slatProj) {
          drawItems.push({
            depth: slatProj.depth - 5,
            render: () => {
              ctx.save();
              ctx.strokeStyle = panelColors.top;
              ctx.lineWidth = 1.2;
              for (let sz = 300; sz < openH - 100; sz += 350) {
                const pL = projectPoint(panelX + 10, panelY + panelThick / 2, sz, camera, width, height);
                const pR = projectPoint(panelX + panelW - 10, panelY + panelThick / 2, sz, camera, width, height);
                if (pL && pR) {
                  ctx.beginPath();
                  ctx.moveTo(pL.x, pL.y);
                  ctx.lineTo(pR.x, pR.y);
                  ctx.stroke();
                }
              }
              ctx.restore();
            },
          });
        }
      } else {
        // 1. Kusen Atas (Tiang Utara)
        pushCuboid(dx, dy, 0, dw, postThick, dh, frameColors);

        // 2. Kusen Bawah (Tiang Selatan)
        pushCuboid(dx, dy + dl - postThick, 0, dw, postThick, dh, frameColors);

        // 3. Balok Atas (Lintel Header)
        pushCuboid(dx, dy, dh - lintelH, dw, dl, lintelH, frameColors);

        // 4. Daun Pintu Shutter Sectional
        const panelThick = Math.max(80, Math.min(dw, 160));
        const panelX = dx + (dw - panelThick) / 2;
        const panelL = dl - 2 * postThick;
        const panelY = dy + postThick;
        pushCuboid(panelX, panelY, 0, panelThick, panelL, openH, panelColors);

        // 5. Jendela Intip Akrilik (Vision Glass Slit)
        if (panelL >= 600 && openH >= 1200) {
          const winL = Math.min(panelL * 0.55, 1400);
          const winY = panelY + (panelL - winL) / 2;
          const winH = 260;
          const winZ = Math.min(openH - 300, 1350);
          pushCuboid(panelX - 4, winY, winZ, panelThick + 8, winL, winH, glassColors);
        }

        // 6. Garis-garis Slat Shutter (Ribbed Sections)
        const slatProj = projectPoint(panelX + panelThick / 2, panelY + panelL / 2, openH / 2, camera, width, height);
        if (slatProj) {
          drawItems.push({
            depth: slatProj.depth - 5,
            render: () => {
              ctx.save();
              ctx.strokeStyle = panelColors.top;
              ctx.lineWidth = 1.2;
              for (let sz = 300; sz < openH - 100; sz += 350) {
                const pT = projectPoint(panelX + panelThick / 2, panelY + 10, sz, camera, width, height);
                const pB = projectPoint(panelX + panelThick / 2, panelY + panelL - 10, sz, camera, width, height);
                if (pT && pB) {
                  ctx.beginPath();
                  ctx.moveTo(pT.x, pT.y);
                  ctx.lineTo(pB.x, pB.y);
                  ctx.stroke();
                }
              }
              ctx.restore();
            },
          });
        }
      }

      // 7. Lampu Beacon Sensor Industri di Atas Lintel
      const beaconSize = 140;
      const beaconH = 110;
      const beaconX = dx + dw / 2 - beaconSize / 2;
      const beaconY = dy + dl / 2 - beaconSize / 2;
      pushCuboid(beaconX, beaconY, dh, beaconSize, beaconSize, beaconH, {
        top: beaconColor,
        front: beaconColor,
        side: beaconColor,
        stroke: '#0f172a',
        lineWidth: 1,
      });

      // 8. Ambang Pintu & Penanda Lantai Z=1
      const floorProj = projectPoint(dx + dw / 2, dy + dl / 2, 1, camera, width, height);
      if (floorProj) {
        drawItems.push({
          depth: floorProj.depth + 8,
          render: () => {
            const p1 = projectPoint(dx, dy, 1, camera, width, height);
            const p2 = projectPoint(dx + dw, dy, 1, camera, width, height);
            const p3 = projectPoint(dx + dw, dy + dl, 1, camera, width, height);
            const p4 = projectPoint(dx, dy + dl, 1, camera, width, height);
            if (p1 && p2 && p3 && p4) {
              const apronColor = isEntry
                ? 'rgba(68,158,138, 0.32)'
                : isExit
                ? 'rgba(220,38,38, 0.32)'
                : 'rgba(59, 130, 246, 0.32)';
              drawPoly(ctx, [p1, p2, p3, p4], apronColor, beaconColor, 1.5);
            }
          },
        });
      }

      // 9. Plang Indikator 3D Melayang di Atas Pintu
      const labelProj = projectPoint(dx + dw / 2, dy + dl / 2, dh + 340, camera, width, height);
      if (labelProj) {
        drawItems.push({
          depth: labelProj.depth - 40,
          render: () => {
            const labelText = `${badgeLabel}${door.name ? ' • ' + door.name : ''}`;
            ctx.font = 'bold 11px sans-serif';
            const textWidth = ctx.measureText(labelText).width;

            // Background badge
            ctx.fillStyle = isSelected ? PALETTE_3D.selectedGlow : badgeColor;
            ctx.beginPath();
            ctx.roundRect(labelProj.x - textWidth / 2 - 8, labelProj.y - 9, textWidth + 16, 18, 5);
            ctx.fill();

            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labelText, labelProj.x, labelProj.y);

            // Glowing Outline jika Terpilih
            if (isSelected) {
              const cT1 = projectPoint(dx, dy, dh, camera, width, height);
              const cT2 = projectPoint(dx + dw, dy, dh, camera, width, height);
              const cT3 = projectPoint(dx + dw, dy + dl, dh, camera, width, height);
              const cT4 = projectPoint(dx, dy + dl, dh, camera, width, height);
              if (cT1 && cT2 && cT3 && cT4) {
                ctx.strokeStyle = PALETTE_3D.selectedGlow;
                ctx.lineWidth = 3;
                ctx.setLineDash([6, 3]);
                drawPoly(ctx, [cT1, cT2, cT3, cT4], null, PALETTE_3D.selectedGlow, 3);
                ctx.setLineDash([]);
              }
            }
          },
        });
      }
    });

    // --- E. Sorot Highlight in 3D for Aisles, Zones, Docks, Doors & Other Layout Objects ---
    if (sorotHighlight && !sorotHighlight.slotCode && sorotHighlight.type !== 'rack') {
      const sElapsed = performance.now() - sorotHighlight.startedAt;
      if (sElapsed < sorotHighlight.durationMs) {
        const sFadeStart = Math.max(0, sorotHighlight.durationMs - 600);
        const sRawFade = sElapsed > sFadeStart ? Math.max(0, 1 - (sElapsed - sFadeStart) / 600) : 1;
        const sSmoothFade = sRawFade * sRawFade * (3 - 2 * sRawFade);
        const sBlink = (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(sElapsed * 0.015))) * sSmoothFade;

        const sType = sorotHighlight.type;
        const sId = String(sorotHighlight.id);
        let target = null;
        let defaultH = 140;

        if (sType === 'aisle') {
          target = aislesToRender.find((a) => String(a.id) === sId);
        } else if (sType === 'zone') {
          target = (Array.isArray(snapshot?.zones) ? snapshot.zones : []).find((z) => String(z.id) === sId);
        } else if (sType === 'layout_object') {
          target = (Array.isArray(snapshot?.layout_objects) ? snapshot.layout_objects : []).find(
            (o) => String(o.id) === sId
          );
          if (target) {
            const oType = String(target.object_type || '').toLowerCase();
            if (oType.includes('door') || oType.includes('entry') || oType.includes('exit') || oType.includes('gate') || oType.includes('pintu')) {
              defaultH = Math.max(1800, Math.min(whH, Number(target.height_mm) || 2800)) + 60;
            } else if (Number(target.height_mm) > 0) {
              defaultH = Number(target.height_mm) + 40;
            }
          }
        }

        if (target) {
          const tx = Number(target.x_mm) || 0;
          const ty = Number(target.y_mm) || 0;
          const tw = Number(target.width_mm) || 2000;
          const tl = Number(target.length_mm) || 2000;

          draw3DFloorZone(ctx, tx, ty, tw, tl, camera, width, height, {
            baseColor: `rgba(34, 197, 94, ${(0.32 * sBlink).toFixed(2)})`,
            borderColor: `rgba(21, 128, 61, ${sBlink.toFixed(2)})`,
          });

          const cMid = projectPoint(tx + tw / 2, ty + tl / 2, defaultH / 2, camera, width, height);
          const shroudDepth = (cMid ? cMid.depth : 0) - 8;
          drawItems.push({
            depth: shroudDepth,
            render: () => {
              ctx.save();
              draw3DSolidCuboid(ctx, tx, ty, 0, tw, tl, defaultH, camera, width, height, {
                front: `rgba(34, 197, 94, ${(0.28 * sBlink).toFixed(2)})`,
                side: `rgba(22, 163, 74, ${(0.22 * sBlink).toFixed(2)})`,
                top: `rgba(134, 239, 172, ${(0.36 * sBlink).toFixed(2)})`,
                stroke: `rgba(21, 128, 61, ${sBlink.toFixed(2)})`,
                lineWidth: 2.6,
              });
              ctx.restore();
            },
          });
        }
      }
    }

    // Sort hitboxes front-to-back (closest to camera first) for accurate rack & slot click detection
    nextRackBadgeHitboxes.sort((a, b) => a.depth - b.depth);
    nextHitboxes.sort((a, b) => a.depth - b.depth);
    nextRackHitboxes.sort((a, b) => a.depth - b.depth);
    rackBadgeHitboxesRef.current = nextRackBadgeHitboxes;
    slotHitboxesRef.current = nextHitboxes;
    rackHitboxesRef.current = nextRackHitboxes;
    rackMetaMapRef.current = nextRackMetaMap;

    // Sort by depth descending with deterministic order tie-breaker
    drawItems.sort((a, b) => (b.depth - a.depth) || ((a.order || 0) - (b.order || 0)));

    // Execute sorted render calls
    drawItems.forEach((item) => item.render());

    // Selected slot callout always renders above all racks & boxes so it is never occluded
    overlayCallouts.forEach((drawCallout) => drawCallout());
  }, [
    snapshot,
    activeRoute,
    selectedKeys,
    sorotHighlight,
    inspectedLocationCode,
    highlightedSlotMatchers,
    selectedSlotKey,
    selectedRackKey,
    hiddenLayers,
    whW,
    whL,
    whH,
    isGridActive,
    isMeterActive,
    isSlotGridActive,
    showGrid,
    showMeterGrid,
    showGridHorizontal,
    showGridVertical,
    showSlotGrid,
    showSlotHorizontal,
    showSlotVertical,
    slotConfig,
    slotRotated,
    occupiedSlotIndex,
  ]);

  useEffect(() => {
    renderSceneRef.current = renderScene;
    renderScene();
  }, [renderScene]);

  // Animasi berkedip 3 detik saat rak disorot dari Direktori
  useEffect(() => {
    if (!sorotHighlight) return undefined;
    let rafId = 0;
    const tick = () => {
      if (renderSceneRef.current) {
        renderSceneRef.current();
      }
      if (performance.now() - sorotHighlight.startedAt < sorotHighlight.durationMs) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [sorotHighlight]);

  // Handle Resize secara statis tanpa mengosongkan buffer canvas pada perubahan seleksi/state
  const handleResize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dprRef.current = dpr;
    const rect = container.getBoundingClientRect();
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }

    if (renderSceneRef.current) {
      renderSceneRef.current();
    }
  }, []);

  useEffect(() => {
    handleResize();
    const container = containerRef.current;
    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      ro = new ResizeObserver(() => handleResize());
      ro.observe(container);
    }
    window.addEventListener('resize', handleResize);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [handleResize]);

  // Pointer Interaction Handlers (Orbit clamped: left/right + top only, never below floor)
  const handlePointerDown = (e) => {
    const onCanvas = e.target === canvasRef.current;
    pointerDownStartRef.current = { x: e.clientX, y: e.clientY, onCanvas };
    if (!onCanvas) return;
    isDraggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    dragModeRef.current = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'grabbing';
    }
    if (hoverTooltipRef.current) {
      hoverTooltipRef.current.style.display = 'none';
    }
    if (hoveredSlotKeyRef.current) {
      hoveredSlotKeyRef.current = null;
      scheduleRender();
    }
  };

  const scheduleRender = useCallback(() => {
    if (renderRafRef.current) return;
    renderRafRef.current = requestAnimationFrame(() => {
      renderRafRef.current = null;
      renderScene();
    });
  }, [renderScene]);

  const lastHoverCheckRef = useRef(0);
  const handlePointerMove = (e) => {
    if (!isDraggingRef.current) {
      const now = performance.now();
      if (now - lastHoverCheckRef.current < 32) return;
      lastHoverCheckRef.current = now;
      if (canvasRef.current && e.target === canvasRef.current) {
        const hovered = findInteractiveTargetAtPoint(e.clientX, e.clientY);
        canvasRef.current.style.cursor = hovered ? 'pointer' : 'grab';
        const nextHoverKey = hovered?.kind === 'slot' ? hovered.slot?.key || null : null;
        if (hoveredSlotKeyRef.current !== nextHoverKey) {
          hoveredSlotKeyRef.current = nextHoverKey;
          scheduleRender();
        }
        if (hoverTooltipRef.current) {
          if (hovered?.kind === 'slot' && hovered.slot?.addressCode && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            const left = Math.min(rect.width - 140, Math.max(8, e.clientX - rect.left + 14));
            const top = Math.max(8, e.clientY - rect.top - 32);
            hoverTooltipRef.current.textContent = hovered.slot.addressCode;
            hoverTooltipRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
            hoverTooltipRef.current.style.display = 'block';
          } else {
            hoverTooltipRef.current.style.display = 'none';
          }
        }
      } else {
        if (hoverTooltipRef.current) {
          hoverTooltipRef.current.style.display = 'none';
        }
        if (hoveredSlotKeyRef.current) {
          hoveredSlotKeyRef.current = null;
          scheduleRender();
        }
      }
      return;
    }

    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };

    const camera = cameraRef.current;

    if (dragModeRef.current === 'pan') {
      camera.panX += dx;
      camera.panY += dy;
    } else {
      // Horizontal drag rotates Yaw (Kanan / Kiri 360°)
      camera.yaw = (camera.yaw + dx * 0.4 + 360) % 360;

      // Vertical drag rotates Pitch (Atas / Bawah), clamped 15° to 88°
      camera.pitch = Math.max(15, Math.min(88, camera.pitch + dy * 0.35));

      // Perbarui teks badge kamera langsung di DOM tanpa memicu React re-render tiap pixel drag
      if (yawTextRef.current) {
        yawTextRef.current.textContent = `${Math.round(camera.yaw)}°`;
      }
      if (pitchTextRef.current) {
        pitchTextRef.current.textContent = `${Math.round(camera.pitch)}°`;
      }
    }

    scheduleRender();
  };

  const handlePointerUp = (e) => {
    const wasDragging = isDraggingRef.current;
    isDraggingRef.current = false;

    if (wasDragging) {
      const camera = cameraRef.current;
      setCameraState({
        yaw: Math.round(camera.yaw),
        pitch: Math.round(camera.pitch),
      });
      scheduleRender();
    }

    if (wasDragging && pointerDownStartRef.current.onCanvas && e.button === 0) {
      const moveDist = Math.hypot(
        e.clientX - pointerDownStartRef.current.x,
        e.clientY - pointerDownStartRef.current.y
      );
      if (moveDist < 5) {
        const hit = findInteractiveTargetAtPoint(e.clientX, e.clientY);
        if (hit?.kind === 'rack') {
          selectWholeRack(hit.rack);
        } else if (hit?.kind === 'slot') {
          setSelectedRack(null);
          setRackInventory(null);
          setRackInventoryError('');
          setCopiedSlotCode(false);
          if (onInspectLocation) {
            onInspectLocation(hit.slot.addressCode);
            setSelectedSlot(null);
          } else {
            setSelectedSlot(hit.slot);
          }
        } else {
          setCopiedSlotCode(false);
          setSelectedSlot(null);
          setSelectedRack(null);
          setRackInventory(null);
          setRackInventoryError('');
        }
      }
    }

    if (canvasRef.current) {
      const hovered = findInteractiveTargetAtPoint(e.clientX, e.clientY);
      canvasRef.current.style.cursor = hovered ? 'pointer' : 'grab';
    }
  };

  const handleCopySlotAddress = useCallback((code) => {
    if (!code) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedSlotCode(true);
    setTimeout(() => setCopiedSlotCode(false), 1800);
  }, []);

  // Native non-passive wheel listener untuk zoom 3D yang mulus tanpa peringatan passive listener
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const handleNativeWheel = (e) => {
      e.preventDefault();
      const camera = cameraRef.current;
      const zoomFactor = e.deltaY > 0 ? 1.08 : 0.92;
      const minDistance = Math.max(whW, whL) * 0.25;
      const maxDistance = Math.max(whW, whL) * 3.5;
      camera.distance = Math.max(minDistance, Math.min(maxDistance, camera.distance * zoomFactor));
      scheduleRender();
    };

    container.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleNativeWheel);
  }, [whW, whL, scheduleRender]);

  // WASD camera movement (maju, mundur, kiri, kanan relative to camera yaw, with smooth inertia)
  useEffect(() => {
    const pressedKeys = new Set();
    let rafId = null;
    let lastTime = 0;
    let velF = 0;
    let velR = 0;

    const isTypingTarget = (target) => {
      if (!target) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const tick = (now) => {
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
      lastTime = now;

      let targetF = 0;
      let targetR = 0;
      if (pressedKeys.has('KeyW')) targetF += 1;
      if (pressedKeys.has('KeyS')) targetF -= 1;
      if (pressedKeys.has('KeyD')) targetR += 1;
      if (pressedKeys.has('KeyA')) targetR -= 1;

      if (targetF !== 0 && targetR !== 0) {
        const inv = 1 / Math.SQRT2;
        targetF *= inv;
        targetR *= inv;
      }

      const accel = 1 - Math.exp(-14 * dt);
      velF += (targetF - velF) * accel;
      velR += (targetR - velR) * accel;

      if (pressedKeys.size === 0 && Math.abs(velF) < 0.005 && Math.abs(velR) < 0.005) {
        velF = 0;
        velR = 0;
        rafId = null;
        return;
      }

      const camera = cameraRef.current;
      const speed = Math.max(8000, camera.distance * 0.75) * dt;
      const nf = velF * speed;
      const nr = velR * speed;
      const radYaw = (-camera.yaw * Math.PI) / 180;
      const cosY = Math.cos(radYaw);
      const sinY = Math.sin(radYaw);

      camera.targetX += nf * sinY + nr * cosY;
      camera.targetY += -nf * cosY + nr * sinY;

      if (renderSceneRef.current) {
        renderSceneRef.current();
      } else {
        scheduleRender();
      }

      rafId = requestAnimationFrame(tick);
    };

    const handleKeyDown = (e) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
        if (!pressedKeys.has(e.code)) {
          pressedKeys.add(e.code);
          if (!rafId) {
            lastTime = 0;
            rafId = requestAnimationFrame(tick);
          }
        }
      }
    };

    const handleKeyUp = (e) => {
      pressedKeys.delete(e.code);
    };

    const handleBlur = () => {
      pressedKeys.clear();
      velF = 0;
      velR = 0;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [scheduleRender]);

  // Quick Preset Handlers
  const handleSetPreset = (yaw, pitch) => {
    cameraRef.current.yaw = yaw;
    cameraRef.current.pitch = Math.max(15, Math.min(88, pitch));
    setCameraState({ yaw: Math.round(yaw), pitch: Math.round(cameraRef.current.pitch) });
    scheduleRender();
  };

  const handleResetView = useCallback(() => {
    cameraRef.current.yaw = 42;
    cameraRef.current.pitch = 36;
    cameraRef.current.panX = 0;
    cameraRef.current.panY = 30;
    cameraRef.current.targetX = whW / 2;
    cameraRef.current.targetY = whL / 2;
    cameraRef.current.targetZ = whH * 0.25;
    cameraRef.current.distance = initialDist;
    setCameraState({ yaw: 42, pitch: 36 });
    scheduleRender();
  }, [initialDist, whW, whL, whH, scheduleRender]);

  const handleFocusEntity = useCallback((item) => {
    if (!item) return;
    const rot = Number(item.rotation) || 0;
    const isRot = rot === 90 || rot === 270;
    const rawLen = Number(item.length_mm) || (item.width_mm && !item.depth_mm ? Number(item.width_mm) : 2400);
    const rawDep = Number(item.depth_mm) || (item.width_mm && item.depth_mm ? Number(item.depth_mm) : 1000);
    const rw = isRot ? rawDep : rawLen;
    const rl = isRot ? rawLen : rawDep;
    const levelCount = Math.max(Number(item.level_count) || 3, 1);
    const rackH = Number(item.height_mm) || levelCount * 1300 + 100;

    const camera = cameraRef.current;
    camera.targetX = (Number(item.x_mm) || 0) + rw / 2;
    camera.targetY = (Number(item.y_mm) || 0) + rl / 2;
    camera.targetZ = rackH * 0.45;
    camera.panX = -110;
    camera.panY = 20;
    scheduleRender();
  }, [scheduleRender]);

  const handleZoom = useCallback((inOut) => {
    const factor = inOut === 'in' ? 0.85 : 1.15;
    cameraRef.current.distance = Math.max(
      Math.max(whW, whL) * 0.25,
      Math.min(Math.max(whW, whL) * 3.5, cameraRef.current.distance * factor)
    );
    scheduleRender();
  }, [whW, whL, scheduleRender]);

  const handleOrbitStep = useCallback((axis, delta) => {
    const camera = cameraRef.current;
    if (axis === 'yaw') {
      camera.yaw = (camera.yaw + delta + 360) % 360;
    } else if (axis === 'pitch') {
      camera.pitch = Math.max(15, Math.min(88, camera.pitch + delta));
    }
    const nextYaw = Math.round(camera.yaw);
    const nextPitch = Math.round(camera.pitch);
    if (yawTextRef.current) yawTextRef.current.textContent = `${nextYaw}°`;
    if (pitchTextRef.current) pitchTextRef.current.textContent = `${nextPitch}°`;
    setCameraState({ yaw: nextYaw, pitch: nextPitch });
    scheduleRender();
  }, [scheduleRender]);

  const handlePanBy = useCallback((dx, dy) => {
    cameraRef.current.panX += dx;
    cameraRef.current.panY += dy;
    scheduleRender();
  }, [scheduleRender]);

  const stepCameraSmooth = useCallback(({ dx = 0, dy = 0, dYaw = 0, dPitch = 0, commitState = false } = {}) => {
    const camera = cameraRef.current;
    if (dx !== 0) camera.panX += dx;
    if (dy !== 0) camera.panY += dy;
    if (dYaw !== 0) camera.yaw = (camera.yaw + dYaw + 360) % 360;
    if (dPitch !== 0) camera.pitch = Math.max(15, Math.min(88, camera.pitch + dPitch));

    const nextYaw = Math.round(camera.yaw);
    const nextPitch = Math.round(camera.pitch);
    if (yawTextRef.current) yawTextRef.current.textContent = `${nextYaw}°`;
    if (pitchTextRef.current) pitchTextRef.current.textContent = `${nextPitch}°`;

    if (dx !== 0 || dy !== 0 || dYaw !== 0 || dPitch !== 0) {
      renderScene();
    }
    if (commitState) {
      setCameraState({ yaw: nextYaw, pitch: nextPitch });
    }
  }, [renderScene]);

  useEffect(() => {
    if (onZoomChange) {
      onZoomChange(Math.round((cameraState.zoom || 1) * 100));
    }
  }, [cameraState.zoom, onZoomChange]);

  useEffect(() => {
    if (!apiRef) return undefined;
    apiRef.current = {
      zoom: handleZoom,
      resetView: handleResetView,
      panBy: handlePanBy,
      orbitStep: handleOrbitStep,
      stepCameraSmooth,
      focusEntity: handleFocusEntity,
    };
    return () => {
      if (apiRef.current) apiRef.current = null;
    };
  }, [apiRef, handleZoom, handleResetView, handlePanBy, handleOrbitStep, stepCameraSmooth, handleFocusEntity]);

  return (
    <div
      className="warehouse-3d-wrapper"
      ref={containerRef}
      onMouseDown={handlePointerDown}
      onMouseMove={handlePointerMove}
      onMouseUp={handlePointerUp}
      onMouseLeave={(e) => {
        if (hoverTooltipRef.current) hoverTooltipRef.current.style.display = 'none';
        if (hoveredSlotKeyRef.current) {
          hoveredSlotKeyRef.current = null;
          scheduleRender();
        }
        handlePointerUp(e);
      }}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        cursor: isDraggingRef.current ? 'grabbing' : 'grab',
        userSelect: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />

      {/* Hover Compartment Address Indicator */}
      <div
        ref={hoverTooltipRef}
        style={{
          display: 'none',
          position: 'absolute',
          top: 0,
          left: 0,
          pointerEvents: 'none',
          zIndex: 30,
          padding: '4px 10px',
          borderRadius: '6px',
          background: 'rgba(25, 29, 23, 0.9)',
          color: '#f8f9f5',
          fontSize: '12px',
          fontWeight: 700,
          letterSpacing: '0.03em',
          boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
          whiteSpace: 'nowrap',
        }}
      />

      {/* Floating 3D HUD & Controls */}
      <div className="hud-3d-top-bar">
        {/* Camera Info Badge */}
        <div className="hud-3d-badge" style={{ marginLeft: 'auto' }}>
          <span>Rotasi Kiri-Kanan: <strong ref={yawTextRef}>{cameraState.yaw}°</strong></span>
          <span style={{ margin: '0 6px', opacity: 0.4 }}>|</span>
          <span>Kemiringan Atas: <strong ref={pitchTextRef}>{cameraState.pitch}°</strong></span>
        </div>
      </div>

      {/* Floating Slot Address Inspector Card (Muncul saat slot 3D diklik) */}
      {selectedSlot && (
        <div
          className="hud-3d-slot-card"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="hud-3d-slot-header">
            <div>
              <div className="hud-3d-slot-eyebrow">Alamat Slot Rak</div>
              <div className="hud-3d-slot-code">{selectedSlot.addressCode}</div>
            </div>
            <button
              type="button"
              className="hud-3d-slot-close"
              onClick={() => setSelectedSlot(null)}
              title="Tutup Info Slot"
            >
              ✕
            </button>
          </div>

          <div className="hud-3d-slot-grid">
            <div className="hud-3d-slot-meta">
              <span>Rak</span>
              <strong>{selectedSlot.rackCode}</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Bay / Kolom</span>
              <strong>Bay {selectedSlot.bayNumber}</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Level</span>
              <strong>Level {selectedSlot.levelNumber}</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Posisi</span>
              <strong>Slot #{selectedSlot.positionNumber}</strong>
            </div>
          </div>

          <div className="hud-3d-qr-strip">
            <LayoutQrCode code={selectedSlot.addressCode} size={68} />
            <div className="hud-3d-qr-info">
              <div className="hud-3d-qr-label">QR Code Slot</div>
              <div className="hud-3d-qr-sub">{selectedSlot.addressCode}</div>
              <button
                type="button"
                className="hud-3d-qr-download-btn"
                onClick={() =>
                  downloadQrLabelPng({
                    code: selectedSlot.addressCode,
                    eyebrow: 'QR CODE SLOT RAK',
                    sublabel: `Rak ${selectedSlot.rackCode} • Kolom ${selectedSlot.bayNumber} • Level ${selectedSlot.levelNumber} • Slot #${selectedSlot.positionNumber}`,
                  })
                }
              >
                Unduh QR Slot
              </button>
            </div>
          </div>

          <div className="hud-3d-slot-footer">
            <span className="hud-3d-slot-dims">
              {selectedSlot.aisleCode ? `Lorong ${selectedSlot.aisleCode} • ` : ''}
              {selectedSlot.zoneName ? `${selectedSlot.zoneName} • ` : ''}
              {selectedSlot.widthCm} × {selectedSlot.depthCm} × {selectedSlot.heightCm} cm
            </span>
            <div className="hud-3d-slot-actions">
              <button
                type="button"
                className="hud-3d-slot-rack-btn"
                onClick={() => {
                  const key = `rack:${selectedSlot.rackId ?? selectedSlot.rackCode}`;
                  const meta = rackMetaMapRef.current.get(key) || {
                    key,
                    id: selectedSlot.rackId ?? null,
                    rackCode: selectedSlot.rackCode,
                    aisleCode: selectedSlot.aisleCode || '',
                    zoneName: selectedSlot.zoneName || '',
                    bayCount: 1,
                    levelCount: 1,
                    isVertical: false,
                  };
                  selectWholeRack(meta);
                }}
              >
                Lihat Barang Rak
              </button>
              <button
                type="button"
                className="hud-3d-slot-copy"
                onClick={() => handleCopySlotAddress(selectedSlot.addressCode)}
              >
                {copiedSlotCode ? '✓ Tersalin' : 'Salin Alamat'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Whole-Rack Inventory Card (Muncul saat keseluruhan rak / badge rak diklik) */}
      {selectedRack && !selectedSlot && (
        <div
          className="hud-3d-rack-card"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="hud-3d-slot-header">
            <div>
              <div className="hud-3d-slot-eyebrow">Data Barang Keseluruhan Rak</div>
              <div className="hud-3d-rack-title-row">
                <span className="hud-3d-slot-code">Rak {selectedRack.rackCode}</span>
                <span className="hud-3d-rack-orient-pill">
                  {selectedRack.isVertical ? 'Vertikal' : 'Horizontal'}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="hud-3d-slot-close"
              onClick={() => {
                setSelectedRack(null);
                setRackInventory(null);
                setRackInventoryError('');
              }}
              title="Tutup Data Barang Rak"
            >
              ✕
            </button>
          </div>

          <div className="hud-3d-qr-strip">
            <LayoutQrCode code={selectedRack.rackCode} size={64} />
            <div className="hud-3d-qr-info">
              <div className="hud-3d-qr-label">QR Code Rak</div>
              <div className="hud-3d-qr-sub">Kode Rak: {selectedRack.rackCode}</div>
              <button
                type="button"
                className="hud-3d-qr-download-btn"
                onClick={() =>
                  downloadQrLabelPng({
                    code: selectedRack.rackCode,
                    eyebrow: 'QR CODE RAK GUDANG',
                    sublabel: `Rak ${selectedRack.rackCode} • ${selectedRack.bayCount} Kolom × ${selectedRack.levelCount} Level`,
                  })
                }
              >
                Unduh QR Rak
              </button>
            </div>
          </div>

          <div className="hud-3d-rack-stats">
            <div className="hud-3d-slot-meta">
              <span>Jenis Barang</span>
              <strong>{loadingRackInventory ? '...' : `${rackInventory?.total_items ?? 0} SKU`}</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Total Stok</span>
              <strong>{loadingRackInventory ? '...' : `${rackInventory?.total_units ?? 0} unit`}</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Struktur Rak</span>
              <strong>{selectedRack.bayCount} Bay / {selectedRack.levelCount} Lvl</strong>
            </div>
            <div className="hud-3d-slot-meta">
              <span>Total Slot</span>
              <strong>{(selectedRack.bayCount || 0) * (selectedRack.levelCount || 0) * (selectedRack.positionsPerBay || 1)} Slot</strong>
            </div>
          </div>

          <div className="hud-3d-rack-body">
            {loadingRackInventory ? (
              <div className="hud-3d-rack-state">Memuat data barang pada Rak {selectedRack.rackCode}...</div>
            ) : rackInventoryError ? (
              <div className="hud-3d-rack-state is-error">
                <span>{rackInventoryError}</span>
                <button
                  type="button"
                  className="hud-3d-slot-copy"
                  onClick={() => loadRackInventory(selectedRack)}
                >
                  Coba Lagi
                </button>
              </div>
            ) : !rackInventory?.items || rackInventory.items.length === 0 ? (
              <div className="hud-3d-rack-state">
                Belum ada barang yang tercatat di Rak {selectedRack.rackCode}.
              </div>
            ) : (
              <div className="hud-3d-rack-items-list">
                {rackInventory.items.map((item, idx) => (
                  <div key={`${item.product_id || item.sku}-${item.slot_code || idx}`} className="hud-3d-rack-item">
                    <div className="hud-3d-rack-item-main">
                      <div className="hud-3d-rack-item-name">{item.name}</div>
                      <div className="hud-3d-rack-item-meta">
                        {item.sku ? (
                          <span className="hud-3d-rack-sku">║▌║ {item.sku}</span>
                        ) : null}
                        {item.slot_code ? (
                          <span className="hud-3d-rack-slot-tag">{item.slot_code}</span>
                        ) : null}
                        {item.category_name ? (
                          <span className="hud-3d-rack-cat">{item.category_name}</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="hud-3d-rack-qty-pill">
                      <strong>{item.stock_quantity}</strong>
                      <span>{item.unit || 'pcs'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="hud-3d-slot-footer">
            <span className="hud-3d-slot-dims">
              {selectedRack.aisleCode ? `Lorong ${selectedRack.aisleCode} • ` : ''}
              {selectedRack.zoneName ? `${selectedRack.zoneName} • ` : ''}
              Klik slot / kardus untuk detail slot
            </span>
            <button
              type="button"
              className="hud-3d-slot-copy"
              onClick={() => loadRackInventory(selectedRack)}
              disabled={loadingRackInventory}
            >
              {loadingRackInventory ? 'Memuat...' : 'Muat Ulang'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

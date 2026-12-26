import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  LAYOUT_API_BASE_URL as API_BASE_URL,
  getLayoutAuthToken as getAuthToken,
} from '../utils/layoutApi.js';
import LayoutQrCode from './LayoutQrCode.jsx';
import { downloadQrLabelPng } from '../utils/qrLabel.js';

const SCALE = 0.001; // mm -> meters

const COLORS = {
  sky: 0xf4f6f0,
  floor: 0xe5e9df,
  floorBorder: 0x1e293b,
  wallOutline: 0x94a3b8,
  gridMatrix: 0x64748b,
  gridMinor: 0x9ca894,
  gridMajor: 0x526049,
  slotGrid: 0x7c3aed,
  rackSlotFloor: 0xa78bfa,
  upright: 0x1d4ed8,
  footPlate: 0x2563eb,
  beam: 0xea580c,
  pallet: 0x0284c7,
  boxOccupied: 0xd4a373,
  boxTape: 0xfde68a,
  boxEmpty: 0xd4a373,
  boxSelected: 0x4ade80,
  boxSelectedEdge: 0x166534,
  boxHover: 0x38bdf8,
  aislePerson: 0x449e8a,
  aislePersonBorder: 0x047857,
  aisleForklift: 0xfacc15,
  aisleForkliftBorder: 0xca8a04,
  dockBlue: 0x2563eb,
  dockBorder: 0x1d4ed8,
  doorFrame: 0x334155,
  doorEntry: 0x449e8a,
  doorExit: 0xdc2626,
  doorBoth: 0x3b82f6,
  doorGlass: 0x7dd3fc,
  route: 0x16a34a,
};

const pad2 = (n) => String(Math.max(1, Number(n) || 1)).padStart(2, '0');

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

function formatSlotAddress(rack, bayNumber, levelNumber, positionNumber) {
  const rackCode = String(rack?.rack_code || rack?.code || `R-${rack?.id ?? '01'}`).trim().toUpperCase();
  const aisleList = Array.isArray(rack?.aisle_access) ? rack.aisle_access : [];
  const primaryAisle = aisleList.find((a) => a.is_primary) || aisleList[0];
  const aisleCode = String(primaryAisle?.aisle_code || rack?.aisle_code || '').trim().toUpperCase();
  const slotSegment = `B${pad2(bayNumber)}-L${pad2(levelNumber)}-P${pad2(positionNumber)}`;
  const numericSegment = `${pad2(bayNumber)}-${pad2(levelNumber)}-${pad2(positionNumber)}`;
  return {
    addressCode: aisleCode ? `${aisleCode}-${rackCode}-${slotSegment}` : `${rackCode}-${slotSegment}`,
    baseSlotCode: `${rackCode}-${slotSegment}`,
    numericSlotSuffix: `${rackCode}-${numericSegment}`,
    rackCode,
    aisleCode,
  };
}

function computeRackGeometryMeta(rack, slotConfig) {
  const rx = Number(rack.x_mm) || 0;
  const ry = Number(rack.y_mm) || 0;
  const rot = ((Number(rack.rotation) || 0) % 360 + 360) % 360;
  const isRot = rot === 90 || rot === 270;

  const rawLen = Number(rack.length_mm) || (rack.width_mm && !rack.depth_mm ? Number(rack.width_mm) : 2400);
  const rawDep = Number(rack.depth_mm) || (rack.width_mm && rack.depth_mm ? Number(rack.width_mm) : 1000);

  const rw = isRot ? rawDep : rawLen;
  const rl = isRot ? rawLen : rawDep;
  const isVertical = Boolean(rack.slot_rotated || isRot || rl > rw);

  const cfgLen = Number(slotConfig?.lengthMm || slotConfig?.slot_width_mm) || 1000;
  const cfgDep = Number(slotConfig?.depthMm || slotConfig?.slot_depth_mm) || 500;
  const slotBaySpan = Number(rack.slot_width_mm) || cfgLen;
  const slotDepthSpan = Number(rack.slot_depth_mm) || cfgDep;

  const levelCount = Math.max(Number(rack.level_count || rack.levels_count || rack.levels?.length) || 3, 1);
  const rackH = Number(rack.height_mm) || levelCount * 1300 + 100;

  const longDim = isVertical ? rl : rw;
  const shortDim = isVertical ? rw : rl;
  const explicitBays = Number(rack.bay_count || rack.bays_count || rack.bays?.length);
  const bayCount = explicitBays > 0 ? explicitBays : Math.max(1, Math.round(longDim / slotBaySpan));

  const isMerged = Boolean(rack.merge_slots);
  const hasExplicitDepthUnit = Number(rack.slot_depth_mm) > 0 || rack.merge_slots !== undefined;
  const depthCount = isMerged
    ? 1
    : hasExplicitDepthUnit
      ? Math.max(1, Math.round(shortDim / Math.max(100, slotDepthSpan)))
      : 1;

  const stepAlong = longDim / Math.max(bayCount, 1);
  const explicitPos = Number(rack.positions_per_bay || rack.slots_per_bay);
  const boxesPerBay = isMerged
    ? 1
    : explicitPos > 0 && !hasExplicitDepthUnit
      ? explicitPos
      : stepAlong >= 1800
        ? 2
        : 1;

  const bottomOffset = 40;
  const usableH = Math.max(rackH - bottomOffset - 80, levelCount * 700);
  const lvlStep = usableH / levelCount;
  const beamThick = Math.max(70, Math.min(110, rackH / (levelCount * 8)));

  return {
    rx,
    ry,
    rw,
    rl,
    rackH,
    isVertical,
    bayCount,
    levelCount,
    depthCount,
    boxesPerBay,
    totalPositions: boxesPerBay * depthCount,
    slotBaySpan,
    slotDepthSpan,
    isMerged,
    bottomOffset,
    lvlStep,
    beamThick,
  };
}

function getAisleTypeAndStyle(aisle) {
  const name = String(aisle.name || '').toLowerCase();
  const code = String(aisle.aisle_code || '').toLowerCase();
  const type = String(aisle.type || aisle.aisle_type || '').toLowerCase();
  const dir = String(aisle.direction || '').toLowerCase();

  const isBoth =
    type === 'both' ||
    type === 'shared' ||
    dir === 'both' ||
    dir === 'shared' ||
    Boolean(aisle.is_both) ||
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
      borderColor: COLORS.aislePersonBorder,
      label: aisle.aisle_code ? `${aisle.aisle_code} • Bersama [${orientBadge}]` : `Bersama [${orientBadge}]`,
    };
  }

  const isForklift =
    type === 'forklift' ||
    dir === 'forklift' ||
    name.includes('forklift') ||
    code.includes('fk') ||
    code.includes('forklift');

  if (isForklift) {
    return {
      category: 'forklift',
      borderColor: COLORS.aisleForkliftBorder,
      label: aisle.aisle_code ? `${aisle.aisle_code} • Forklift [${orientBadge}]` : `Forklift [${orientBadge}]`,
    };
  }

  return {
    category: 'person',
    borderColor: COLORS.aislePersonBorder,
    label: aisle.aisle_code ? `${aisle.aisle_code} • Pejalan [${orientBadge}]` : `Pejalan [${orientBadge}]`,
  };
}

function createDiagonalStripeTexture(baseColor, stripeColor) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = stripeColor;
  ctx.lineWidth = 22;
  for (let offset = -size; offset <= size * 2; offset += 64) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + size, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBadgeSprite(text, bgColor = '#1e293b', borderColor = null, textColor = '#ffffff', fontSize = 26) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `700 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const padX = 18;
  const padY = 10;
  const w = Math.max(64, Math.ceil(metrics.width + padX * 2));
  const h = Math.ceil(fontSize + padY * 2);
  canvas.width = w;
  canvas.height = h;

  ctx.font = font;
  const r = 10;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, r);
  ctx.fill();

  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  const aspect = w / h;
  const worldH = 0.62;
  sprite.scale.set(worldH * aspect, worldH, 1);
  return sprite;
}

function disposeObjectTree(root) {
  if (!root) return;
  while (root.children.length > 0) {
    const child = root.children.pop();
    disposeObjectTree(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (m.map && !m.userData?.sharedTexture) m.map.dispose();
        m.dispose();
      });
    }
  }
}

export default function Warehouse3DThreeCanvas({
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
  onInspectLocation = null,
  onInspectRack = null,
  onZoomChange = null,
}) {
  const containerRef = useRef(null);
  const hoverTooltipRef = useRef(null);
  const yawTextRef = useRef(null);
  const pitchTextRef = useRef(null);

  const rendererRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const sceneGroupRef = useRef(null);
  const highlightGroupRef = useRef(null);
  const sharedTexturesRef = useRef(null);

  const occupiedMeshRef = useRef(null);
  const occupiedMetaRef = useRef([]);
  const emptyMeshRef = useRef(null);
  const emptyMetaRef = useRef([]);
  const allSlotsByKeyRef = useRef(new Map());
  const allSlotsListRef = useRef([]);

  const rackUprightMeshRef = useRef(null);
  const rackUprightMetaRef = useRef([]);
  const rackBadgeSpritesRef = useRef([]);
  const rackGeomMapRef = useRef(new Map());
  const rackMetaMapRef = useRef(new Map());

  const hoverBoxMeshRef = useRef(null);
  const hoveredSlotKeyRef = useRef(null);
  const isDraggingRef = useRef(false);
  const needsRenderRef = useRef(true);
  const rafIdRef = useRef(0);
  const lastZoomEmitRef = useRef(0);
  const sorotStateRef = useRef(null);
  const sorotMeshesRef = useRef([]);

  // Fallback inspector states (used only when parent does not provide onInspectLocation / onInspectRack)
  const rackFetchAbortRef = useRef(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [copiedSlotCode, setCopiedSlotCode] = useState(false);
  const [selectedRack, setSelectedRack] = useState(null);
  const [rackInventory, setRackInventory] = useState(null);
  const [loadingRackInventory, setLoadingRackInventory] = useState(false);
  const [rackInventoryError, setRackInventoryError] = useState('');

  const whW = (Number(snapshot?.warehouse?.width_mm) || 50000) * SCALE;
  const whD = (Number(snapshot?.warehouse?.length_mm) || 80000) * SCALE;
  const whH = (Number(snapshot?.warehouse?.height_mm) || 8000) * SCALE;

  const requestRender = useCallback(() => {
    needsRenderRef.current = true;
  }, []);

  // Pre-index occupied_slots into O(1) Sets (strictly rack-scoped — never bare 01-01-01!)
  const occupiedIndex = useMemo(() => {
    const exactCodes = new Set();
    const rackOnlyCodes = new Set();
    const coordKeys = new Set();

    const knownAisles = new Set();
    if (Array.isArray(snapshot?.aisles)) {
      for (const a of snapshot.aisles) {
        const c = String(a?.aisle_code || '').trim().toUpperCase();
        if (c) knownAisles.add(c);
      }
    }
    if (Array.isArray(snapshot?.racks)) {
      for (const r of snapshot.racks) {
        const ac = String(r?.aisle_code || '').trim().toUpperCase();
        if (ac) knownAisles.add(ac);
        if (Array.isArray(r?.aisle_access)) {
          for (const aa of r.aisle_access) {
            const c = String(aa?.aisle_code || '').trim().toUpperCase();
            if (c) knownAisles.add(c);
          }
        }
      }
    }

    const list = Array.isArray(snapshot?.occupied_slots) ? snapshot.occupied_slots : [];
    const slotSegmentRe = /-(?:B(\d+)-L(\d+)-P(\d+)|(\d{2})-(\d{2})-(\d{2}))$/i;

    const addCodeVariants = (raw) => {
      exactCodes.add(raw);
      for (const aisle of knownAisles) {
        const prefix = `${aisle}-`;
        if (raw.startsWith(prefix) && raw.length > prefix.length) {
          exactCodes.add(raw.slice(prefix.length));
        }
      }
    };

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const sCode = String(s.location_code || s.address_code || s.code || s.slot_code || '').trim().toUpperCase();
      if (sCode) {
        addCodeVariants(sCode);
        const match = sCode.match(slotSegmentRe);
        if (match) {
          const b = pad2(match[1] || match[4]);
          const l = pad2(match[2] || match[5]);
          const p = pad2(match[3] || match[6]);
          const head = sCode.slice(0, match.index);
          if (head) {
            addCodeVariants(`${head}-B${b}-L${l}-P${p}`);
            addCodeVariants(`${head}-${b}-${l}-${p}`);
          }
        } else if (!s.bay_number && !s.level_number && !s.position_number) {
          rackOnlyCodes.add(sCode);
        }
      }
      if (s.rack_id !== undefined && s.rack_id !== null && s.bay_number && s.level_number && s.position_number) {
        coordKeys.add(`${s.rack_id}:${Number(s.bay_number)}:${Number(s.level_number)}:${Number(s.position_number)}`);
      }
    }
    return { exactCodes, rackOnlyCodes, coordKeys, hasAny: list.length > 0 };
  }, [snapshot?.occupied_slots, snapshot?.aisles, snapshot?.racks]);

  // Pre-index highlighted slot codes (from Inventory product selection / search / inspector)
  const highlightedSlotMatchers = useMemo(() => {
    const arr = [];
    if (inspectedLocationCode) arr.push(String(inspectedLocationCode).trim().toUpperCase());
    if (sorotHighlight?.slotCode) arr.push(String(sorotHighlight.slotCode).trim().toUpperCase());
    if (sorotHighlight?.code) arr.push(String(sorotHighlight.code).trim().toUpperCase());
    if (highlightedSlotCodes) {
      const iter = Array.isArray(highlightedSlotCodes) ? highlightedSlotCodes : Array.from(highlightedSlotCodes);
      for (const c of iter) {
        if (c) arr.push(String(c).trim().toUpperCase());
      }
    }
    if (arr.length === 0) return null;
    return { exact: new Set(arr), list: arr };
  }, [inspectedLocationCode, sorotHighlight, highlightedSlotCodes]);

  const loadRackInventory = useCallback(
    async (rackMeta) => {
      if (!rackMeta) return;
      if (rackFetchAbortRef.current) rackFetchAbortRef.current.abort();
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

        const fallbackRes = await fetch(`${API_BASE_URL}/products?inventory_only=1`, {
          headers,
          signal: controller.signal,
        });
        if (!fallbackRes.ok) throw new Error(`Gagal memuat data barang rak (${response.status})`);
        const fallbackJson = await fallbackRes.json();
        const rawProducts = Array.isArray(fallbackJson?.data)
          ? fallbackJson.data
          : Array.isArray(fallbackJson)
            ? fallbackJson
            : [];
        const matched = rawProducts
          .filter(
            (p) =>
              matchesRackCodeFilter(p.zone_location || '', rackCode) ||
              matchesRackCodeFilter(p.location_code || '', rackCode)
          )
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
          }));

        setRackInventory({
          rack: { id: numericId || null, warehouse_id: snapshot?.warehouse?.id || null, rack_code: rackCode },
          total_items: matched.length,
          total_units: matched.reduce((sum, item) => sum + (Number(item.stock_quantity) || 0), 0),
          items: matched,
        });
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setRackInventoryError(err?.message || 'Gagal memuat data barang pada rak ini.');
        setRackInventory(null);
      } finally {
        if (!controller.signal.aborted) setLoadingRackInventory(false);
      }
    },
    [snapshot?.warehouse?.id]
  );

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

  const handleCopySlotAddress = useCallback((code) => {
    if (!code) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedSlotCode(true);
    setTimeout(() => setCopiedSlotCode(false), 1800);
  }, []);

  const updateCameraHud = useCallback((camera, controls) => {
    if (!camera || !controls) return;
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    const yawDeg = Math.round(((THREE.MathUtils.radToDeg(sph.theta) % 360) + 360) % 360);
    const pitchDeg = Math.round(Math.max(15, Math.min(88, 90 - THREE.MathUtils.radToDeg(sph.phi))));
    if (yawTextRef.current) yawTextRef.current.textContent = `${yawDeg}°`;
    if (pitchTextRef.current) pitchTextRef.current.textContent = `${pitchDeg}°`;
  }, []);

  // 1. Initialize Three.js Renderer, Scene, Camera, Controls, Hover Mesh & WASD once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(COLORS.sky, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.sky);
    sceneRef.current = scene;

    // Balanced industrial lighting (no expensive real-time shadow maps)
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5be, 1.15);
    hemiLight.position.set(0, 60, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(45, 75, 55);
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xeef3e9, 0.4);
    fillLight.position.set(-40, 35, -35);
    scene.add(fillLight);

    // Cached diagonal stripe textures (created once, reused across rebuilds)
    sharedTexturesRef.current = {
      aisleBoth: createDiagonalStripeTexture('rgba(250, 204, 21, 0.92)', '#449e8a'),
      dock: createDiagonalStripeTexture('rgba(37, 99, 235, 0.85)', '#ffffff'),
    };

    const sceneGroup = new THREE.Group();
    scene.add(sceneGroup);
    sceneGroupRef.current = sceneGroup;

    const highlightGroup = new THREE.Group();
    scene.add(highlightGroup);
    highlightGroupRef.current = highlightGroup;

    // Dedicated lightweight hover highlight box (zero scene rebuild on hover!)
    const hoverGeo = new THREE.BoxGeometry(1, 1, 1);
    const hoverMat = new THREE.MeshBasicMaterial({
      color: COLORS.boxHover,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const hoverMesh = new THREE.Mesh(hoverGeo, hoverMat);
    const hoverEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(hoverGeo),
      new THREE.LineBasicMaterial({ color: 0x0284c7 })
    );
    hoverMesh.add(hoverEdges);
    hoverMesh.visible = false;
    hoverMesh.renderOrder = 50;
    scene.add(hoverMesh);
    hoverBoxMeshRef.current = hoverMesh;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.2, 800);
    const cx = whW / 2;
    const cz = whD / 2;
    const maxSpan = Math.max(whW, whD, 25);
    // Align initial camera angle to yaw=42°, pitch=36° matching Warehouse3DCanvas
    const initDist = maxSpan * 1.15;
    const initPhi = THREE.MathUtils.degToRad(90 - 36);
    const initTheta = THREE.MathUtils.degToRad(42);
    const initOffset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(initDist, initPhi, initTheta));
    camera.position.set(cx + initOffset.x, initOffset.y, cz + initOffset.z);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, whH * 0.2, cz);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // Strictly clamped pitch 15°..88° above floor (phi = 2°..75° from +Y)
    controls.minPolarAngle = THREE.MathUtils.degToRad(2);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(75);
    controls.minDistance = Math.max(4, maxSpan * 0.12);
    controls.maxDistance = Math.max(180, maxSpan * 3.5);
    controls.screenSpacePanning = false;
    controls.update();
    controlsRef.current = controls;
    updateCameraHud(camera, controls);

    controls.addEventListener('start', () => {
      isDraggingRef.current = true;
      if (hoverTooltipRef.current) hoverTooltipRef.current.style.display = 'none';
      if (hoverBoxMeshRef.current && hoverBoxMeshRef.current.visible) {
        hoverBoxMeshRef.current.visible = false;
        hoveredSlotKeyRef.current = null;
        needsRenderRef.current = true;
      }
    });

    controls.addEventListener('end', () => {
      isDraggingRef.current = false;
    });

    controls.addEventListener('change', () => {
      needsRenderRef.current = true;
      updateCameraHud(camera, controls);
      if (onZoomChange) {
        const now = performance.now();
        if (now - lastZoomEmitRef.current > 80) {
          lastZoomEmitRef.current = now;
          const dist = camera.position.distanceTo(controls.target);
          const refDist = Math.max(whW, whD, 25) * 1.15;
          const pct = Math.max(10, Math.min(400, Math.round((refDist / Math.max(1, dist)) * 100)));
          onZoomChange(pct);
        }
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(1, containerRef.current.clientWidth);
      const h = Math.max(1, containerRef.current.clientHeight);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
      needsRenderRef.current = true;
    });
    resizeObserver.observe(container);

    // WASD smooth movement with inertia (relative to camera yaw on XZ plane)
    const pressedKeys = new Set();
    let velF = 0;
    let velR = 0;
    let lastFrameTime = performance.now();
    const fwdVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const shiftVec = new THREE.Vector3();

    const isTypingTarget = (target) => {
      if (!target) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const handleKeyDown = (e) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
        pressedKeys.add(e.code);
        needsRenderRef.current = true;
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

    // On-demand render loop (zero GPU work when idle; handles WASD + Orbit damping + Sorot blink)
    const animate = (now) => {
      rafIdRef.current = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      let movedByWasd = false;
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

      if (pressedKeys.size > 0 || Math.abs(velF) > 0.004 || Math.abs(velR) > 0.004) {
        const accel = 1 - Math.exp(-14 * dt);
        velF += (targetF - velF) * accel;
        velR += (targetR - velR) * accel;

        if (pressedKeys.size === 0 && Math.abs(velF) < 0.004 && Math.abs(velR) < 0.004) {
          velF = 0;
          velR = 0;
        } else {
          const dist = camera.position.distanceTo(controls.target);
          const speed = Math.max(8, dist * 0.72) * dt;
          camera.getWorldDirection(fwdVec);
          fwdVec.y = 0;
          if (fwdVec.lengthSq() > 1e-6) fwdVec.normalize();
          rightVec.crossVectors(fwdVec, camera.up).normalize();

          shiftVec
            .set(0, 0, 0)
            .addScaledVector(fwdVec, velF * speed)
            .addScaledVector(rightVec, velR * speed);
          camera.position.add(shiftVec);
          controls.target.add(shiftVec);
          movedByWasd = true;
        }
      }

      // Sorot pulsing blink animation (auto-stops when durationMs expires)
      let sorotAnimating = false;
      const activeSorot = sorotStateRef.current;
      if (activeSorot && sorotMeshesRef.current.length > 0) {
        const elapsed = performance.now() - activeSorot.startedAt;
        if (elapsed < activeSorot.durationMs) {
          const fadeStart = Math.max(0, activeSorot.durationMs - 600);
          const rawFade = elapsed > fadeStart ? Math.max(0, 1 - (elapsed - fadeStart) / 600) : 1;
          const smoothFade = rawFade * rawFade * (3 - 2 * rawFade);
          const blink = (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed * 0.015))) * smoothFade;
          for (const entry of sorotMeshesRef.current) {
            if (entry.material) entry.material.opacity = entry.baseOpacity * blink;
          }
          sorotAnimating = true;
        } else {
          for (const entry of sorotMeshesRef.current) {
            if (entry.mesh) entry.mesh.visible = false;
          }
          sorotStateRef.current = null;
          needsRenderRef.current = true;
        }
      }

      const dampingMoved = controls.update();
      if (needsRenderRef.current || dampingMoved || movedByWasd || sorotAnimating) {
        renderer.render(scene, camera);
        needsRenderRef.current = false;
      }
    };
    rafIdRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafIdRef.current);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      resizeObserver.disconnect();
      if (rackFetchAbortRef.current) rackFetchAbortRef.current.abort();
      disposeObjectTree(sceneGroup);
      disposeObjectTree(highlightGroup);
      hoverGeo.dispose();
      hoverMat.dispose();
      hoverEdges.geometry.dispose();
      hoverEdges.material.dispose();
      if (sharedTexturesRef.current) {
        sharedTexturesRef.current.aisleBoth.dispose();
        sharedTexturesRef.current.dock.dispose();
        sharedTexturesRef.current = null;
      }
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      sceneGroupRef.current = null;
      highlightGroupRef.current = null;
      hoverBoxMeshRef.current = null;
    };
  }, []);

  const prevWhDimsRef = useRef({ whW, whD, whH });

  // Re-center camera automatically if warehouse dimensions change after initial mount
  useEffect(() => {
    const prev = prevWhDimsRef.current;
    if (prev.whW === whW && prev.whD === whD && prev.whH === whH) return;
    prevWhDimsRef.current = { whW, whD, whH };
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const cx = whW / 2;
    const cz = whD / 2;
    const maxSpan = Math.max(whW, whD, 25);
    const initDist = maxSpan * 1.15;
    const initPhi = THREE.MathUtils.degToRad(90 - 36);
    const initTheta = THREE.MathUtils.degToRad(42);
    const offset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(initDist, initPhi, initTheta));
    controls.minDistance = Math.max(4, maxSpan * 0.12);
    controls.maxDistance = Math.max(180, maxSpan * 3.5);
    controls.target.set(cx, whH * 0.2, cz);
    camera.position.set(cx + offset.x, offset.y, cz + offset.z);
    controls.update();
    updateCameraHud(camera, controls);
    requestRender();
  }, [whW, whD, whH, requestRender, updateCameraHud]);

  // 2. Rebuild Static & Instanced Scene Geometry ONLY when snapshot / layers / grids / route change
  useEffect(() => {
    const group = sceneGroupRef.current;
    const sharedTex = sharedTexturesRef.current;
    if (!group || !snapshot || !sharedTex) return;

    disposeObjectTree(group);
    occupiedMeshRef.current = null;
    occupiedMetaRef.current = [];
    emptyMeshRef.current = null;
    emptyMetaRef.current = [];
    allSlotsByKeyRef.current = new Map();
    allSlotsListRef.current = [];
    rackUprightMeshRef.current = null;
    rackUprightMetaRef.current = [];
    rackBadgeSpritesRef.current = [];
    rackGeomMapRef.current = new Map();
    rackMetaMapRef.current = new Map();
    hoveredSlotKeyRef.current = null;
    if (hoverBoxMeshRef.current) hoverBoxMeshRef.current.visible = false;

    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();

    // --- A. Floor Plane, Perimeter Border & Warehouse Wall Boundary Outlines ---
    const floorGeo = new THREE.PlaneGeometry(whW, whD);
    const floorMat = new THREE.MeshLambertMaterial({ color: COLORS.floor });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(whW / 2, 0, whD / 2);
    group.add(floorMesh);

    const borderPts = [
      new THREE.Vector3(0, 0.018, 0), new THREE.Vector3(whW, 0.018, 0),
      new THREE.Vector3(whW, 0.018, 0), new THREE.Vector3(whW, 0.018, whD),
      new THREE.Vector3(whW, 0.018, whD), new THREE.Vector3(0, 0.018, whD),
      new THREE.Vector3(0, 0.018, whD), new THREE.Vector3(0, 0.018, 0),
    ];
    group.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(borderPts),
        new THREE.LineBasicMaterial({ color: COLORS.floorBorder })
      )
    );

    // Warehouse Wall Boundary 3D Dashed Outlines
    const wallH = Math.min(whH, 4.5);
    const wallPts = [
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, wallH, 0),
      new THREE.Vector3(whW, 0, 0), new THREE.Vector3(whW, wallH, 0),
      new THREE.Vector3(whW, 0, whD), new THREE.Vector3(whW, wallH, whD),
      new THREE.Vector3(0, 0, whD), new THREE.Vector3(0, wallH, whD),
      new THREE.Vector3(0, wallH, 0), new THREE.Vector3(whW, wallH, 0),
      new THREE.Vector3(whW, wallH, 0), new THREE.Vector3(whW, wallH, whD),
      new THREE.Vector3(whW, wallH, whD), new THREE.Vector3(0, wallH, whD),
      new THREE.Vector3(0, wallH, whD), new THREE.Vector3(0, wallH, 0),
    ];
    const wallGeo = new THREE.BufferGeometry().setFromPoints(wallPts);
    const wallLines = new THREE.LineSegments(
      wallGeo,
      new THREE.LineDashedMaterial({ color: COLORS.wallOutline, dashSize: 0.45, gapSize: 0.35 })
    );
    wallLines.computeLineDistances();
    group.add(wallLines);

    // --- B. Floor Grids (Matriks 50cm, Meter 1m + Major 5m, Purple Slot Grid H/V) ---
    if (showGrid) {
      const pts = [];
      if (showGridVertical !== false) {
        for (let x = 0.5; x < whW; x += 0.5) pts.push(x, 0.008, 0, x, 0.008, whD);
      }
      if (showGridHorizontal !== false) {
        for (let z = 0.5; z < whD; z += 0.5) pts.push(0, 0.008, z, whW, 0.008, z);
      }
      if (pts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        group.add(
          new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: COLORS.gridMatrix, transparent: true, opacity: 0.35 })
          )
        );
      }
    }

    if (showMeterGrid) {
      const minorPts = [];
      const majorPts = [];
      if (showGridVertical !== false) {
        for (let x = 0; x <= whW + 0.001; x += 1) {
          if (Math.round(x) % 5 === 0) majorPts.push(x, 0.011, 0, x, 0.011, whD);
          else minorPts.push(x, 0.01, 0, x, 0.01, whD);
        }
      }
      if (showGridHorizontal !== false) {
        for (let z = 0; z <= whD + 0.001; z += 1) {
          if (Math.round(z) % 5 === 0) majorPts.push(0, 0.011, z, whW, 0.011, z);
          else minorPts.push(0, 0.01, z, whW, 0.01, z);
        }
      }
      if (minorPts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(minorPts, 3));
        group.add(
          new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: COLORS.gridMinor, transparent: true, opacity: 0.7 })
          )
        );
      }
      if (majorPts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(majorPts, 3));
        group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: COLORS.gridMajor })));
      }
    }

    if (showSlotGrid) {
      const isSlotVert = Boolean(showSlotVertical || slotRotated);
      const rawLen = Number(slotConfig?.lengthMm || slotConfig?.slot_width_mm) || 1000;
      const rawDep = Number(slotConfig?.depthMm || slotConfig?.slot_depth_mm) || 500;
      const sW = Math.max(0.25, (isSlotVert ? rawDep : rawLen) * SCALE);
      const sD = Math.max(0.25, (isSlotVert ? rawLen : rawDep) * SCALE);
      const pts = [];
      for (let x = sW; x < whW; x += sW) pts.push(x, 0.014, 0, x, 0.014, whD);
      for (let z = sD; z < whD; z += sD) pts.push(0, 0.014, z, whW, 0.014, z);
      if (pts.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        group.add(
          new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: COLORS.slotGrid, transparent: true, opacity: 0.4 })
          )
        );
      }
    }

    // --- C. Aisles (Pejalan Hijau, Forklift Kuning, Bersama Kuning-Garis-Hijau + Intersections) ---
    const rawAisles = Array.isArray(snapshot.aisles) ? snapshot.aisles : [];
    const aislesToRender = rawAisles.filter(
      (a) => !hiddenLayers.has('aisle') && !hiddenLayers.has('aisles') && !hiddenLayers.has(a.id)
    );

    const orderedAisles = [...aislesToRender].sort((a, b) => {
      const rank = (item) => {
        const cat = getAisleTypeAndStyle(item).category;
        return cat === 'person' ? 0 : cat === 'forklift' ? 1 : 2;
      };
      return rank(a) - rank(b);
    });

    const addFloorZoneMesh = (axMm, ayMm, awMm, alMm, yHeight, styleType, borderHex) => {
      const w = Math.max(0.05, awMm * SCALE);
      const d = Math.max(0.05, alMm * SCALE);
      const cx = axMm * SCALE + w / 2;
      const cz = ayMm * SCALE + d / 2;

      const geo = new THREE.PlaneGeometry(w, d);
      let mat;
      if (styleType === 'both' || styleType === 'dock') {
        const baseTex = styleType === 'dock' ? sharedTex.dock : sharedTex.aisleBoth;
        const tex = baseTex.clone();
        tex.needsUpdate = true;
        tex.repeat.set(Math.max(1, w / 1.4), Math.max(1, d / 1.4));
        mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: 0.92 });
      } else {
        const fillHex = styleType === 'forklift' ? COLORS.aisleForklift : COLORS.aislePerson;
        mat = new THREE.MeshLambertMaterial({ color: fillHex, transparent: true, opacity: 0.86 });
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cx, yHeight, cz);
      group.add(mesh);

      if (borderHex) {
        const bPts = [
          new THREE.Vector3(cx - w / 2, yHeight + 0.004, cz - d / 2),
          new THREE.Vector3(cx + w / 2, yHeight + 0.004, cz - d / 2),
          new THREE.Vector3(cx + w / 2, yHeight + 0.004, cz - d / 2),
          new THREE.Vector3(cx + w / 2, yHeight + 0.004, cz + d / 2),
          new THREE.Vector3(cx + w / 2, yHeight + 0.004, cz + d / 2),
          new THREE.Vector3(cx - w / 2, yHeight + 0.004, cz + d / 2),
          new THREE.Vector3(cx - w / 2, yHeight + 0.004, cz + d / 2),
          new THREE.Vector3(cx - w / 2, yHeight + 0.004, cz - d / 2),
        ];
        group.add(
          new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(bPts),
            new THREE.LineBasicMaterial({ color: borderHex })
          )
        );
      }
    };

    orderedAisles.forEach((aisle, idx) => {
      const style = getAisleTypeAndStyle(aisle);
      const yH = style.category === 'person' ? 0.022 : style.category === 'forklift' ? 0.026 : 0.03;
      addFloorZoneMesh(
        Number(aisle.x_mm) || 0,
        Number(aisle.y_mm) || 0,
        Number(aisle.width_mm) || 1500,
        Number(aisle.length_mm) || 5000,
        yH + idx * 0.0001,
        style.category,
        style.borderColor
      );
    });

    // Intersections between different aisle types -> Yellow with Green Diagonal Stripes
    for (let i = 0; i < orderedAisles.length; i++) {
      const a = orderedAisles[i];
      const catA = getAisleTypeAndStyle(a).category;
      const ax = Number(a.x_mm) || 0;
      const ay = Number(a.y_mm) || 0;
      const aw = Number(a.width_mm) || 1500;
      const al = Number(a.length_mm) || 5000;
      for (let j = i + 1; j < orderedAisles.length; j++) {
        const b = orderedAisles[j];
        if (catA === getAisleTypeAndStyle(b).category) continue;
        const bx = Number(b.x_mm) || 0;
        const by = Number(b.y_mm) || 0;
        const bw = Number(b.width_mm) || 1500;
        const bl = Number(b.length_mm) || 5000;

        const ix1 = Math.max(ax, bx);
        const iy1 = Math.max(ay, by);
        const ix2 = Math.min(ax + aw, bx + bw);
        const iy2 = Math.min(ay + al, by + bl);
        const iw = ix2 - ix1;
        const ih = iy2 - iy1;
        if (iw > 10 && ih > 10) {
          addFloorZoneMesh(ix1, iy1, iw, ih, 0.036, 'both', COLORS.aisleForkliftBorder);
        }
      }
    }

    // --- D. Docks (Area Dok Biru Bergaris Putih Diagonal) & Doors (Pintu 3D Lengkap) ---
    const layoutObjects = Array.isArray(snapshot.layout_objects) ? snapshot.layout_objects : [];
    const rawDocks = layoutObjects
      .filter((o) => String(o.object_type || o.type || '').toLowerCase().includes('dock'))
      .concat(Array.isArray(snapshot.docks) ? snapshot.docks : []);

    const rawDoors = layoutObjects
      .filter((o) => {
        const t = String(o.object_type || o.type || '').toLowerCase();
        return (t.includes('door') || t.includes('entry') || t.includes('exit') || t.includes('pintu')) && !t.includes('dock');
      })
      .concat(Array.isArray(snapshot.doors) ? snapshot.doors : []);

    const docksToRender = rawDocks.filter(
      (d) => !hiddenLayers.has('dock') && !hiddenLayers.has('objects') && !hiddenLayers.has(d.id)
    );
    const doorsToRender = rawDoors.filter(
      (d) => !hiddenLayers.has('door') && !hiddenLayers.has('objects') && !hiddenLayers.has(d.id)
    );

    docksToRender.forEach((dock) => {
      const dx = Number(dock.x_mm) || 0;
      const dy = Number(dock.y_mm) || 0;
      const dw = Number(dock.width_mm) || 4000;
      const dl = Number(dock.length_mm || dock.depth_mm) || 6000;
      addFloorZoneMesh(dx, dy, dw, dl, 0.032, 'dock', COLORS.dockBorder);

      const labelText = String(dock.name || dock.code || 'AREA DOK').trim();
      const sprite = createBadgeSprite(labelText, 'rgba(15, 23, 42, 0.88)', '#93c5fd', '#ffffff', 22);
      sprite.position.set((dx + dw / 2) * SCALE, 0.65, (dy + dl / 2) * SCALE);
      group.add(sprite);
    });

    // Instanced buckets for 3D Doors
    const doorFrameMatrices = [];
    const doorEntryMatrices = [];
    const doorExitMatrices = [];
    const doorBothMatrices = [];
    const doorGlassMatrices = [];
    const doorBeaconMatrices = [];
    const doorBeaconColors = [];

    const pushBoxMatrix = (arr, xMm, yMm, zMm, wMm, lMm, hMm) => {
      dummy.position.set((xMm + wMm / 2) * SCALE, (zMm + hMm / 2) * SCALE, (yMm + lMm / 2) * SCALE);
      dummy.scale.set(Math.max(0.02, wMm * SCALE), Math.max(0.02, hMm * SCALE), Math.max(0.02, lMm * SCALE));
      dummy.updateMatrix();
      arr.push(dummy.matrix.clone());
    };

    doorsToRender.forEach((door) => {
      const dx = Number(door.x_mm) || 0;
      const dy = Number(door.y_mm) || 0;
      const dw = Number(door.width_mm) || 3000;
      const dl = Number(door.length_mm || door.depth_mm) || 600;
      const dh = Math.max(1800, Math.min(whH / SCALE, Number(door.height_mm) || 2800));

      const type = String(door.object_type || door.type || '').toLowerCase();
      const isBoth = type.includes('both') || type === 'door' || (type.includes('masuk') && type.includes('keluar'));
      const isEntry = !isBoth && (type.includes('entry') || type.includes('masuk'));
      const isExit = !isBoth && (type.includes('exit') || type.includes('keluar'));
      const isHoriz = dw >= dl;

      const postThick = Math.min(220, Math.max(120, (isHoriz ? dw : dl) * 0.08));
      const lintelH = Math.min(320, Math.max(180, dh * 0.1));
      const openH = dh - lintelH;

      const shutterTarget = isEntry ? doorEntryMatrices : isExit ? doorExitMatrices : doorBothMatrices;
      const badgeColor = isEntry ? '#047857' : isExit ? '#dc2626' : '#1d4ed8';
      const beaconHex = isEntry ? COLORS.doorEntry : isExit ? COLORS.doorExit : COLORS.doorBoth;
      const badgeLabel = isEntry ? 'PINTU MASUK' : isExit ? 'PINTU KELUAR' : 'PINTU AKSES ⇅';

      if (isHoriz) {
        pushBoxMatrix(doorFrameMatrices, dx, dy, 0, postThick, dl, dh);
        pushBoxMatrix(doorFrameMatrices, dx + dw - postThick, dy, 0, postThick, dl, dh);
        pushBoxMatrix(doorFrameMatrices, dx, dy, dh - lintelH, dw, dl, lintelH);

        const panelThick = Math.max(80, Math.min(dl, 160));
        const panelY = dy + (dl - panelThick) / 2;
        const panelW = Math.max(100, dw - 2 * postThick);
        const panelX = dx + postThick;
        pushBoxMatrix(shutterTarget, panelX, panelY, 0, panelW, panelThick, openH);

        if (panelW >= 600 && openH >= 1200) {
          const winW = Math.min(panelW * 0.55, 1400);
          const winX = panelX + (panelW - winW) / 2;
          const winZ = Math.min(openH - 300, 1350);
          pushBoxMatrix(doorGlassMatrices, winX, panelY - 8, winZ, winW, panelThick + 16, 260);
        }
      } else {
        pushBoxMatrix(doorFrameMatrices, dx, dy, 0, dw, postThick, dh);
        pushBoxMatrix(doorFrameMatrices, dx, dy + dl - postThick, 0, dw, postThick, dh);
        pushBoxMatrix(doorFrameMatrices, dx, dy, dh - lintelH, dw, dl, lintelH);

        const panelThick = Math.max(80, Math.min(dw, 160));
        const panelX = dx + (dw - panelThick) / 2;
        const panelL = Math.max(100, dl - 2 * postThick);
        const panelY = dy + postThick;
        pushBoxMatrix(shutterTarget, panelX, panelY, 0, panelThick, panelL, openH);

        if (panelL >= 600 && openH >= 1200) {
          const winL = Math.min(panelL * 0.55, 1400);
          const winY = panelY + (panelL - winL) / 2;
          const winZ = Math.min(openH - 300, 1350);
          pushBoxMatrix(doorGlassMatrices, panelX - 8, winY, winZ, panelThick + 16, winL, 260);
        }
      }

      // Industrial Beacon Sensor on top of lintel
      const beaconSize = 160;
      const beaconH = 120;
      pushBoxMatrix(
        doorBeaconMatrices,
        dx + dw / 2 - beaconSize / 2,
        dy + dl / 2 - beaconSize / 2,
        dh,
        beaconSize,
        beaconSize,
        beaconH
      );
      doorBeaconColors.push(new THREE.Color(beaconHex));

      // Floor Apron Threshold
      const apronGeo = new THREE.PlaneGeometry(dw * SCALE, dl * SCALE);
      const apronMat = new THREE.MeshBasicMaterial({ color: beaconHex, transparent: true, opacity: 0.3 });
      const apronMesh = new THREE.Mesh(apronGeo, apronMat);
      apronMesh.rotation.x = -Math.PI / 2;
      apronMesh.position.set((dx + dw / 2) * SCALE, 0.034, (dy + dl / 2) * SCALE);
      group.add(apronMesh);

      // Door Plang Sign Sprite
      const labelText = `${badgeLabel}${door.name ? ` • ${door.name}` : ''}`;
      const sprite = createBadgeSprite(labelText, badgeColor, '#ffffff', '#ffffff', 22);
      sprite.position.set((dx + dw / 2) * SCALE, (dh + 550) * SCALE, (dy + dl / 2) * SCALE);
      group.add(sprite);
    });

    // --- E. Racks, Pallets, Occupied Cardboard Boxes & Translucent Empty Slot Volumes ---
    const rawRacks = Array.isArray(snapshot.racks) ? snapshot.racks : [];
    const racksToRender = rawRacks.filter(
      (r) => !hiddenLayers.has('rack') && !hiddenLayers.has('racks') && !hiddenLayers.has(r.id)
    );

    const uprightMatrices = [];
    const uprightColors = [];
    const uprightMeta = [];
    const footMatrices = [];
    const beamMatrices = [];
    const palletMatrices = [];

    const occupiedMatrices = [];
    const occupiedMeta = [];
    const tapeMatrices = [];

    const emptyMatrices = [];
    const emptyMeta = [];

    const rackFloorSlotPts = [];
    const nextSlotsByKey = new Map();
    const nextSlotsList = [];
    const nextRackGeomMap = new Map();
    const nextRackMetaMap = new Map();
    const nextBadgeSprites = [];

    for (let rIdx = 0; rIdx < racksToRender.length; rIdx++) {
      const rack = racksToRender[rIdx];
      const gm = computeRackGeometryMeta(rack, slotConfig);
      const {
        rx, ry, rw, rl, rackH, isVertical, bayCount, levelCount, depthCount,
        boxesPerBay, totalPositions, slotDepthSpan, isMerged, bottomOffset, lvlStep, beamThick,
      } = gm;

      const rackCodeLabel = String(rack.rack_code || rack.code || `R-${rack.id ?? rIdx + 1}`).trim().toUpperCase();
      const rackKey = `rack:${rack.id ?? rackCodeLabel}`;
      const aisleList = Array.isArray(rack.aisle_access) ? rack.aisle_access : [];
      const primaryAisle = aisleList.find((a) => a.is_primary) || aisleList[0];
      const rackAisleCode = String(primaryAisle?.aisle_code || rack.aisle_code || '').trim().toUpperCase();

      const rackMeta = {
        key: rackKey,
        id: rack.id ?? null,
        rackCode: rackCodeLabel,
        rack_code: rackCodeLabel,
        aisleCode: rackAisleCode,
        zoneName: rack.zone_name || rack.zone_code || '',
        bayCount,
        levelCount,
        positionsPerBay: totalPositions,
        isVertical,
      };
      nextRackMetaMap.set(rackKey, rackMeta);
      nextRackGeomMap.set(rackKey, { rx, ry, rw, rl, rackH, rackMeta });

      // Floor slot divider lines under rack footprint
      const stepSlotX = isVertical ? (isMerged ? rw : rw > slotDepthSpan * 1.5 ? slotDepthSpan : rw) : rw / bayCount;
      const stepSlotY = isVertical ? rl / bayCount : (isMerged ? rl : rl > slotDepthSpan * 1.5 ? slotDepthSpan : rl);
      if (stepSlotY > 80 && stepSlotY < rl - 30) {
        for (let y = ry + stepSlotY; y <= ry + rl - 30; y += stepSlotY) {
          rackFloorSlotPts.push(rx * SCALE, 0.016, y * SCALE, (rx + rw) * SCALE, 0.016, y * SCALE);
        }
      }
      if (stepSlotX > 80 && stepSlotX < rw - 30) {
        for (let x = rx + stepSlotX; x <= rx + rw - 30; x += stepSlotX) {
          rackFloorSlotPts.push(x * SCALE, 0.016, ry * SCALE, x * SCALE, 0.016, (ry + rl) * SCALE);
        }
      }

      const uprightColor = new THREE.Color(rack.color_hex || COLORS.upright);

      const registerSlot = ({
        b, lvl, k, palletX, palletY, palletW, palletL,
        boxX, boxY, boxZ, boxW, boxL, boxH,
        slotLengthMm, slotDepthMm, slotHeightMm,
      }) => {
        const bayNumber = b + 1;
        const levelNumber = lvl + 1;
        const positionNumber = k + 1;
        const { addressCode, baseSlotCode, numericSlotSuffix, rackCode, aisleCode } = formatSlotAddress(
          rack,
          bayNumber,
          levelNumber,
          positionNumber
        );
        const upperAddress = addressCode.toUpperCase();
        const slotKey = `${rack.id ?? rackCode}:${bayNumber}:${levelNumber}:${positionNumber}`;

        const isOccupied =
          occupiedIndex.hasAny &&
          (occupiedIndex.exactCodes.has(upperAddress) ||
            occupiedIndex.exactCodes.has(baseSlotCode) ||
            occupiedIndex.exactCodes.has(numericSlotSuffix) ||
            (aisleCode && occupiedIndex.exactCodes.has(`${aisleCode}-${numericSlotSuffix}`)) ||
            occupiedIndex.rackOnlyCodes.has(rackCode) ||
            (aisleCode && occupiedIndex.rackOnlyCodes.has(`${aisleCode}-${rackCode}`)) ||
            occupiedIndex.coordKeys.has(`${rack.id}:${bayNumber}:${levelNumber}:${positionNumber}`));

        const palletHeight = 36;
        // Full Bottom Blue Pallet on EVERY slot/level
        pushBoxMatrix(palletMatrices, palletX, palletY, boxZ, palletW, palletL, palletHeight);

        const posX = (boxX + boxW / 2) * SCALE;
        const posY = (boxZ + palletHeight + boxH / 2) * SCALE;
        const posZ = (boxY + boxL / 2) * SCALE;
        const scX = Math.max(0.08, boxW * SCALE);
        const scY = Math.max(0.08, boxH * SCALE);
        const scZ = Math.max(0.08, boxL * SCALE);

        dummy.position.set(posX, posY, posZ);
        dummy.scale.set(scX, scY, scZ);
        dummy.updateMatrix();
        const slotMatrix = dummy.matrix.clone();

        const slotRecord = {
          key: slotKey,
          addressCode,
          upperAddress,
          baseSlotCode,
          numericSlotSuffix,
          rackId: rack.id ?? null,
          rackKey,
          rackCode,
          aisleCode,
          zoneName: rack.zone_name || rack.zone_code || '',
          bayNumber,
          levelNumber,
          positionNumber,
          isOccupied,
          widthCm: Math.round((slotLengthMm ?? boxW) / 10),
          depthCm: Math.round((slotDepthMm ?? boxL) / 10),
          heightCm: Math.round((slotHeightMm ?? boxH) / 10),
          posX,
          posY,
          posZ,
          scX,
          scY,
          scZ,
          matrix: slotMatrix,
        };

        nextSlotsByKey.set(slotKey, slotRecord);
        nextSlotsList.push(slotRecord);

        if (isOccupied) {
          occupiedMatrices.push(slotMatrix);
          occupiedMeta.push(slotRecord);

          // Center Sealing Tape strip on top face of occupied cardboard box
          const tapeThick = Math.max(0.03, Math.min(scX, scZ) * 0.14);
          dummy.position.set(posX, posY + scY / 2 + 0.004, posZ);
          dummy.scale.set(isVertical ? scX * 0.98 : tapeThick, 0.008, isVertical ? tapeThick : scZ * 0.98);
          dummy.updateMatrix();
          tapeMatrices.push(dummy.matrix.clone());
        } else {
          emptyMatrices.push(slotMatrix);
          emptyMeta.push(slotRecord);
        }
      };

      if (!isVertical) {
        const stepX = rw / Math.max(bayCount, 1);
        const postThick = Math.max(50, Math.min(80, stepX * 0.05, rl * 0.08));

        for (let b = 0; b <= bayCount; b++) {
          const bx = rx + b * stepX;
          pushBoxMatrix(footMatrices, bx - (postThick + 14) / 2, ry - 3, 0, postThick + 14, postThick + 6, 26);
          pushBoxMatrix(footMatrices, bx - (postThick + 14) / 2, ry + rl - postThick - 3, 0, postThick + 14, postThick + 6, 26);

          pushBoxMatrix(uprightMatrices, bx - postThick / 2, ry, 0, postThick, postThick, rackH + 70);
          uprightColors.push(uprightColor);
          uprightMeta.push(rackMeta);

          pushBoxMatrix(uprightMatrices, bx - postThick / 2, ry + rl - postThick, 0, postThick, postThick, rackH + 70);
          uprightColors.push(uprightColor);
          uprightMeta.push(rackMeta);
        }

        const bayW = rw / bayCount;
        const boxMarginX = Math.max(12, bayW * 0.03);
        const singleBoxW = (bayW - boxMarginX * (boxesPerBay + 1)) / boxesPerBay;
        const usableDepthL = Math.max(80, rl - postThick * 2 - 20);
        const boxGapY = depthCount > 1 ? Math.max(14, usableDepthL * 0.03) : 0;
        const singleBoxL = (usableDepthL - boxGapY * (depthCount - 1)) / depthCount;
        const singleBoxH = Math.max(lvlStep - beamThick - 45, 350);
        const slotHeightMm = rack.height_mm ? rackH / levelCount : Number(slotConfig?.heightMm) || rackH / levelCount;
        const innerBayW = Math.max(80, bayW - postThick);
        const innerDepthL = Math.max(80, rl - postThick * 2);
        const fullPalletW = innerBayW / boxesPerBay;
        const fullPalletL = innerDepthL / depthCount;

        for (let lvl = 0; lvl < levelCount; lvl++) {
          const zBeam = bottomOffset + lvl * lvlStep;
          // 4-sided orange perimeter beams + intermediate cross beams
          pushBoxMatrix(beamMatrices, rx, ry, zBeam, rw, postThick, beamThick);
          pushBoxMatrix(beamMatrices, rx, ry + rl - postThick, zBeam, rw, postThick, beamThick);
          pushBoxMatrix(beamMatrices, rx, ry + postThick, zBeam, postThick, Math.max(40, rl - postThick * 2), beamThick);
          pushBoxMatrix(beamMatrices, rx + rw - postThick, ry + postThick, zBeam, postThick, Math.max(40, rl - postThick * 2), beamThick);
          for (let b = 1; b < bayCount; b++) {
            const bx = rx + b * stepX;
            pushBoxMatrix(beamMatrices, bx - postThick / 2, ry + postThick, zBeam, postThick, Math.max(40, rl - postThick * 2), beamThick);
          }

          for (let b = 0; b < bayCount; b++) {
            for (let k = 0; k < boxesPerBay; k++) {
              for (let d = 0; d < depthCount; d++) {
                registerSlot({
                  b,
                  lvl,
                  k: k * depthCount + d,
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
        const stepY = rl / Math.max(bayCount, 1);
        const postThick = Math.max(50, Math.min(80, stepY * 0.05, rw * 0.08));

        for (let b = 0; b <= bayCount; b++) {
          const by = ry + b * stepY;
          pushBoxMatrix(footMatrices, rx - 3, by - (postThick + 14) / 2, 0, postThick + 6, postThick + 14, 26);
          pushBoxMatrix(footMatrices, rx + rw - postThick - 3, by - (postThick + 14) / 2, 0, postThick + 6, postThick + 14, 26);

          pushBoxMatrix(uprightMatrices, rx, by - postThick / 2, 0, postThick, postThick, rackH + 70);
          uprightColors.push(uprightColor);
          uprightMeta.push(rackMeta);

          pushBoxMatrix(uprightMatrices, rx + rw - postThick, by - postThick / 2, 0, postThick, postThick, rackH + 70);
          uprightColors.push(uprightColor);
          uprightMeta.push(rackMeta);
        }

        const bayL = rl / bayCount;
        const boxMarginY = Math.max(12, bayL * 0.03);
        const singleBoxL = (bayL - boxMarginY * (boxesPerBay + 1)) / boxesPerBay;
        const usableWidthW = Math.max(80, rw - postThick * 2 - 20);
        const boxGapX = depthCount > 1 ? Math.max(14, usableWidthW * 0.03) : 0;
        const singleBoxW = (usableWidthW - boxGapX * (depthCount - 1)) / depthCount;
        const singleBoxH = Math.max(lvlStep - beamThick - 45, 350);
        const slotHeightMm = rack.height_mm ? rackH / levelCount : Number(slotConfig?.heightMm) || rackH / levelCount;
        const innerWidthW = Math.max(80, rw - postThick * 2);
        const innerBayL = Math.max(80, bayL - postThick);
        const fullPalletW = innerWidthW / depthCount;
        const fullPalletL = innerBayL / boxesPerBay;

        for (let lvl = 0; lvl < levelCount; lvl++) {
          const zBeam = bottomOffset + lvl * lvlStep;
          pushBoxMatrix(beamMatrices, rx, ry, zBeam, postThick, rl, beamThick);
          pushBoxMatrix(beamMatrices, rx + rw - postThick, ry, zBeam, postThick, rl, beamThick);
          pushBoxMatrix(beamMatrices, rx + postThick, ry, zBeam, Math.max(40, rw - postThick * 2), postThick, beamThick);
          pushBoxMatrix(beamMatrices, rx + postThick, ry + rl - postThick, zBeam, Math.max(40, rw - postThick * 2), postThick, beamThick);
          for (let b = 1; b < bayCount; b++) {
            const by = ry + b * stepY;
            pushBoxMatrix(beamMatrices, rx + postThick, by - postThick / 2, zBeam, Math.max(40, rw - postThick * 2), postThick, beamThick);
          }

          for (let b = 0; b < bayCount; b++) {
            for (let k = 0; k < boxesPerBay; k++) {
              for (let d = 0; d < depthCount; d++) {
                registerSlot({
                  b,
                  lvl,
                  k: k * depthCount + d,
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

      // Clickable Floating Rack Identification Badge Sprite above top of rack (e.g. "A [V]")
      const orientSym = isVertical ? 'V' : 'H';
      const badgeSprite = createBadgeSprite(`${rackCodeLabel} [${orientSym}]`, '#1e293b', '#94a3b8', '#ffffff', 24);
      badgeSprite.position.set((rx + rw / 2) * SCALE, (rackH + 520) * SCALE, (ry + rl / 2) * SCALE);
      badgeSprite.userData.rackMeta = rackMeta;
      group.add(badgeSprite);
      nextBadgeSprites.push(badgeSprite);
    }

    if (rackFloorSlotPts.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(rackFloorSlotPts, 3));
      group.add(
        new THREE.LineSegments(
          g,
          new THREE.LineBasicMaterial({ color: COLORS.rackSlotFloor, transparent: true, opacity: 0.75 })
        )
      );
    }

    // Build GPU-Instanced Meshes (each category = 1 single WebGL draw call!)
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

    const addInstanced = (matrices, material, colors = null, renderOrder = 0) => {
      if (!matrices || matrices.length === 0) return null;
      const mesh = new THREE.InstancedMesh(unitBoxGeo.clone(), material, matrices.length);
      for (let i = 0; i < matrices.length; i++) {
        mesh.setMatrixAt(i, matrices[i]);
        if (colors && colors[i]) mesh.setColorAt(i, colors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.renderOrder = renderOrder;
      group.add(mesh);
      return mesh;
    };

    // Doors instanced meshes
    addInstanced(doorFrameMatrices, new THREE.MeshLambertMaterial({ color: COLORS.doorFrame }));
    addInstanced(doorEntryMatrices, new THREE.MeshLambertMaterial({ color: COLORS.doorEntry }));
    addInstanced(doorExitMatrices, new THREE.MeshLambertMaterial({ color: COLORS.doorExit }));
    addInstanced(doorBothMatrices, new THREE.MeshLambertMaterial({ color: COLORS.doorBoth }));
    addInstanced(doorGlassMatrices, new THREE.MeshLambertMaterial({ color: COLORS.doorGlass, transparent: true, opacity: 0.78 }));
    addInstanced(doorBeaconMatrices, new THREE.MeshLambertMaterial({ color: 0xffffff }), doorBeaconColors);

    // Rack structure instanced meshes
    const uprightMesh = addInstanced(
      uprightMatrices,
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      uprightColors
    );
    addInstanced(footMatrices, new THREE.MeshLambertMaterial({ color: COLORS.footPlate }));
    addInstanced(beamMatrices, new THREE.MeshLambertMaterial({ color: COLORS.beam }));
    addInstanced(palletMatrices, new THREE.MeshLambertMaterial({ color: COLORS.pallet }));

    // Occupied cardboard boxes (solid warm kraft) + sealing tape
    const occupiedMesh = addInstanced(
      occupiedMatrices,
      new THREE.MeshLambertMaterial({ color: COLORS.boxOccupied }),
      null,
      1
    );
    addInstanced(tapeMatrices, new THREE.MeshLambertMaterial({ color: COLORS.boxTape }), null, 2);

    // Empty slot spaces (thin translucent brown tint matching Warehouse3DCanvas)
    const emptyMesh = addInstanced(
      emptyMatrices,
      new THREE.MeshLambertMaterial({
        color: COLORS.boxEmpty,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
      null,
      3
    );

    unitBoxGeo.dispose();

    occupiedMeshRef.current = occupiedMesh;
    occupiedMetaRef.current = occupiedMeta;
    emptyMeshRef.current = emptyMesh;
    emptyMetaRef.current = emptyMeta;
    allSlotsByKeyRef.current = nextSlotsByKey;
    allSlotsListRef.current = nextSlotsList;
    rackUprightMeshRef.current = uprightMesh;
    rackUprightMetaRef.current = uprightMeta;
    rackBadgeSpritesRef.current = nextBadgeSprites;
    rackGeomMapRef.current = nextRackGeomMap;
    rackMetaMapRef.current = nextRackMetaMap;

    // --- F. Active A* Route Line ---
    if (activeRoute && Array.isArray(activeRoute.points) && activeRoute.points.length >= 2) {
      const routePts = activeRoute.points.map(
        (pt) => new THREE.Vector3((Number(pt.x_mm ?? pt.x) || 0) * SCALE, 0.25, (Number(pt.y_mm ?? pt.y) || 0) * SCALE)
      );
      const routeGeo = new THREE.BufferGeometry().setFromPoints(routePts);
      group.add(new THREE.Line(routeGeo, new THREE.LineBasicMaterial({ color: COLORS.route })));
    }

    requestRender();
  }, [
    snapshot,
    hiddenLayers,
    showGrid,
    showMeterGrid,
    showGridHorizontal,
    showGridVertical,
    showSlotGrid,
    showSlotHorizontal,
    showSlotVertical,
    slotConfig,
    slotRotated,
    occupiedIndex,
    activeRoute,
    whW,
    whD,
    whH,
    requestRender,
  ]);

  // 3. Lightweight Highlight / Selection / Sorot Layer (ZERO rebuild of static racks/floor!)
  useEffect(() => {
    const hlGroup = highlightGroupRef.current;
    if (!hlGroup) return;

    disposeObjectTree(hlGroup);
    sorotMeshesRef.current = [];
    sorotStateRef.current = null;

    const allSlots = allSlotsListRef.current;
    const matchedSlots = [];
    const selectedSlotKey = selectedSlot?.key || null;
    const selectedRackKey = selectedRack?.key || null;

    const isSlotHighlightedMatch = (slot) => {
      if (selectedSlotKey && slot.key === selectedSlotKey) return true;
      if (!highlightedSlotMatchers) return false;
      if (
        highlightedSlotMatchers.exact.has(slot.upperAddress) ||
        highlightedSlotMatchers.exact.has(slot.baseSlotCode) ||
        highlightedSlotMatchers.exact.has(slot.numericSlotSuffix) ||
        (slot.aisleCode && highlightedSlotMatchers.exact.has(`${slot.aisleCode}-${slot.numericSlotSuffix}`))
      ) {
        return true;
      }
      return highlightedSlotMatchers.list.some(
        (c) => c.endsWith(`-${slot.baseSlotCode}`) || c.endsWith(`-${slot.numericSlotSuffix}`)
      );
    };

    for (let i = 0; i < allSlots.length; i++) {
      if (isSlotHighlightedMatch(allSlots[i])) {
        matchedSlots.push(allSlots[i]);
      }
    }

    // Highlighted / Selected Slots (bright emerald solid box + callout label for single inspected/selected slot)
    if (matchedSlots.length > 0) {
      const boxGeo = new THREE.BoxGeometry(1.03, 1.03, 1.03);
      const boxMat = new THREE.MeshLambertMaterial({
        color: COLORS.boxSelected,
        transparent: true,
        opacity: 0.92,
      });
      const hlInst = new THREE.InstancedMesh(boxGeo, boxMat, matchedSlots.length);
      for (let i = 0; i < matchedSlots.length; i++) {
        hlInst.setMatrixAt(i, matchedSlots[i].matrix);
      }
      hlInst.instanceMatrix.needsUpdate = true;
      hlInst.renderOrder = 20;
      hlGroup.add(hlInst);

      // Floating callout pill above selected/inspected slots (up to 6 callouts to keep view crisp)
      const calloutTargets = matchedSlots.slice(0, 6);
      calloutTargets.forEach((slot) => {
        const calloutY = slot.posY + slot.scY / 2 + 0.55;
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(slot.posX, slot.posY + slot.scY / 2, slot.posZ),
          new THREE.Vector3(slot.posX, calloutY - 0.12, slot.posZ),
        ]);
        const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x2e5b32, depthTest: false }));
        line.renderOrder = 998;
        hlGroup.add(line);

        const sprite = createBadgeSprite(slot.addressCode, '#2e5b32', '#bcf0ba', '#ffffff', 24);
        sprite.material.depthTest = false;
        sprite.renderOrder = 999;
        sprite.position.set(slot.posX, calloutY, slot.posZ);
        hlGroup.add(sprite);
      });
    }

    // Helper to draw emerald floor halo + translucent 3D volume shroud around a rack or zone/door/aisle
    const addVolumeShroud = (xMm, yMm, wMm, lMm, hMm, isAnimatedSorot = false) => {
      const w = Math.max(0.2, wMm * SCALE);
      const d = Math.max(0.2, lMm * SCALE);
      const h = Math.max(0.18, hMm * SCALE);
      const cx = xMm * SCALE + w / 2;
      const cz = yMm * SCALE + d / 2;

      const haloGeo = new THREE.PlaneGeometry(w + 0.24, d + 0.24);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = -Math.PI / 2;
      haloMesh.position.set(cx, 0.04, cz);
      haloMesh.renderOrder = 15;
      hlGroup.add(haloMesh);

      const shroudGeo = new THREE.BoxGeometry(w + 0.06, h + 0.06, d + 0.06);
      const shroudMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const shroudMesh = new THREE.Mesh(shroudGeo, shroudMat);
      shroudMesh.position.set(cx, h / 2 + 0.03, cz);
      shroudMesh.renderOrder = 18;
      hlGroup.add(shroudMesh);

      const edgeMat = new THREE.LineBasicMaterial({ color: 0x15803d, transparent: true, opacity: 0.95 });
      const edgeMesh = new THREE.LineSegments(new THREE.EdgesGeometry(shroudGeo), edgeMat);
      edgeMesh.position.copy(shroudMesh.position);
      edgeMesh.renderOrder = 19;
      hlGroup.add(edgeMesh);

      if (isAnimatedSorot) {
        sorotMeshesRef.current.push(
          { mesh: haloMesh, material: haloMat, baseOpacity: 0.32 },
          { mesh: shroudMesh, material: shroudMat, baseOpacity: 0.30 },
          { mesh: edgeMesh, material: edgeMat, baseOpacity: 0.95 }
        );
      }
    };

    // Selected racks (from selectedKeys or fallback selectedRack)
    const activeSorotValid =
      Boolean(sorotHighlight) &&
      performance.now() - (sorotHighlight.startedAt || 0) < (sorotHighlight.durationMs || 3000);

    for (const [rackKey, geom] of rackGeomMapRef.current.entries()) {
      const isKeySelected = selectedKeys.has(rackKey);
      const isFallbackSelected = selectedRackKey === rackKey;
      const isSorotRack =
        activeSorotValid && !sorotHighlight.slotCode && sorotHighlight.key === rackKey;

      if (isKeySelected || isFallbackSelected || isSorotRack) {
        addVolumeShroud(geom.rx, geom.ry, geom.rw, geom.rl, geom.rackH + 40, isSorotRack && !isKeySelected && !isFallbackSelected);
        if (isSorotRack) sorotStateRef.current = sorotHighlight;
      }
    }

    // Sorot for non-rack targets (aisle, zone, dock, door, layout_object)
    if (activeSorotValid && !sorotHighlight.slotCode && sorotHighlight.type !== 'rack') {
      const sType = sorotHighlight.type;
      const sId = String(sorotHighlight.id);
      let target = null;
      let defaultHMm = 180;

      if (sType === 'aisle') {
        target = (Array.isArray(snapshot?.aisles) ? snapshot.aisles : []).find((a) => String(a.id) === sId);
      } else if (sType === 'zone') {
        target = (Array.isArray(snapshot?.zones) ? snapshot.zones : []).find((z) => String(z.id) === sId);
      } else if (sType === 'layout_object' || sType === 'dock' || sType === 'door') {
        target = (Array.isArray(snapshot?.layout_objects) ? snapshot.layout_objects : []).find(
          (o) => String(o.id) === sId
        );
        if (target) {
          const oType = String(target.object_type || target.type || '').toLowerCase();
          if (oType.includes('door') || oType.includes('entry') || oType.includes('exit') || oType.includes('pintu')) {
            defaultHMm = Math.max(1800, Math.min(whH / SCALE, Number(target.height_mm) || 2800)) + 60;
          } else if (Number(target.height_mm) > 0) {
            defaultHMm = Number(target.height_mm) + 40;
          }
        }
      }

      if (target) {
        addVolumeShroud(
          Number(target.x_mm) || 0,
          Number(target.y_mm) || 0,
          Number(target.width_mm) || 2000,
          Number(target.length_mm || target.depth_mm) || 2000,
          defaultHMm,
          true
        );
        sorotStateRef.current = sorotHighlight;
      }
    }

    requestRender();
  }, [
    snapshot,
    selectedKeys,
    highlightedSlotMatchers,
    sorotHighlight,
    selectedSlot,
    selectedRack,
    whH,
    requestRender,
  ]);

  // 4. Expose full apiRef compatible with BOTH WarehouseLayoutPage & Inventory
  useEffect(() => {
    if (!apiRef) return undefined;

    const zoom = (arg) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const isZoomIn = arg === 'in' || (typeof arg === 'number' && arg > 0);
      const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
      const curDist = dir.length();
      const nextDist = Math.max(
        controls.minDistance,
        Math.min(controls.maxDistance, curDist * (isZoomIn ? 0.84 : 1.18))
      );
      dir.setLength(nextDist);
      camera.position.copy(controls.target).add(dir);
      controls.update();
      updateCameraHud(camera, controls);
      requestRender();
    };

    const resetView = () => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const cx = whW / 2;
      const cz = whD / 2;
      const maxSpan = Math.max(whW, whD, 25);
      const initDist = maxSpan * 1.15;
      const initPhi = THREE.MathUtils.degToRad(90 - 36);
      const initTheta = THREE.MathUtils.degToRad(42);
      const offset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(initDist, initPhi, initTheta));
      controls.target.set(cx, whH * 0.2, cz);
      camera.position.set(cx + offset.x, offset.y, cz + offset.z);
      controls.update();
      updateCameraHud(camera, controls);
      requestRender();
    };

    const panBy = (dx, dy) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 1e-6) forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
      const dist = camera.position.distanceTo(controls.target);
      const stepScale = Math.max(0.04, dist * 0.0018);
      const shift = new THREE.Vector3()
        .addScaledVector(right, -dx * stepScale)
        .addScaledVector(forward, dy * stepScale);
      camera.position.add(shift);
      controls.target.add(shift);
      controls.update();
      requestRender();
    };

    const orbitStep = (arg1 = 15, arg2 = 0) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      let dYawDeg = 0;
      let dPitchDeg = 0;
      if (arg1 === 'yaw') dYawDeg = Number(arg2) || 0;
      else if (arg1 === 'pitch') dPitchDeg = Number(arg2) || 0;
      else {
        dYawDeg = Number(arg1) || 0;
        dPitchDeg = Number(arg2) || 0;
      }

      const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += THREE.MathUtils.degToRad(dYawDeg);
      // Increasing pitch = looking steeper from above -> smaller phi
      spherical.phi = Math.max(
        THREE.MathUtils.degToRad(2),
        Math.min(THREE.MathUtils.degToRad(75), spherical.phi - THREE.MathUtils.degToRad(dPitchDeg))
      );
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      controls.update();
      updateCameraHud(camera, controls);
      requestRender();
    };

    const focusEntity = (entity) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls || !entity) return;

      let wMm;
      let lMm;
      let hMm;
      if (entity.rack_code || entity.bay_count || entity.level_count) {
        const gm = computeRackGeometryMeta(entity, slotConfig);
        wMm = gm.rw;
        lMm = gm.rl;
        hMm = gm.rackH;
      } else {
        wMm = Number(entity.width_mm || entity.length_mm) || 2000;
        lMm = Number(entity.length_mm || entity.depth_mm) || 2000;
        hMm = Number(entity.height_mm) || 1500;
      }

      const ex = ((Number(entity.x_mm) || 0) + wMm / 2) * SCALE;
      const ez = ((Number(entity.y_mm) || 0) + lMm / 2) * SCALE;
      const ey = (hMm * 0.45) * SCALE;
      const focusSpan = Math.max(wMm * SCALE, lMm * SCALE, hMm * SCALE, 4);

      controls.target.set(ex, ey, ez);
      camera.position.set(ex + focusSpan * 1.15, ey + focusSpan * 1.05, ez + focusSpan * 1.35);
      controls.update();
      updateCameraHud(camera, controls);
      requestRender();
    };

    const stepCameraSmooth = ({ dx = 0, dy = 0, dYaw = 0, dPitch = 0 } = {}) => {
      if (dx || dy) panBy(dx, dy);
      if (dYaw || dPitch) orbitStep(dYaw, dPitch);
    };

    apiRef.current = {
      zoom,
      resetView,
      panBy,
      orbitStep,
      stepCameraSmooth,
      focusEntity,
    };
    return () => {
      if (apiRef.current) apiRef.current = null;
    };
  }, [apiRef, whW, whD, whH, slotConfig, requestRender, updateCameraHud]);

  // 5. Raycasting Hover & Click (3-tier priority: Badge -> Slot (Occupied & Empty) -> Rack Upright)
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointerNdcRef = useRef(new THREE.Vector2());
  const lastHoverTimeRef = useRef(0);
  const pointerDownPosRef = useRef({ x: 0, y: 0, onCanvas: false });

  const pickTargetAtClient = useCallback((clientX, clientY) => {
    const container = containerRef.current;
    const camera = cameraRef.current;
    if (!container || !camera) return null;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    pointerNdcRef.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdcRef.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);

    // Priority 1: Rack Identification Badge Sprite
    if (rackBadgeSpritesRef.current.length > 0) {
      const badgeHits = raycasterRef.current.intersectObjects(rackBadgeSpritesRef.current, false);
      if (badgeHits.length > 0 && badgeHits[0].object?.userData?.rackMeta) {
        return { kind: 'rack', rack: badgeHits[0].object.userData.rackMeta, rect };
      }
    }

    // Priority 2: Closest Slot Box (Occupied or Empty)
    let closestSlot = null;
    let closestSlotDist = Infinity;

    if (occupiedMeshRef.current) {
      const occHits = raycasterRef.current.intersectObject(occupiedMeshRef.current, false);
      if (occHits.length > 0 && occHits[0].instanceId !== undefined && occHits[0].distance < closestSlotDist) {
        closestSlotDist = occHits[0].distance;
        closestSlot = occupiedMetaRef.current[occHits[0].instanceId] || null;
      }
    }

    if (emptyMeshRef.current) {
      const empHits = raycasterRef.current.intersectObject(emptyMeshRef.current, false);
      if (empHits.length > 0 && empHits[0].instanceId !== undefined && empHits[0].distance < closestSlotDist) {
        closestSlotDist = empHits[0].distance;
        closestSlot = emptyMetaRef.current[empHits[0].instanceId] || null;
      }
    }

    if (closestSlot) {
      return { kind: 'slot', slot: closestSlot, rect };
    }

    // Priority 3: Rack Uprights -> whole rack inspection
    if (rackUprightMeshRef.current) {
      const rackHits = raycasterRef.current.intersectObject(rackUprightMeshRef.current, false);
      if (rackHits.length > 0 && rackHits[0].instanceId !== undefined) {
        const meta = rackUprightMetaRef.current[rackHits[0].instanceId];
        if (meta) return { kind: 'rack', rack: meta, rect };
      }
    }

    return null;
  }, []);

  const handlePointerDown = (e) => {
    const onCanvas = e.target === rendererRef.current?.domElement;
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY, onCanvas };
  };

  const handlePointerMove = (e) => {
    if (isDraggingRef.current) return;
    if (e.target !== rendererRef.current?.domElement) {
      if (hoverTooltipRef.current) hoverTooltipRef.current.style.display = 'none';
      if (hoverBoxMeshRef.current?.visible) {
        hoverBoxMeshRef.current.visible = false;
        hoveredSlotKeyRef.current = null;
        requestRender();
      }
      return;
    }

    const now = performance.now();
    if (now - lastHoverTimeRef.current < 32) return;
    lastHoverTimeRef.current = now;

    const hit = pickTargetAtClient(e.clientX, e.clientY);
    const container = containerRef.current;

    if (hit?.kind === 'slot' && hit.slot) {
      const slot = hit.slot;
      if (hoveredSlotKeyRef.current !== slot.key && hoverBoxMeshRef.current) {
        hoveredSlotKeyRef.current = slot.key;
        hoverBoxMeshRef.current.position.set(slot.posX, slot.posY, slot.posZ);
        hoverBoxMeshRef.current.scale.set(slot.scX * 1.04, slot.scY * 1.04, slot.scZ * 1.04);
        hoverBoxMeshRef.current.visible = true;
        requestRender();
      }
      if (hoverTooltipRef.current) {
        const left = Math.min(hit.rect.width - 170, Math.max(8, e.clientX - hit.rect.left + 14));
        const top = Math.max(8, e.clientY - hit.rect.top - 32);
        hoverTooltipRef.current.textContent = slot.addressCode;
        hoverTooltipRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        hoverTooltipRef.current.style.display = 'block';
      }
      if (container) container.style.cursor = 'pointer';
    } else if (hit?.kind === 'rack' && hit.rack) {
      if (hoverBoxMeshRef.current?.visible) {
        hoverBoxMeshRef.current.visible = false;
        hoveredSlotKeyRef.current = null;
        requestRender();
      }
      if (hoverTooltipRef.current) {
        const left = Math.min(hit.rect.width - 170, Math.max(8, e.clientX - hit.rect.left + 14));
        const top = Math.max(8, e.clientY - hit.rect.top - 32);
        hoverTooltipRef.current.textContent = `Rak ${hit.rack.rackCode}`;
        hoverTooltipRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        hoverTooltipRef.current.style.display = 'block';
      }
      if (container) container.style.cursor = 'pointer';
    } else {
      if (hoverBoxMeshRef.current?.visible) {
        hoverBoxMeshRef.current.visible = false;
        hoveredSlotKeyRef.current = null;
        requestRender();
      }
      if (hoverTooltipRef.current) hoverTooltipRef.current.style.display = 'none';
      if (container) container.style.cursor = 'grab';
    }
  };

  const handlePointerUp = (e) => {
    if (!pointerDownPosRef.current.onCanvas || e.button !== 0) return;
    const dist = Math.hypot(e.clientX - pointerDownPosRef.current.x, e.clientY - pointerDownPosRef.current.y);
    if (dist > 5) return; // Dragged, not clicked

    const hit = pickTargetAtClient(e.clientX, e.clientY);
    if (hit?.kind === 'rack' && hit.rack) {
      selectWholeRack(hit.rack);
    } else if (hit?.kind === 'slot' && hit.slot) {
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
  };

  return (
    <div
      className="warehouse-3d-wrapper"
      ref={containerRef}
      onMouseDown={handlePointerDown}
      onMouseMove={handlePointerMove}
      onMouseUp={handlePointerUp}
      onMouseLeave={() => {
        if (hoverTooltipRef.current) hoverTooltipRef.current.style.display = 'none';
        if (hoverBoxMeshRef.current?.visible) {
          hoverBoxMeshRef.current.visible = false;
          hoveredSlotKeyRef.current = null;
          requestRender();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        cursor: 'grab',
        userSelect: 'none',
      }}
    >
      {/* Floating Slot / Rack Hover Tooltip */}
      <div
        ref={hoverTooltipRef}
        style={{
          display: 'none',
          position: 'absolute',
          top: 0,
          left: 0,
          zIndex: 30,
          pointerEvents: 'none',
          backgroundColor: 'rgba(25, 29, 23, 0.92)',
          color: '#f8f9f5',
          fontSize: '12px',
          fontWeight: 700,
          letterSpacing: '0.03em',
          padding: '4px 10px',
          borderRadius: '6px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
          whiteSpace: 'nowrap',
        }}
      />

      {/* Top-Right Camera Angles HUD */}
      <div className="hud-3d-top-bar">
        <div className="hud-3d-badge" style={{ marginLeft: 'auto' }}>
          <span>Rotasi Kiri-Kanan: <strong ref={yawTextRef}>42°</strong></span>
          <span style={{ margin: '0 6px', opacity: 0.4 }}>|</span>
          <span>Kemiringan Atas: <strong ref={pitchTextRef}>36°</strong></span>
        </div>
      </div>

      {/* Bottom-Left Controls Hint + Switch to 2D */}
      <div
        style={{
          position: 'absolute',
          bottom: '16px',
          left: '16px',
          zIndex: 15,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          backdropFilter: 'blur(6px)',
          padding: '6px 12px',
          borderRadius: '10px',
          border: '1px solid #d5deca',
          fontSize: '0.74rem',
          color: '#334155',
          boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
        }}
      >
        <span style={{ fontWeight: 700, color: '#286b5c' }}>WebGL 3D</span>
        <span>• Drag: Orbit • Klik Kanan: Pan • Scroll: Zoom • WASD: Geser</span>
        {onSwitchTo2D && (
          <button
            type="button"
            onClick={onSwitchTo2D}
            style={{
              marginLeft: '6px',
              padding: '3px 9px',
              borderRadius: '6px',
              border: '1px solid #286b5c',
              backgroundColor: '#286b5c',
              color: '#ffffff',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Kembali 2D
          </button>
        )}
      </div>

      {/* Fallback Slot Inspector Card (when parent does not pass onInspectLocation) */}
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
                  const meta = rackMetaMapRef.current.get(selectedSlot.rackKey) || {
                    key: selectedSlot.rackKey,
                    id: selectedSlot.rackId ?? null,
                    rackCode: selectedSlot.rackCode,
                    aisleCode: selectedSlot.aisleCode || '',
                    zoneName: selectedSlot.zoneName || '',
                    bayCount: 1,
                    levelCount: 1,
                    positionsPerBay: 1,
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

      {/* Fallback Whole-Rack Inventory Card (when parent does not pass onInspectRack) */}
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
                        {item.sku ? <span className="hud-3d-rack-sku">║▌║ {item.sku}</span> : null}
                        {item.slot_code ? <span className="hud-3d-rack-slot-tag">{item.slot_code}</span> : null}
                        {item.category_name ? <span className="hud-3d-rack-cat">{item.category_name}</span> : null}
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

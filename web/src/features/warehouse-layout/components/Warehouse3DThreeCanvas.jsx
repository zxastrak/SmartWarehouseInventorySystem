import React, { useEffect, useRef, useMemo, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const SCALE = 0.001; // mm -> meters

const COLORS = {
  sky: 0xf4f6f0,
  floor: 0xe5e9df,
  floorBorder: 0x64748b,
  gridMajor: 0xb8c4a8,
  gridMinor: 0xd5deca,
  slotGrid: 0x7c3aed,
  upright: 0x1d4ed8,
  beam: 0xf59e0b,
  pallet: 0xa16207,
  boxOccupied: 0xc29b61,
  boxEmpty: 0xdbe4d3,
  boxSelected: 0x22c55e,
  boxHover: 0x38bdf8,
  aisleForklift: 0xfef08a,
  aislePerson: 0xbcf0ba,
  aisleBoth: 0xfde047,
  dock: 0x475569,
  door: 0x0f766e,
  route: 0x16a34a,
};

const pad2 = (n) => String(Math.max(1, Number(n) || 1)).padStart(2, '0');

function normalizeRackDims(rack) {
  const rot = ((Number(rack.rotation) || 0) % 360 + 360) % 360;
  const rawW = Number(rack.length_mm) || 2000;
  const rawD = Number(rack.depth_mm) || 1000;
  const isRotated = rot === 90 || rot === 270;
  return {
    x: (Number(rack.x_mm) || 0) * SCALE,
    z: (Number(rack.y_mm) || 0) * SCALE,
    w: (isRotated ? rawD : rawW) * SCALE,
    d: (isRotated ? rawW : rawD) * SCALE,
    h: (Number(rack.height_mm) || 4000) * SCALE,
    isRotated,
  };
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
  showSlotGrid = true,
  slotConfig = null,
  onInspectLocation = null,
  onInspectRack = null,
  onZoomChange = null,
}) {
  const containerRef = useRef(null);
  const hoverTooltipRef = useRef(null);

  const rendererRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const sceneGroupRef = useRef(null);

  const slotMeshRef = useRef(null);
  const slotMetaListRef = useRef([]);
  const slotBaseColorsRef = useRef([]);
  const rackMeshRef = useRef(null);
  const rackMetaByInstanceRef = useRef([]);

  const hoveredInstanceRef = useRef(-1);
  const needsRenderRef = useRef(true);
  const rafIdRef = useRef(0);
  const lastZoomEmitRef = useRef(0);

  // Pre-index occupied_slots into O(1) Sets
  const occupiedIndex = useMemo(() => {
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

  const highlightedSet = useMemo(() => {
    const set = new Set();
    if (inspectedLocationCode) set.add(String(inspectedLocationCode).trim().toUpperCase());
    if (sorotHighlight?.code) set.add(String(sorotHighlight.code).trim().toUpperCase());
    if (highlightedSlotCodes) {
      for (const c of highlightedSlotCodes) {
        if (c) set.add(String(c).trim().toUpperCase());
      }
    }
    return set;
  }, [inspectedLocationCode, sorotHighlight, highlightedSlotCodes]);

  const requestRender = useCallback(() => {
    needsRenderRef.current = true;
  }, []);

  const whW = (Number(snapshot?.warehouse?.width_mm) || 50000) * SCALE;
  const whD = (Number(snapshot?.warehouse?.length_mm) || 80000) * SCALE;

  // 1. Initialize Three.js Renderer, Scene, Camera, Controls once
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

    // Clean industrial lighting (zero expensive shadow maps)
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5be, 1.15);
    hemiLight.position.set(0, 60, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(45, 75, 55);
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xeef3e9, 0.35);
    fillLight.position.set(-40, 30, -35);
    scene.add(fillLight);

    const sceneGroup = new THREE.Group();
    scene.add(sceneGroup);
    sceneGroupRef.current = sceneGroup;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.2, 600);
    const cx = whW / 2;
    const cz = whD / 2;
    const maxSpan = Math.max(whW, whD, 25);
    camera.position.set(cx + maxSpan * 0.55, maxSpan * 0.65, cz + maxSpan * 0.75);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, 0, cz);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // Always stay above floor
    controls.minPolarAngle = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = Math.max(180, maxSpan * 3.5);
    controls.screenSpacePanning = false;
    controls.update();
    controlsRef.current = controls;

    controls.addEventListener('change', () => {
      needsRenderRef.current = true;
      if (onZoomChange) {
        const now = performance.now();
        if (now - lastZoomEmitRef.current > 80) {
          lastZoomEmitRef.current = now;
          const dist = camera.position.distanceTo(controls.target);
          const pct = Math.max(10, Math.min(400, Math.round((45 / Math.max(1, dist)) * 100)));
          onZoomChange(pct);
        }
      }
    });

    // ResizeObserver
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

    // On-demand render loop (sleeps when idle!)
    const animate = () => {
      rafIdRef.current = requestAnimationFrame(animate);
      const dampingMoved = controls.update();
      if (needsRenderRef.current || dampingMoved) {
        renderer.render(scene, camera);
        needsRenderRef.current = false;
      }
    };
    rafIdRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafIdRef.current);
      resizeObserver.disconnect();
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
    };
  }, []);

  // 2. Rebuild Instanced Scene Geometry when snapshot / layer visibility changes
  useEffect(() => {
    const group = sceneGroupRef.current;
    if (!group || !snapshot) return;

    // Dispose previous children cleanly
    while (group.children.length > 0) {
      const child = group.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
    slotMeshRef.current = null;
    slotMetaListRef.current = [];
    slotBaseColorsRef.current = [];
    rackMeshRef.current = null;
    rackMetaByInstanceRef.current = [];
    hoveredInstanceRef.current = -1;

    // A. Floor Plane + Border
    const floorGeo = new THREE.PlaneGeometry(whW, whD);
    const floorMat = new THREE.MeshLambertMaterial({ color: COLORS.floor });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(whW / 2, 0, whD / 2);
    group.add(floorMesh);

    const borderPts = [
      new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(whW, 0.02, 0),
      new THREE.Vector3(whW, 0.02, 0), new THREE.Vector3(whW, 0.02, whD),
      new THREE.Vector3(whW, 0.02, whD), new THREE.Vector3(0, 0.02, whD),
      new THREE.Vector3(0, 0.02, whD), new THREE.Vector3(0, 0.02, 0),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
    group.add(new THREE.LineSegments(borderGeo, new THREE.LineBasicMaterial({ color: COLORS.floorBorder })));

    // B. Floor Grids (Batched into 1 LineSegments per grid type)
    if (showMeterGrid || showGrid) {
      const step = showMeterGrid ? 1 : 2;
      const pts = [];
      for (let x = 0; x <= whW + 0.001; x += step) {
        pts.push(x, 0.01, 0, x, 0.01, whD);
      }
      for (let z = 0; z <= whD + 0.001; z += step) {
        pts.push(0, 0.01, z, whW, 0.01, z);
      }
      const gridGeo = new THREE.BufferGeometry();
      gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      group.add(new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: COLORS.gridMinor, transparent: true, opacity: 0.65 })));
    }

    if (showSlotGrid && slotConfig) {
      const sw = Math.max(0.4, (Number(slotConfig.slotWidthMm || slotConfig.slot_width_mm) || 1000) * SCALE);
      const sd = Math.max(0.4, (Number(slotConfig.slotDepthMm || slotConfig.slot_depth_mm) || 1000) * SCALE);
      const pts = [];
      for (let x = 0; x <= whW + 0.001; x += sw) {
        pts.push(x, 0.015, 0, x, 0.015, whD);
      }
      for (let z = 0; z <= whD + 0.001; z += sd) {
        pts.push(0, 0.015, z, whW, 0.015, z);
      }
      const slotGridGeo = new THREE.BufferGeometry();
      slotGridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      group.add(new THREE.LineSegments(slotGridGeo, new THREE.LineBasicMaterial({ color: COLORS.slotGrid, transparent: true, opacity: 0.25 })));
    }

    // C. Aisles
    const aisles = !hiddenLayers.has('aisles') && Array.isArray(snapshot.aisles) ? snapshot.aisles : [];
    for (let i = 0; i < aisles.length; i++) {
      const a = aisles[i];
      const aw = (Number(a.width_mm) || 2000) * SCALE;
      const ad = (Number(a.length_mm) || 2000) * SCALE;
      const ax = (Number(a.x_mm) || 0) * SCALE;
      const az = (Number(a.y_mm) || 0) * SCALE;
      const isBoth = a.type === 'both' || a.direction === 'both' || Boolean(a.is_both);
      const isForklift = String(a.name || '').toLowerCase().includes('forklift') || a.direction === 'forklift';
      const color = isBoth ? COLORS.aisleBoth : isForklift ? COLORS.aisleForklift : COLORS.aislePerson;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(aw, ad),
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.85 })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(ax + aw / 2, 0.025, az + ad / 2);
      group.add(mesh);
    }

    // D. Layout Objects (Docks, Doors, Staging)
    const objects = !hiddenLayers.has('objects') && Array.isArray(snapshot.layout_objects) ? snapshot.layout_objects : [];
    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      const ow = (Number(obj.width_mm) || 2000) * SCALE;
      const od = (Number(obj.depth_mm || obj.length_mm) || 1000) * SCALE;
      const oh = obj.type === 'door' ? 2.6 : 0.35;
      const ox = (Number(obj.x_mm) || 0) * SCALE;
      const oz = (Number(obj.y_mm) || 0) * SCALE;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(ow, oh, od),
        new THREE.MeshLambertMaterial({ color: obj.type === 'door' ? COLORS.door : COLORS.dock })
      );
      mesh.position.set(ox + ow / 2, oh / 2, oz + od / 2);
      group.add(mesh);
    }

    // E. Racks & Slots via InstancedMesh (GPU-batched!)
    const racks = !hiddenLayers.has('racks') && Array.isArray(snapshot.racks) ? snapshot.racks : [];
    const uprightMatrices = [];
    const uprightRackMeta = [];
    const beamMatrices = [];
    const palletMatrices = [];
    const slotMatrices = [];
    const slotColors = [];
    const slotMetas = [];

    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();

    for (let rIdx = 0; rIdx < racks.length; rIdx++) {
      const rack = racks[rIdx];
      const { x, z, w, d, h, isRotated } = normalizeRackDims(rack);
      const bayCount = Math.max(1, Number(rack.bays_count || rack.bay_count || rack.bays?.length) || 2);
      const levelCount = Math.max(1, Number(rack.levels_count || rack.level_count || rack.levels?.length) || 3);
      const posPerBay = Math.max(1, Number(rack.positions_per_bay || rack.slots_per_bay) || 2);

      const rackCode = String(rack.rack_code || rack.code || `R${rack.id}`).trim().toUpperCase();
      const aisleCode = String(rack.aisle_code || '').trim().toUpperCase();
      const rackMeta = { id: rack.id, rack_code: rackCode, code: rackCode, ...rack };

      const postThick = 0.08;
      const baseH = 0.08;
      const levelH = Math.max(0.5, (h - baseH) / levelCount);

      // Uprights at bay boundaries
      for (let b = 0; b <= bayCount; b++) {
        const frac = b / bayCount;
        const px1 = isRotated ? x + postThick / 2 : x + frac * w;
        const pz1 = isRotated ? z + frac * d : z + postThick / 2;
        const px2 = isRotated ? x + w - postThick / 2 : x + frac * w;
        const pz2 = isRotated ? z + frac * d : z + d - postThick / 2;

        dummy.position.set(px1, h / 2, pz1);
        dummy.scale.set(postThick, h, postThick);
        dummy.updateMatrix();
        uprightMatrices.push(dummy.matrix.clone());
        uprightRackMeta.push(rackMeta);

        dummy.position.set(px2, h / 2, pz2);
        dummy.scale.set(postThick, h, postThick);
        dummy.updateMatrix();
        uprightMatrices.push(dummy.matrix.clone());
        uprightRackMeta.push(rackMeta);
      }

      // Beams, Pallets & Slots per Level & Bay
      const baySpan = (isRotated ? d : w) / bayCount;
      const slotSpan = baySpan / posPerBay;
      const boxDepth = Math.max(0.3, (isRotated ? w : d) * 0.78);

      for (let lv = 0; lv < levelCount; lv++) {
        const yFloor = baseH + lv * levelH;

        // Horizontal shelf beam (front & back)
        const beamH = 0.07;
        if (!isRotated) {
          dummy.position.set(x + w / 2, yFloor, z + postThick / 2);
          dummy.scale.set(w, beamH, postThick);
          dummy.updateMatrix();
          beamMatrices.push(dummy.matrix.clone());

          dummy.position.set(x + w / 2, yFloor, z + d - postThick / 2);
          dummy.scale.set(w, beamH, postThick);
          dummy.updateMatrix();
          beamMatrices.push(dummy.matrix.clone());
        } else {
          dummy.position.set(x + postThick / 2, yFloor, z + d / 2);
          dummy.scale.set(postThick, beamH, d);
          dummy.updateMatrix();
          beamMatrices.push(dummy.matrix.clone());

          dummy.position.set(x + w - postThick / 2, yFloor, z + d / 2);
          dummy.scale.set(postThick, beamH, d);
          dummy.updateMatrix();
          beamMatrices.push(dummy.matrix.clone());
        }

        for (let b = 0; b < bayCount; b++) {
          const bayNumber = b + 1;
          const levelNumber = lv + 1;
          for (let p = 0; p < posPerBay; p++) {
            const positionNumber = p + 1;
            const offsetAlong = b * baySpan + (p + 0.5) * slotSpan;
            const sx = isRotated ? x + w / 2 : x + offsetAlong;
            const sz = isRotated ? z + offsetAlong : z + d / 2;

            const boxW = Math.max(0.25, (isRotated ? boxDepth : slotSpan * 0.82));
            const boxD = Math.max(0.25, (isRotated ? slotSpan * 0.82 : boxDepth));
            const boxH = Math.max(0.25, levelH * 0.68);

            const numericSuffix = `${pad2(bayNumber)}-${pad2(levelNumber)}-${pad2(positionNumber)}`;
            const baseSlotCode = `${rackCode}-B${bayNumber}-L${levelNumber}-P${positionNumber}`;
            const addressCode = aisleCode ? `${aisleCode}-${rackCode}-${numericSuffix}` : `${rackCode}-${numericSuffix}`;

            const isOccupied =
              occupiedIndex.hasAny &&
              (occupiedIndex.exactCodes.has(addressCode) ||
                occupiedIndex.exactCodes.has(baseSlotCode) ||
                occupiedIndex.exactCodes.has(numericSuffix) ||
                occupiedIndex.suffixCodes.has(numericSuffix) ||
                occupiedIndex.rackOnlyCodes.has(rackCode) ||
                (aisleCode && occupiedIndex.rackOnlyCodes.has(`${aisleCode}-${rackCode}`)) ||
                occupiedIndex.coordKeys.has(`${rack.id}:${bayNumber}:${levelNumber}:${positionNumber}`));

            const isHighlighted =
              highlightedSet.has(addressCode) ||
              highlightedSet.has(baseSlotCode) ||
              selectedKeys.has(`rack:${rack.id}`);

            // Pallet under occupied box
            if (isOccupied) {
              dummy.position.set(sx, yFloor + 0.08, sz);
              dummy.scale.set(boxW * 1.02, 0.08, boxD * 1.02);
              dummy.updateMatrix();
              palletMatrices.push(dummy.matrix.clone());
            }

            // Slot Box
            dummy.position.set(sx, yFloor + 0.12 + boxH / 2, sz);
            dummy.scale.set(boxW, boxH, boxD);
            dummy.updateMatrix();
            slotMatrices.push(dummy.matrix.clone());

            const baseHex = isHighlighted
              ? COLORS.boxSelected
              : isOccupied
                ? COLORS.boxOccupied
                : COLORS.boxEmpty;
            colorTmp.setHex(baseHex);
            slotColors.push(colorTmp.clone());
            slotMetas.push({
              addressCode,
              baseSlotCode,
              rackId: rack.id,
              rackCode,
              bayNumber,
              levelNumber,
              positionNumber,
              isOccupied,
            });
          }
        }
      }
    }

    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

    if (uprightMatrices.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: COLORS.upright });
      const mesh = new THREE.InstancedMesh(unitBoxGeo.clone(), mat, uprightMatrices.length);
      for (let i = 0; i < uprightMatrices.length; i++) mesh.setMatrixAt(i, uprightMatrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
      rackMeshRef.current = mesh;
      rackMetaByInstanceRef.current = uprightRackMeta;
    }

    if (beamMatrices.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: COLORS.beam });
      const mesh = new THREE.InstancedMesh(unitBoxGeo.clone(), mat, beamMatrices.length);
      for (let i = 0; i < beamMatrices.length; i++) mesh.setMatrixAt(i, beamMatrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    }

    if (palletMatrices.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: COLORS.pallet });
      const mesh = new THREE.InstancedMesh(unitBoxGeo.clone(), mat, palletMatrices.length);
      for (let i = 0; i < palletMatrices.length; i++) mesh.setMatrixAt(i, palletMatrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    }

    if (slotMatrices.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const mesh = new THREE.InstancedMesh(unitBoxGeo.clone(), mat, slotMatrices.length);
      for (let i = 0; i < slotMatrices.length; i++) {
        mesh.setMatrixAt(i, slotMatrices[i]);
        mesh.setColorAt(i, slotColors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      group.add(mesh);
      slotMeshRef.current = mesh;
      slotMetaListRef.current = slotMetas;
      slotBaseColorsRef.current = slotColors;
    }

    unitBoxGeo.dispose();

    // F. Active A* Route Line
    if (activeRoute && Array.isArray(activeRoute.points) && activeRoute.points.length >= 2) {
      const routePts = activeRoute.points.map(
        (pt) => new THREE.Vector3((Number(pt.x_mm ?? pt.x) || 0) * SCALE, 0.25, (Number(pt.y_mm ?? pt.y) || 0) * SCALE)
      );
      const routeGeo = new THREE.BufferGeometry().setFromPoints(routePts);
      group.add(new THREE.Line(routeGeo, new THREE.LineBasicMaterial({ color: COLORS.route, linewidth: 2 })));
    }

    requestRender();
  }, [snapshot, hiddenLayers, showGrid, showMeterGrid, showSlotGrid, slotConfig, occupiedIndex, highlightedSet, selectedKeys, activeRoute, whW, whD, requestRender]);

  // 3. Expose apiRef methods matching Warehouse3DCanvas
  useEffect(() => {
    if (!apiRef) return undefined;
    const zoom = (factor) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
      dir.multiplyScalar(factor > 0 ? 0.85 : 1.18);
      camera.position.copy(controls.target).add(dir);
      controls.update();
      requestRender();
    };
    const resetView = () => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const cx = whW / 2;
      const cz = whD / 2;
      const maxSpan = Math.max(whW, whD, 25);
      controls.target.set(cx, 0, cz);
      camera.position.set(cx + maxSpan * 0.55, maxSpan * 0.65, cz + maxSpan * 0.75);
      controls.update();
      requestRender();
    };
    const panBy = (dx, dy) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
      const stepScale = 0.08;
      const shift = new THREE.Vector3()
        .addScaledVector(right, -dx * stepScale)
        .addScaledVector(forward, dy * stepScale);
      camera.position.add(shift);
      controls.target.add(shift);
      controls.update();
      requestRender();
    };
    const orbitStep = (dYawDeg = 15, dPitchDeg = 0) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += THREE.MathUtils.degToRad(dYawDeg);
      spherical.phi = Math.max(0.1, Math.min(Math.PI / 2 - 0.05, spherical.phi + THREE.MathUtils.degToRad(dPitchDeg)));
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      controls.update();
      requestRender();
    };
    const focusEntity = (entity) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls || !entity) return;
      const ex = ((Number(entity.x_mm) || 0) + (Number(entity.length_mm || entity.width_mm) || 1000) / 2) * SCALE;
      const ez = ((Number(entity.y_mm) || 0) + (Number(entity.depth_mm || entity.length_mm) || 1000) / 2) * SCALE;
      controls.target.set(ex, 1.5, ez);
      camera.position.set(ex + 8, 9, ez + 10);
      controls.update();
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
  }, [apiRef, whW, whD, requestRender]);

  // 4. Raycasting Hover & Click (GPU-friendly, zero scene rebuild!)
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointerNdcRef = useRef(new THREE.Vector2());
  const lastHoverTimeRef = useRef(0);
  const pointerDownPosRef = useRef({ x: 0, y: 0 });
  const hoverColorTmp = useMemo(() => new THREE.Color(COLORS.boxHover), []);

  const handlePointerDown = (e) => {
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e) => {
    const now = performance.now();
    if (now - lastHoverTimeRef.current < 32) return;
    lastHoverTimeRef.current = now;

    const container = containerRef.current;
    const camera = cameraRef.current;
    const slotMesh = slotMeshRef.current;
    if (!container || !camera || !slotMesh) return;

    const rect = container.getBoundingClientRect();
    pointerNdcRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdcRef.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);
    const hits = raycasterRef.current.intersectObject(slotMesh, false);
    const nextIdx = hits.length > 0 && hits[0].instanceId !== undefined ? hits[0].instanceId : -1;

    if (hoveredInstanceRef.current !== nextIdx) {
      if (hoveredInstanceRef.current >= 0 && slotBaseColorsRef.current[hoveredInstanceRef.current]) {
        slotMesh.setColorAt(hoveredInstanceRef.current, slotBaseColorsRef.current[hoveredInstanceRef.current]);
      }
      hoveredInstanceRef.current = nextIdx;
      if (nextIdx >= 0) {
        slotMesh.setColorAt(nextIdx, hoverColorTmp);
      }
      if (slotMesh.instanceColor) slotMesh.instanceColor.needsUpdate = true;
      requestRender();
    }

    if (hoverTooltipRef.current) {
      if (nextIdx >= 0 && slotMetaListRef.current[nextIdx]) {
        const meta = slotMetaListRef.current[nextIdx];
        const left = Math.min(rect.width - 160, Math.max(8, e.clientX - rect.left + 14));
        const top = Math.max(8, e.clientY - rect.top - 32);
        hoverTooltipRef.current.textContent = meta.addressCode;
        hoverTooltipRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        hoverTooltipRef.current.style.display = 'block';
        container.style.cursor = 'pointer';
      } else {
        hoverTooltipRef.current.style.display = 'none';
        container.style.cursor = 'grab';
      }
    }
  };

  const handlePointerUp = (e) => {
    const dist = Math.hypot(e.clientX - pointerDownPosRef.current.x, e.clientY - pointerDownPosRef.current.y);
    if (dist > 5) return; // Dragged, not clicked

    const container = containerRef.current;
    const camera = cameraRef.current;
    if (!container || !camera) return;

    const rect = container.getBoundingClientRect();
    pointerNdcRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdcRef.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);

    if (slotMeshRef.current && onInspectLocation) {
      const slotHits = raycasterRef.current.intersectObject(slotMeshRef.current, false);
      if (slotHits.length > 0 && slotHits[0].instanceId !== undefined) {
        const meta = slotMetaListRef.current[slotHits[0].instanceId];
        if (meta) {
          onInspectLocation(meta.baseSlotCode || meta.addressCode);
          return;
        }
      }
    }

    if (rackMeshRef.current && onInspectRack) {
      const rackHits = raycasterRef.current.intersectObject(rackMeshRef.current, false);
      if (rackHits.length > 0 && rackHits[0].instanceId !== undefined) {
        const meta = rackMetaByInstanceRef.current[rackHits[0].instanceId];
        if (meta) {
          onInspectRack(meta);
        }
      }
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
      {/* Floating Slot Hover Tooltip */}
      <div
        ref={hoverTooltipRef}
        style={{
          display: 'none',
          position: 'absolute',
          top: 0,
          left: 0,
          zIndex: 20,
          pointerEvents: 'none',
          backgroundColor: 'rgba(25, 29, 23, 0.92)',
          color: '#ffffff',
          fontSize: '0.75rem',
          fontWeight: 600,
          padding: '4px 9px',
          borderRadius: '6px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
          whiteSpace: 'nowrap',
        }}
      />

      {/* Minimal HUD Badge + Switch to 2D */}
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
        <span style={{ fontWeight: 700, color: '#3e5510' }}>WebGL 3D</span>
        <span>• Drag: Orbit • Klik Kanan: Pan • Scroll: Zoom • WASD: Geser</span>
        {onSwitchTo2D && (
          <button
            type="button"
            onClick={onSwitchTo2D}
            style={{
              marginLeft: '6px',
              padding: '3px 9px',
              borderRadius: '6px',
              border: '1px solid #5c732b',
              backgroundColor: '#5c732b',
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
    </div>
  );
}

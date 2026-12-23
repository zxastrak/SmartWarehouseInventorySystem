import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Tampilan 3D interaktif (Three.js + OrbitControls via WebView) untuk denah gudang.
class Warehouse3DView extends StatefulWidget {
  final Map<String, dynamic>? layout;
  final String? inspectedNodeId;
  final int? inspectedBay;
  final int? inspectedLevel;
  final int? inspectedSlot;
  final List<Offset> routeWaypointsMm;
  final void Function(String rackCode, int bay, int level, int slot)? onSlotTap;

  const Warehouse3DView({
    super.key,
    required this.layout,
    this.inspectedNodeId,
    this.inspectedBay,
    this.inspectedLevel,
    this.inspectedSlot,
    this.routeWaypointsMm = const [],
    this.onSlotTap,
  });

  @override
  State<Warehouse3DView> createState() => Warehouse3DViewState();
}

class Warehouse3DViewState extends State<Warehouse3DView> {
  late final WebViewController _controller;
  bool _isLoading = true;

  void zoomIn() {
    _controller.runJavaScript('if (window.zoom3D) window.zoom3D(0.8);');
  }

  void zoomOut() {
    _controller.runJavaScript('if (window.zoom3D) window.zoom3D(1.25);');
  }

  void focusCenter() {
    _controller.runJavaScript('if (window.focus3D) window.focus3D();');
  }

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xfff8f9f5))
      ..addJavaScriptChannel(
        'SusunoBridge',
        onMessageReceived: (msg) {
          try {
            final data = jsonDecode(msg.message) as Map<String, dynamic>;
            final rackCode = (data['rackCode'] ?? '').toString();
            final bay = (data['bay'] as num?)?.toInt() ?? 1;
            final level = (data['level'] as num?)?.toInt() ?? 1;
            final slot = (data['slot'] as num?)?.toInt() ?? 1;
            if (rackCode.isNotEmpty) {
              widget.onSlotTap?.call(rackCode, bay, level, slot);
            }
          } catch (_) {}
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) {
              setState(() => _isLoading = false);
              _pushLayoutToWebView();
            }
          },
        ),
      )
      ..loadHtmlString(_buildHtml(), baseUrl: 'https://cdn.jsdelivr.net');
  }

  @override
  void didUpdateWidget(covariant Warehouse3DView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.layout != widget.layout ||
        oldWidget.inspectedNodeId != widget.inspectedNodeId ||
        oldWidget.inspectedBay != widget.inspectedBay ||
        oldWidget.inspectedLevel != widget.inspectedLevel ||
        oldWidget.inspectedSlot != widget.inspectedSlot ||
        oldWidget.routeWaypointsMm != widget.routeWaypointsMm) {
      _pushLayoutToWebView();
    }
  }

  void _pushLayoutToWebView() {
    if (_isLoading) return;
    final payload = jsonEncode({
      'layout': widget.layout ?? {},
      'inspectedNodeId': widget.inspectedNodeId,
      'inspectedBay': widget.inspectedBay,
      'inspectedLevel': widget.inspectedLevel,
      'inspectedSlot': widget.inspectedSlot,
      'route': widget.routeWaypointsMm.map((p) => {'xMm': p.dx, 'yMm': p.dy}).toList(),
    });
    _controller.runJavaScript('if (window.renderWarehouse) window.renderWarehouse($payload);');
  }

  String _buildHtml() {
    return '''
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0f1114; }
    #c { width: 100%; height: 100%; display: block; touch-action: none; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"></script>
</head>
<body>
  <canvas id="c"></canvas>
  <script>
    const canvas = document.getElementById('c');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1114);

    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 500);
    camera.position.set(14, 14, 16);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;

    window.zoom3D = function(factor) {
      const offset = camera.position.clone().sub(controls.target);
      const len = offset.length();
      const nextLen = Math.max(3, Math.min(45, len * factor));
      offset.setLength(nextLen);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };

    window.focus3D = function() {
      const t = window._userPos3D || { x: 0, z: 0 };
      controls.target.set(t.x, 0, t.z);
      camera.position.set(t.x + 6, 8, t.z + 7);
      controls.update();
    };

    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.9);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(12, 20, 10);
    dir.castShadow = true;
    scene.add(dir);

    const root = new THREE.Group();
    scene.add(root);

    function addLabelSprite(text, x, y, z, bg = '#1e293b', fg = '#ffffff') {
      if (!text) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = 'bold 28px sans-serif';
      const padX = 18;
      const w = Math.max(64, Math.ceil(ctx.measureText(text).width) + padX * 2);
      const h = 46;
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, 12);
      ctx.fill();
      ctx.font = 'bold 28px sans-serif';
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2);
      const tex = new THREE.CanvasTexture(canvas);
      const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(w / 85, h / 85, 1);
      sprite.renderOrder = 10;
      root.add(sprite);
    }

    window.renderWarehouse = function(data) {
      while (root.children.length > 0) root.remove(root.children[0]);
      const layout = data.layout || {};
      const wh = layout.warehouse || {};
      const whW = (wh.width_mm || 15000) / 1000;
      const whL = (wh.length_mm || 10000) / 1000;
      const cx = whW / 2;
      const cz = whL / 2;

      // Outer ground plane (area luar gudang agar tidak blank putih)
      const outerGeo = new THREE.PlaneGeometry(140, 140);
      const outerMat = new THREE.MeshStandardMaterial({ color: 0x0f1114, roughness: 0.95 });
      const outerGround = new THREE.Mesh(outerGeo, outerMat);
      outerGround.rotation.x = -Math.PI / 2;
      outerGround.position.y = -0.02;
      root.add(outerGround);

      // Floor
      const floorGeo = new THREE.PlaneGeometry(whW, whL);
      const floorMat = new THREE.MeshStandardMaterial({ color: 0x181b1f, roughness: 0.9 });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      root.add(floor);

      const floorEdges = new THREE.EdgesGeometry(floorGeo);
      const floorBorder = new THREE.LineSegments(
        floorEdges,
        new THREE.LineBasicMaterial({ color: 0x60b39f })
      );
      floorBorder.rotation.x = -Math.PI / 2;
      floorBorder.position.y = 0.015;
      root.add(floorBorder);

      // Grid lantai pas seukuran gudang (whW x whL)
      const gridPts = [];
      const halfW = whW / 2;
      const halfL = whL / 2;
      for (let x = 0; x <= whW + 0.001; x += 2) {
        const px = Math.min(x, whW) - halfW;
        gridPts.push(px, 0.01, -halfL, px, 0.01, halfL);
      }
      for (let z = 0; z <= whL + 0.001; z += 2) {
        const pz = Math.min(z, whL) - halfL;
        gridPts.push(-halfW, 0.01, pz, halfW, 0.01, pz);
      }
      const gridGeo = new THREE.BufferGeometry();
      gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
      const grid = new THREE.LineSegments(
        gridGeo,
        new THREE.LineBasicMaterial({ color: 0x24473e })
      );
      root.add(grid);

      // Aisles (bedakan jalan biasa, jalan forklift, dan jalan bersama)
      (layout.aisles || []).forEach(a => {
        const w = (a.width_mm || 1000) / 1000;
        const l = (a.length_mm || 1000) / 1000;
        const x = (a.x_mm || 0) / 1000 + w / 2 - cx;
        const z = (a.y_mm || 0) / 1000 + l / 2 - cz;
        const t = ((a.aisle_type || a.type || a.name || '') + '').toLowerCase();
        let aisleColor = 0x84cc16; // Jalan Biasa / Pejalan (Hijau)
        if (t.includes('forklift')) {
          aisleColor = 0xfacc15; // Jalan Forklift (Kuning)
        } else if (t.includes('shared') || t.includes('bersama')) {
          aisleColor = 0x2dd4bf; // Jalan Bersama (Tosca)
        }
        const geo = new THREE.BoxGeometry(w, 0.05, l);
        const mat = new THREE.MeshStandardMaterial({ color: aisleColor, roughness: 0.8 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, 0.03, z);
        root.add(mesh);
      });

      // Racks (dengan sekat bay & level agar posisi barang per slot terlihat jelas)
      (layout.racks || []).forEach(r => {
        const rot = r.rotation || 0;
        const isRot = rot === 90 || rot === 270;
        const len = (r.length_mm || 2000) / 1000;
        const dep = (r.depth_mm || 600) / 1000;
        const w = isRot ? dep : len;
        const l = isRot ? len : dep;
        const slots = Array.isArray(r.slots) ? r.slots : [];
        let maxBay = r.bay_count || r.bays_count || 0;
        let maxLevel = r.levels_count || 0;
        slots.forEach(s => {
          const sb = s.bay_number || s.bay || 1;
          const sl = s.level_number || s.level || 1;
          if (sb > maxBay) maxBay = sb;
          if (sl > maxLevel) maxLevel = sl;
        });
        const levels = Math.max(1, maxLevel || 3);
        const bays = Math.max(1, maxBay || Math.round(len));
        const levelH = 0.85;
        const x0 = (r.x_mm || 0) / 1000 - cx;
        const z0 = (r.y_mm || 0) / 1000 - cz;
        const code = (r.rack_code || '').toUpperCase();

        const uprightMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.4 });
        const beamMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4 });
        const totalH = levels * levelH;
        const bayW = (isRot ? l : w) / bays;

        // Tiang vertikal biru di setiap sekat bay
        for (let b = 0; b <= bays; b++) {
          const ux = isRot ? x0 : (x0 + bayW * b);
          const uz = isRot ? (z0 + bayW * b) : z0;
          const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, totalH, 0.06), uprightMat);
          p1.position.set(ux, totalH / 2, uz);
          root.add(p1);
          const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, totalH, 0.06), uprightMat);
          p2.position.set(isRot ? ux + w : ux, totalH / 2, isRot ? uz : uz + l);
          root.add(p2);
        }

        // Balok oranye horizontal per level
        for (let lv = 0; lv <= levels; lv++) {
          const by = lv * levelH + 0.04;
          const beamGeo = new THREE.BoxGeometry(isRot ? 0.05 : w, 0.06, isRot ? l : 0.05);
          const b1 = new THREE.Mesh(beamGeo, beamMat);
          b1.position.set(isRot ? x0 : x0 + w / 2, by, isRot ? z0 + l / 2 : z0);
          root.add(b1);
          const b2 = new THREE.Mesh(beamGeo, beamMat);
          b2.position.set(isRot ? x0 + w : x0 + w / 2, by, isRot ? z0 + l / 2 : z0 + l);
          root.add(b2);
        }

        // Kotak barang / slot per bay, level, dan kedalaman (sinkron dengan Warehouse3DCanvas.jsx)
        const isMerged = Boolean(r.merge_slots);
        const slotDepthMm = Number(r.slot_depth_mm) || Number(layout.slot_depth_mm) || 500;
        const shortDimMm = r.depth_mm || 600;
        const hasExplicitDepthUnit = Number(r.slot_depth_mm) > 0 || r.merge_slots !== undefined;
        const depthSlots = isMerged
            ? 1
            : (slots.length > 0
                ? Math.max(1, Math.round(slots.length / (bays * levels)))
                : (hasExplicitDepthUnit
                    ? Math.max(1, Math.round(shortDimMm / Math.max(100, slotDepthMm)))
                    : Math.max(1, r.depth_slots || r.slots_per_bay || r.slot_rows || 1)));
        const occupiedSlots = Array.isArray(layout.occupied_slots) ? layout.occupied_slots : [];
        const pad2 = n => String(n).padStart(2, '0');
        const aisleList = Array.isArray(r.aisle_access) ? r.aisle_access : [];
        const primaryAisle = aisleList.find(a => a.is_primary) || aisleList[0];
        const aisleCode = String((primaryAisle && primaryAisle.aisle_code) || r.aisle_code || '').trim().toUpperCase();

        for (let b = 0; b < bays; b++) {
          for (let lv = 0; lv < levels; lv++) {
            for (let ds = 0; ds < depthSlots; ds++) {
              const slotW = isRot ? (w / depthSlots) * 0.84 : bayW * 0.84;
              const slotL = isRot ? bayW * 0.84 : (l / depthSlots) * 0.84;
              const slotH = levelH * 0.76;
              const sx = isRot
                  ? (x0 + (w / depthSlots) * (ds + 0.5))
                  : (x0 + bayW * (b + 0.5));
              const sz = isRot
                  ? (z0 + bayW * (b + 0.5))
                  : (z0 + (l / depthSlots) * (ds + 0.5));
              const sy = lv * levelH + slotH / 2 + 0.07;

              const bayNum = b + 1;
              const lvNum = lv + 1;
              const posNum = ds + 1;
              const slotSeg = 'B' + pad2(bayNum) + '-L' + pad2(lvNum) + '-P' + pad2(posNum);
              const numSeg = pad2(bayNum) + '-' + pad2(lvNum) + '-' + pad2(posNum);
              const baseSlotCode = code + '-' + slotSeg;
              const numSlotSuffix = code + '-' + numSeg;
              const fullSlotCode = aisleCode ? (aisleCode + '-' + baseSlotCode) : baseSlotCode;
              const isSlotOccupied = occupiedSlots.some(s => {
                const sCode = String(s.location_code || s.address_code || s.code || s.slot_code || '').trim().toUpperCase();
                if (sCode) {
                  if (sCode === fullSlotCode || sCode === baseSlotCode || sCode === numSlotSuffix || sCode.endsWith('-' + numSlotSuffix)) return true;
                  const hasSlotSeg = /-(?:B\\d+-L\\d+-P\\d+|\\d{2}-\\d{2}-\\d{2})\$/i.test(sCode);
                  const hasCoords = Boolean(s.bay_number || s.level_number || s.position_number);
                  if (!hasSlotSeg && !hasCoords) {
                    if (sCode === code || (aisleCode && sCode === aisleCode + '-' + code)) return true;
                  }
                }
                return String(s.rack_id) === String(r.id) &&
                  Number(s.bay_number) === bayNum &&
                  Number(s.level_number) === lvNum &&
                  Number(s.position_number) === posNum;
              });

              const isRackSel = data.inspectedNodeId && code === data.inspectedNodeId.toUpperCase();
              const isSlotSel = isRackSel &&
                  (!data.inspectedBay || bayNum === data.inspectedBay) &&
                  (!data.inspectedLevel || lvNum === data.inspectedLevel) &&
                  (!data.inspectedSlot || posNum === data.inspectedSlot);
              const slotColor = isSlotSel ? 0xe11d48 : 0xd4a373;

              const boxGeo = new THREE.BoxGeometry(slotW, slotH, slotL);
              const boxMat = new THREE.MeshStandardMaterial({
                color: slotColor,
                roughness: 0.65,
                transparent: !isSlotSel && !isSlotOccupied,
                opacity: (isSlotSel || isSlotOccupied) ? 1.0 : 0.16,
              });
              const box = new THREE.Mesh(boxGeo, boxMat);
              box.position.set(sx, sy, sz);
              box.userData = { rackCode: code, bay: bayNum, level: lvNum, slot: posNum };
              root.add(box);
            }
          }
        }
        if (code) {
          addLabelSprite(code, x0 + w / 2, totalH + 0.45, z0 + l / 2, '#1e293b', '#ffffff');
        }
      });

      // Layout Objects (Docks / Doors)
      const objs = layout.layout_objects || layout.layoutObjects || [];
      objs.forEach(o => {
        const w = (o.width_mm || 1500) / 1000;
        const l = (o.length_mm || 1500) / 1000;
        const x = (o.x_mm || 0) / 1000 + w / 2 - cx;
        const z = (o.y_mm || 0) / 1000 + l / 2 - cz;
        const type = (o.object_type || '').toLowerCase();
        const color = type.startsWith('door') ? 0x3b82f6 : 0xf97316;
        const h = type.startsWith('door') ? 2.2 : 0.15;
        const geo = new THREE.BoxGeometry(w, h, l);
        const mat = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.85 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, h / 2, z);
        const objLabel = (o.name || o.label || (type.startsWith('door') ? 'Pintu / Dok' : 'Area')).toString();
        const objId = type.startsWith('door')
            ? ('DOOR_' + (o.id || objLabel))
            : ('OBJ_' + (o.id || objLabel));
        mesh.userData = { rackCode: objId, bay: 1, level: 1, slot: 1 };
        root.add(mesh);
        addLabelSprite(objLabel, x, h + 0.45, z, type.startsWith('door') ? '#1d4ed8' : '#b45309', '#ffffff');
      });

      // Penanda posisi pengguna (titik biru 3D di Pintu Masuk / Dok utama)
      const doorObj = objs.find(o => (o.object_type || '').toLowerCase().startsWith('door')) || objs[0];
      if (doorObj) {
        const dw = (doorObj.width_mm || 1500) / 1000;
        const dl = (doorObj.length_mm || 1500) / 1000;
        const ux = (doorObj.x_mm || 0) / 1000 + dw / 2 - cx;
        const uz = (doorObj.y_mm || 0) / 1000 + dl / 2 - cz;
        window._userPos3D = { x: ux, z: uz };
        const ringGeo = new THREE.RingGeometry(0.35, 0.55, 24);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, transparent: true, opacity: 0.4 });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(ux, 0.08, uz);
        root.add(ring);

        const pinGeo = new THREE.SphereGeometry(0.32, 20, 20);
        const pinMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3 });
        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.position.set(ux, 0.45, uz);
        root.add(pin);
      }

      // Garis rute navigasi 3D
      const routePts = data.route || [];
      if (routePts.length >= 2) {
        const vecs = routePts.map(p => new THREE.Vector3((p.xMm || 0) / 1000 - cx, 0.12, (p.yMm || 0) / 1000 - cz));
        const curve = new THREE.CurvePath();
        for (let i = 0; i < vecs.length - 1; i++) {
          curve.add(new THREE.LineCurve3(vecs[i], vecs[i + 1]));
        }
        const tubeGeo = new THREE.TubeGeometry(curve, Math.max(8, vecs.length * 4), 0.11, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.35 });
        root.add(new THREE.Mesh(tubeGeo, tubeMat));
      }
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = null;
    canvas.addEventListener('pointerdown', e => { downPos = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', e => {
      if (!downPos) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (dist > 8) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(root.children, true);
      for (const h of hits) {
        if (h.object && h.object.userData && h.object.userData.rackCode) {
          if (window.SusunoBridge) {
            window.SusunoBridge.postMessage(JSON.stringify(h.object.userData));
          }
          break;
        }
      }
    });

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    function animate() {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();
  </script>
</body>
</html>
''';
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        WebViewWidget(controller: _controller),
        if (_isLoading)
          const Center(
            child: CircularProgressIndicator(),
          ),
      ],
    );
  }
}

import 'dart:collection';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/material.dart';

/// Hasil resolusi kode lokasi (Rak, Slot, Dok, atau Pintu) ke koordinat fisik (mm).
class ResolvedLocation {
  final String nodeId;
  final String label;
  final Offset centerMm;
  final Offset accessMm;
  final int? bay;
  final int? level;
  final int? slot;

  const ResolvedLocation({
    required this.nodeId,
    required this.label,
    required this.centerMm,
    required this.accessMm,
    this.bay,
    this.level,
    this.slot,
  });
}

/// Hasil kalkulasi rute A* pada matriks 50cm x 50cm.
class WarehousePathResult {
  final bool found;
  final List<Offset> waypointsMm;
  final double distanceMeters;
  final int turns;
  final List<String> directions;
  final String? errorMessage;

  const WarehousePathResult({
    required this.found,
    required this.waypointsMm,
    required this.distanceMeters,
    required this.turns,
    required this.directions,
    this.errorMessage,
  });

  factory WarehousePathResult.unreachable(String message) {
    return WarehousePathResult(
      found: false,
      waypointsMm: const [],
      distanceMeters: 0.0,
      turns: 0,
      directions: [message],
      errorMessage: message,
    );
  }
}

/// Representasi matriks biner 50cm x 50cm (500mm x 500mm):
/// 1 = jalan (walkable), 0 = selain jalan (rak, dinding, area kosong non-lorong).
class WarehouseMatrix {
  static const double cellSizeMm = 500.0;

  final int cols;
  final int rows;
  final double widthMm;
  final double lengthMm;
  final Uint8List grid;
  final List<String?> aisleNames;
  final bool isForklift;

  WarehouseMatrix._({
    required this.cols,
    required this.rows,
    required this.widthMm,
    required this.lengthMm,
    required this.grid,
    required this.aisleNames,
    required this.isForklift,
  });

  factory WarehouseMatrix.fromLayout(
    Map<String, dynamic>? layout, {
    bool isForklift = false,
  }) {
    final warehouse = layout?['warehouse'] as Map<String, dynamic>? ?? {};
    final whW = (warehouse['width_mm'] as num?)?.toDouble() ?? 15000.0;
    final whL = (warehouse['length_mm'] as num?)?.toDouble() ?? 10000.0;

    final cols = math.max(1, (whW / cellSizeMm).ceil());
    final rows = math.max(1, (whL / cellSizeMm).ceil());
    final grid = Uint8List(cols * rows); // Default 0 (blocked)
    final aisleNames = List<String?>.filled(cols * rows, null);

    final aisles =
        (layout?['aisles'] as List?)?.cast<Map<String, dynamic>>() ?? const [];

    for (final a in aisles) {
      if (a['retired_at'] != null) continue;
      final ax = (a['x_mm'] as num?)?.toDouble() ?? 0.0;
      final ay = (a['y_mm'] as num?)?.toDouble() ?? 0.0;
      final aw = (a['width_mm'] as num?)?.toDouble() ?? 1000.0;
      final al = (a['length_mm'] as num?)?.toDouble() ?? 1000.0;

      if (isForklift) {
        final minDim = math.min(aw, al);
        if (minDim < 3000.0) continue;
      }

      final code = (a['aisle_code'] ?? '').toString().trim();
      final name = (a['name'] ?? '').toString().trim();
      final label = code.isNotEmpty
          ? (name.isNotEmpty ? '$code ($name)' : code)
          : (name.isNotEmpty ? name : 'Lorong');

      final c0 = (ax / cellSizeMm).floor().clamp(0, cols - 1);
      final c1 = ((ax + aw - 1) / cellSizeMm).floor().clamp(0, cols - 1);
      final r0 = (ay / cellSizeMm).floor().clamp(0, rows - 1);
      final r1 = ((ay + al - 1) / cellSizeMm).floor().clamp(0, rows - 1);

      for (int r = r0; r <= r1; r++) {
        final rowOffset = r * cols;
        for (int c = c0; c <= c1; c++) {
          grid[rowOffset + c] = 1;
          aisleNames[rowOffset + c] = label;
        }
      }
    }

    // Pastikan seluruh rak aktif bernilai 0 (tidak dapat ditembus)
    final racks =
        (layout?['racks'] as List?)?.cast<Map<String, dynamic>>() ?? const [];
    for (final r in racks) {
      if (r['retired_at'] != null) continue;
      final rx = (r['x_mm'] as num?)?.toDouble() ?? 0.0;
      final ry = (r['y_mm'] as num?)?.toDouble() ?? 0.0;
      final rot = (r['rotation'] as num?)?.toInt() ?? 0;
      final isRot = rot == 90 || rot == 270;
      final len = (r['length_mm'] as num?)?.toDouble() ?? 2000.0;
      final dep = (r['depth_mm'] as num?)?.toDouble() ?? 600.0;
      final rw = isRot ? dep : len;
      final rl = isRot ? len : dep;

      final c0 = (rx / cellSizeMm).floor().clamp(0, cols - 1);
      final c1 = ((rx + rw - 1) / cellSizeMm).floor().clamp(0, cols - 1);
      final r0 = (ry / cellSizeMm).floor().clamp(0, rows - 1);
      final r1 = ((ry + rl - 1) / cellSizeMm).floor().clamp(0, rows - 1);

      for (int rr = r0; rr <= r1; rr++) {
        final rowOffset = rr * cols;
        for (int cc = c0; cc <= c1; cc++) {
          grid[rowOffset + cc] = 0;
        }
      }
    }

    // Pastikan objek penghalang (pillar, wall, obstacle) bernilai 0
    final layoutObjects =
        ((layout?['layout_objects'] ?? layout?['layoutObjects']) as List?)
            ?.cast<Map<String, dynamic>>() ??
        const [];
    for (final o in layoutObjects) {
      final type = (o['object_type'] ?? '').toString().toLowerCase();
      if (type != 'pillar' && type != 'wall' && type != 'obstacle') continue;
      final ox = (o['x_mm'] as num?)?.toDouble() ?? 0.0;
      final oy = (o['y_mm'] as num?)?.toDouble() ?? 0.0;
      final ow = (o['width_mm'] as num?)?.toDouble() ?? 500.0;
      final ol = (o['length_mm'] as num?)?.toDouble() ?? 500.0;

      final c0 = (ox / cellSizeMm).floor().clamp(0, cols - 1);
      final c1 = ((ox + ow - 1) / cellSizeMm).floor().clamp(0, cols - 1);
      final r0 = (oy / cellSizeMm).floor().clamp(0, rows - 1);
      final r1 = ((oy + ol - 1) / cellSizeMm).floor().clamp(0, rows - 1);

      for (int rr = r0; rr <= r1; rr++) {
        final rowOffset = rr * cols;
        for (int cc = c0; cc <= c1; cc++) {
          grid[rowOffset + cc] = 0;
        }
      }
    }

    return WarehouseMatrix._(
      cols: cols,
      rows: rows,
      widthMm: whW,
      lengthMm: whL,
      grid: grid,
      aisleNames: aisleNames,
      isForklift: isForklift,
    );
  }

  bool isWalkable(int col, int row) {
    if (col < 0 || col >= cols || row < 0 || row >= rows) return false;
    return grid[row * cols + col] == 1;
  }

  int toCol(double xMm) => (xMm / cellSizeMm).floor().clamp(0, cols - 1);
  int toRow(double yMm) => (yMm / cellSizeMm).floor().clamp(0, rows - 1);

  Offset cellCenterMm(int col, int row) => Offset(
    (col + 0.5) * cellSizeMm,
    (row + 0.5) * cellSizeMm,
  );

  /// Mencari sel jalan (1) terdekat dari koordinat target menggunakan BFS terbatas.
  int? findNearestWalkableCell(double xMm, double yMm, {int maxRadiusCells = 12}) {
    final startC = toCol(xMm);
    final startR = toRow(yMm);
    final startIdx = startR * cols + startC;
    if (grid[startIdx] == 1) return startIdx;

    final visited = Uint8List(cols * rows);
    final queue = Queue<int>()..add(startIdx);
    visited[startIdx] = 1;

    const dCols = [1, -1, 0, 0];
    const dRows = [0, 0, 1, -1];

    while (queue.isNotEmpty) {
      final curr = queue.removeFirst();
      final cc = curr % cols;
      final cr = curr ~/ cols;

      if ((cc - startC).abs() + (cr - startR).abs() >= maxRadiusCells) {
        continue;
      }

      for (int d = 0; d < 4; d++) {
        final nc = cc + dCols[d];
        final nr = cr + dRows[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        final nIdx = nr * cols + nc;
        if (visited[nIdx] == 1) continue;
        if (grid[nIdx] == 1) return nIdx;
        visited[nIdx] = 1;
        queue.add(nIdx);
      }
    }
    return null;
  }
}

/// Engine Pathfinding A* berbasis matriks 50cm x 50cm untuk peta Mobile SUSUNO.
class WarehousePathfinder {
  /// Mengidentifikasi kode lokasi (Rak, Slot, Dok, Pintu) menjadi koordinat fisik (mm).
  static ResolvedLocation? resolveLocation(
    String? rawCode,
    Map<String, dynamic>? layout, {
    List<Map<String, dynamic>> storageLocations = const [],
  }) {
    if (rawCode == null || rawCode.trim().isEmpty || layout == null) {
      return null;
    }
    final code = rawCode.trim().toUpperCase();
    final layoutObjects =
        ((layout['layout_objects'] ?? layout['layoutObjects']) as List?)
            ?.cast<Map<String, dynamic>>() ??
        const [];

    // 1. Cek Dok & Pintu
    final dokMatch = RegExp(r'^DOK-0*(\d+)$').firstMatch(code);
    final dockObjects = <Map<String, dynamic>>[];
    for (int i = 0; i < layoutObjects.length; i++) {
      final o = layoutObjects[i];
      final type = (o['object_type'] ?? '').toString().toLowerCase();
      if (type != 'dock' && !type.startsWith('door')) continue;
      if (type == 'dock') dockObjects.add(o);

      final objId = (o['id'] as num?)?.toInt() ?? (i + 1);
      final name = (o['name'] ?? '').toString().trim();
      final objCode = (o['code'] ?? o['object_code'] ?? '')
          .toString()
          .trim()
          .toUpperCase();
      final doorId = name.toUpperCase().replaceAll(' ', '-');

      bool matched = code == objCode || code == name.toUpperCase() || code == doorId;
      if (!matched && type == 'dock') {
        final normalizedDok = 'DOK-$objId';
        final paddedDok = 'DOK-${objId.toString().padLeft(2, '0')}';
        if (code == normalizedDok ||
            code == paddedDok ||
            (dokMatch != null && int.tryParse(dokMatch.group(1)!) == objId)) {
          matched = true;
        }
      }

      if (matched) {
        final whL =
            ((layout['warehouse'] as Map<String, dynamic>?)?['length_mm']
                    as num?)
                ?.toDouble() ??
            double.infinity;
        final ox = (o['x_mm'] as num?)?.toDouble() ?? 0.0;
        final oy = (o['y_mm'] as num?)?.toDouble() ?? 0.0;
        final ow = (o['width_mm'] as num?)?.toDouble() ?? 3000.0;
        final ol = (o['length_mm'] as num?)?.toDouble() ?? 3000.0;
        final center = Offset(ox + ow / 2, oy + ol / 2);
        final dockBottomBlocked = oy + ol + 450.0 >= whL;
        final access = type == 'dock'
            ? Offset(
                ox + ow / 2,
                dockBottomBlocked ? math.max(0.0, oy - 450.0) : oy + ol + 450.0,
              )
            : Offset(math.max(0.0, ox - 450.0), oy + ol / 2);
        return ResolvedLocation(
          nodeId: type == 'dock' ? 'DOK-$objId' : doorId,
          label: name.isNotEmpty ? name : (type == 'dock' ? 'Dok $objId' : 'Pintu'),
          centerMm: center,
          accessMm: access,
        );
      }
    }

    // Fallback: jika kode DOK-N tidak cocok dengan primary key id di DB, cocokkan ke urutan dok ke-N
    if (dokMatch != null && dockObjects.isNotEmpty) {
      final whL =
          ((layout['warehouse'] as Map<String, dynamic>?)?['length_mm']
                  as num?)
              ?.toDouble() ??
          double.infinity;
      final dokNum = int.tryParse(dokMatch.group(1)!) ?? 1;
      final idx = (dokNum - 1).clamp(0, dockObjects.length - 1);
      final o = dockObjects[idx];
      final objId = (o['id'] as num?)?.toInt() ?? (idx + 1);
      final name = (o['name'] ?? 'Dok $dokNum').toString().trim();
      final ox = (o['x_mm'] as num?)?.toDouble() ?? 0.0;
      final oy = (o['y_mm'] as num?)?.toDouble() ?? 0.0;
      final ow = (o['width_mm'] as num?)?.toDouble() ?? 3000.0;
      final ol = (o['length_mm'] as num?)?.toDouble() ?? 3000.0;
      final dockBottomBlocked = oy + ol + 450.0 >= whL;
      return ResolvedLocation(
        nodeId: 'DOK-$objId',
        label: name.isNotEmpty ? name : 'Dok $dokNum',
        centerMm: Offset(ox + ow / 2, oy + ol / 2),
        accessMm: Offset(
          ox + ow / 2,
          dockBottomBlocked ? math.max(0.0, oy - 450.0) : oy + ol + 450.0,
        ),
      );
    }

    // 2. Cek Rak & Slot
    final racks =
        (layout['racks'] as List?)?.cast<Map<String, dynamic>>() ?? const [];
    int? targetRackId;
    int? bay;
    int? level;
    int? slot;

    for (final loc in storageLocations) {
      final locCode =
          (loc['location_code'] ?? '').toString().trim().toUpperCase();
      if (locCode == code) {
        targetRackId = (loc['rack_id'] as num?)?.toInt();
        bay = (loc['bay_number'] as num?)?.toInt();
        level = (loc['level_number'] as num?)?.toInt();
        slot = (loc['slot_number'] as num?)?.toInt();
        break;
      }
    }

    final slotRegex = RegExp(r'^(.+?)-B(\d+)-L(\d+)-P(\d+)$');
    final slotMatch = slotRegex.firstMatch(code);
    final String rackPrefixCandidate =
        slotMatch != null ? slotMatch.group(1)! : code;
    if (slotMatch != null) {
      bay ??= int.tryParse(slotMatch.group(2)!);
      level ??= int.tryParse(slotMatch.group(3)!);
      slot ??= int.tryParse(slotMatch.group(4)!);
    }

    Map<String, dynamic>? matchedRack;
    for (final r in racks) {
      if (r['retired_at'] != null) continue;
      final rId = (r['id'] as num?)?.toInt();
      final rCode =
          (r['rack_code'] ?? '').toString().trim().toUpperCase();
      if (targetRackId != null && rId == targetRackId) {
        matchedRack = r;
        break;
      }
      if (rCode.isNotEmpty &&
          (rCode == code ||
              rCode == rackPrefixCandidate ||
              code.startsWith('$rCode-'))) {
        matchedRack = r;
        break;
      }
    }

    if (matchedRack == null) return null;

    final rCode = (matchedRack['rack_code'] ?? '').toString().trim().toUpperCase();
    final rx = (matchedRack['x_mm'] as num?)?.toDouble() ?? 0.0;
    final ry = (matchedRack['y_mm'] as num?)?.toDouble() ?? 0.0;
    final rot = (matchedRack['rotation'] as num?)?.toInt() ?? 0;
    final isRot = rot == 90 || rot == 270;
    final len = (matchedRack['length_mm'] as num?)?.toDouble() ?? 2000.0;
    final dep = (matchedRack['depth_mm'] as num?)?.toDouble() ?? 600.0;
    final rw = isRot ? dep : len;
    final rl = isRot ? len : dep;

    // Tentukan sisi akses dari aisle_access / access_side
    final aisleAccess =
        (matchedRack['aisle_access'] as List?)?.cast<Map<String, dynamic>>() ??
            const [];
    final primaryAccess = aisleAccess.firstWhere(
      (a) => a['is_primary'] == true || a['is_primary'] == 1,
      orElse: () => aisleAccess.isNotEmpty ? aisleAccess.first : const {},
    );
    final accessSide =
        (primaryAccess['access_side'] ?? matchedRack['access_side'] ?? 'bottom')
            .toString()
            .toLowerCase();

    final bays = math.max(
      1,
      ((matchedRack['bay_count'] ?? matchedRack['bays_count']) as num?)
              ?.toInt() ??
          (len / 1000).round(),
    );
    final bayIdx = ((bay ?? 1) - 1).clamp(0, bays - 1);
    final bayFrac = bay != null ? (bayIdx + 0.5) / bays : 0.5;
    const double marginMm = 450.0;

    Offset centerMm;
    Offset accessMm;

    if (isRot) {
      final posY = ry + rl * bayFrac;
      final posX = rx + rw * 0.5;
      centerMm = Offset(posX, posY);
      if (accessSide == 'left') {
        accessMm = Offset(math.max(0.0, rx - marginMm), posY);
      } else {
        accessMm = Offset(rx + rw + marginMm, posY);
      }
    } else {
      final posX = rx + rw * bayFrac;
      final posY = ry + rl * 0.5;
      centerMm = Offset(posX, posY);
      if (accessSide == 'top') {
        accessMm = Offset(posX, math.max(0.0, ry - marginMm));
      } else {
        accessMm = Offset(posX, ry + rl + marginMm);
      }
    }

    return ResolvedLocation(
      nodeId: rCode,
      label: 'Rak $rCode',
      centerMm: centerMm,
      accessMm: accessMm,
      bay: bay,
      level: level,
      slot: slot,
    );
  }

  /// Menghitung rute terdekat menggunakan algoritma A* pada matriks biner 50cm.
  static WarehousePathResult findPath({
    required Map<String, dynamic>? layout,
    required String fromCode,
    required String toCode,
    bool isForklift = false,
    List<Map<String, dynamic>> storageLocations = const [],
  }) {
    if (layout == null) {
      return WarehousePathResult.unreachable(
        'Data denah gudang belum tersedia.',
      );
    }

    final startLoc = resolveLocation(
      fromCode,
      layout,
      storageLocations: storageLocations,
    );
    if (startLoc == null) {
      return WarehousePathResult.unreachable(
        'Titik asal "$fromCode" tidak ditemukan di denah gudang.',
      );
    }

    final destLoc = resolveLocation(
      toCode,
      layout,
      storageLocations: storageLocations,
    );
    if (destLoc == null) {
      return WarehousePathResult.unreachable(
        'Titik tujuan "$toCode" tidak ditemukan di denah gudang.',
      );
    }

    final matrix = WarehouseMatrix.fromLayout(layout, isForklift: isForklift);
    final startIdx = matrix.findNearestWalkableCell(
      startLoc.accessMm.dx,
      startLoc.accessMm.dy,
    );
    final goalIdx = matrix.findNearestWalkableCell(
      destLoc.accessMm.dx,
      destLoc.accessMm.dy,
    );

    if (startIdx == null || goalIdx == null) {
      return WarehousePathResult.unreachable(
        isForklift
            ? 'Tidak ada jalur Forklift (>= 3m) yang menjangkau lokasi ini.'
            : 'Tidak ada sel jalan (1) yang menjangkau lokasi ini.',
      );
    }

    if (startIdx == goalIdx) {
      return WarehousePathResult(
        found: true,
        waypointsMm: [startLoc.centerMm, destLoc.centerMm],
        distanceMeters: 0.5,
        turns: 0,
        directions: [
          'Anda sudah berada di dekat ${destLoc.label}.',
        ],
      );
    }

    final cols = matrix.cols;
    final rows = matrix.rows;
    final totalCells = cols * rows;
    final goalC = goalIdx % cols;
    final goalR = goalIdx ~/ cols;

    final gScore = Float64List(totalCells)..fillRange(0, totalCells, double.infinity);
    final parent = Int32List(totalCells)..fillRange(0, totalCells, -1);
    final closed = Uint8List(totalCells);
    final open = _AStarMinHeap();

    double heuristic(int idx) {
      final c = idx % cols;
      final r = idx ~/ cols;
      return ((c - goalC).abs() + (r - goalR).abs()) * WarehouseMatrix.cellSizeMm;
    }

    gScore[startIdx] = 0.0;
    open.push(startIdx, heuristic(startIdx), 0.0);

    const dCols = [1, -1, 0, 0];
    const dRows = [0, 0, 1, -1];
    bool found = false;

    while (open.isNotEmpty) {
      final current = open.pop();
      final currIdx = current.index;

      if (currIdx == goalIdx) {
        found = true;
        break;
      }

      if (closed[currIdx] == 1) continue;
      closed[currIdx] = 1;

      final cc = currIdx % cols;
      final cr = currIdx ~/ cols;
      final prevIdx = parent[currIdx];
      final prevDc = prevIdx != -1 ? cc - (prevIdx % cols) : 0;
      final prevDr = prevIdx != -1 ? cr - (prevIdx ~/ cols) : 0;

      for (int d = 0; d < 4; d++) {
        final nc = cc + dCols[d];
        final nr = cr + dRows[d];
        if (!matrix.isWalkable(nc, nr)) continue;

        final nIdx = nr * cols + nc;
        if (closed[nIdx] == 1) continue;

        double stepCost = WarehouseMatrix.cellSizeMm;

        // Penalti belokan ringan agar rute lurus dan tidak zig-zag
        if (prevIdx != -1 && (dCols[d] != prevDc || dRows[d] != prevDr)) {
          stepCost += 120.0;
        }

        final tentativeG = gScore[currIdx] + stepCost;
        if (tentativeG < gScore[nIdx]) {
          parent[nIdx] = currIdx;
          gScore[nIdx] = tentativeG;
          open.push(nIdx, tentativeG + heuristic(nIdx), tentativeG);
        }
      }
    }

    if (!found) {
      return WarehousePathResult.unreachable(
        isForklift
            ? 'Rute Forklift tidak terhubung ke ${destLoc.label}.'
            : 'Tidak ada jalur lorong yang menghubungkan ${startLoc.label} ke ${destLoc.label}.',
      );
    }

    // Rekonstruksi sel jalur dari startIdx -> goalIdx
    final cellPath = <int>[];
    int cur = goalIdx;
    while (cur != -1) {
      cellPath.add(cur);
      cur = parent[cur];
    }
    final orderedCells = cellPath.reversed.toList();

    final rawWaypoints = <Offset>[
      for (final idx in orderedCells)
        matrix.cellCenterMm(idx % cols, idx ~/ cols),
    ];
    final simplified = _simplifyCollinear(rawWaypoints);

    // Hitung jarak aktual (0.5m per langkah sel + jarak akses awal/akhir)
    final cellDistanceM =
        (orderedCells.length - 1) * (WarehouseMatrix.cellSizeMm / 1000.0);
    final distanceMeters = math.max(0.5, cellDistanceM);
    final turns = math.max(0, simplified.length - 2);
    final directions = _buildDirections(
      startLoc: startLoc,
      destLoc: destLoc,
      simplified: simplified,
      orderedCells: orderedCells,
      matrix: matrix,
    );

    return WarehousePathResult(
      found: true,
      waypointsMm: simplified,
      distanceMeters: distanceMeters,
      turns: turns,
      directions: directions,
    );
  }

  static List<Offset> _simplifyCollinear(List<Offset> raw) {
    if (raw.length <= 2) return raw;
    final res = <Offset>[raw.first];
    for (int i = 1; i < raw.length - 1; i++) {
      final a = res.last;
      final b = raw[i];
      final c = raw[i + 1];
      final ab = b - a;
      final bc = c - b;
      final cross = (ab.dx * bc.dy - ab.dy * bc.dx).abs();
      if (cross > 1.0) {
        res.add(b);
      }
    }
    res.add(raw.last);
    return res;
  }

  static List<String> _buildDirections({
    required ResolvedLocation startLoc,
    required ResolvedLocation destLoc,
    required List<Offset> simplified,
    required List<int> orderedCells,
    required WarehouseMatrix matrix,
  }) {
    final steps = <String>['Mulai dari ${startLoc.label}'];
    if (simplified.length < 2) {
      steps.add('Tiba di ${destLoc.label}');
      return steps;
    }

    for (int i = 0; i < simplified.length - 1; i++) {
      final seg = simplified[i + 1] - simplified[i];
      final meters = (seg.distance / 1000.0).toStringAsFixed(1);
      final midPt = Offset(
        (simplified[i].dx + simplified[i + 1].dx) / 2,
        (simplified[i].dy + simplified[i + 1].dy) / 2,
      );
      final aisleName =
          matrix.aisleNames[matrix.toRow(midPt.dy) * matrix.cols + matrix.toCol(midPt.dx)] ??
              'Lorong';
      steps.add('Lurus di $aisleName sejauh $meters m');

      if (i < simplified.length - 2) {
        final nextSeg = simplified[i + 2] - simplified[i + 1];
        final cross = seg.dx * nextSeg.dy - seg.dy * nextSeg.dx;
        if (cross.abs() > 1.0) {
          steps.add(cross < 0 ? 'Belok Kiri' : 'Belok Kanan');
        }
      }
    }

    steps.add('Tiba di ${destLoc.label}');
    return steps;
  }
}

class _HeapItem {
  final int index;
  final double f;
  final double g;

  const _HeapItem(this.index, this.f, this.g);
}

class _AStarMinHeap {
  final List<_HeapItem> _data = [];

  bool get isNotEmpty => _data.isNotEmpty;

  void push(int index, double f, double g) {
    _data.add(_HeapItem(index, f, g));
    _bubbleUp(_data.length - 1);
  }

  _HeapItem pop() {
    final top = _data[0];
    final last = _data.removeLast();
    if (_data.isNotEmpty) {
      _data[0] = last;
      _sinkDown(0);
    }
    return top;
  }

  void _bubbleUp(int i) {
    final item = _data[i];
    while (i > 0) {
      final p = (i - 1) >> 1;
      if (item.f >= _data[p].f) break;
      _data[i] = _data[p];
      i = p;
    }
    _data[i] = item;
  }

  void _sinkDown(int i) {
    final len = _data.length;
    final item = _data[i];
    final half = len >> 1;
    while (i < half) {
      int left = (i << 1) + 1;
      int right = left + 1;
      int best = left;
      if (right < len && _data[right].f < _data[left].f) {
        best = right;
      }
      if (item.f <= _data[best].f) break;
      _data[i] = _data[best];
      i = best;
    }
    _data[i] = item;
  }
}

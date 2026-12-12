import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../state/warehouse_state.dart';
import '../models/models.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';
import '../widgets/qr_scanner.dart';
import '../widgets/warehouse_3d_view.dart';

/// Mode transportasi navigasi dalam gudang
enum NavigationTransportMode {
  walking('Jalan Kaki', Icons.directions_walk_rounded, 1.2),
  forklift('Forklift', Icons.forklift, 2.5);

  final String label;
  final IconData icon;
  final double speedMps; // meter per detik
  const NavigationTransportMode(this.label, this.icon, this.speedMps);
}

/// Metadata lokasi spasial (Dock atau Rak)
class _SpatialNode {
  final String id;
  final String label;
  final String zone;
  final String aisle;
  final Offset position; // koordinat pusat di kanvas (x, y)
  final Offset accessPoint; // titik akses di lorong terdekat
  final Rect bounds; // area fisik di kanvas untuk hit-test dan rendering seleksi CAD
  final bool isDock;
  final int? rackId;
  final int? objectId;

  const _SpatialNode({
    required this.id,
    required this.label,
    required this.zone,
    required this.aisle,
    required this.position,
    required this.accessPoint,
    required this.bounds,
    this.isDock = false,
    this.rackId,
    this.objectId,
  });
}

/// Halaman Penuh Navigasi Denah Gudang Interaktif (Indoor Warehouse Navigation)
class WarehouseMapScreen extends StatefulWidget {
  final String? initialDestinationRack;
  final String? initialStartRack;
  final bool isEmbeddedInShell;
  final bool isTaskMode;
  final double? taskBottomInset;
  final int fitTrigger;
  final VoidCallback? onSwitchToScanner;

  const WarehouseMapScreen({
    super.key,
    this.initialDestinationRack,
    this.initialStartRack,
    this.isEmbeddedInShell = false,
    this.isTaskMode = false,
    this.taskBottomInset,
    this.fitTrigger = 0,
    this.onSwitchToScanner,
  });

  @override
  State<WarehouseMapScreen> createState() => _WarehouseMapScreenState();
}

class _WarehouseMapScreenState extends State<WarehouseMapScreen>
    with TickerProviderStateMixin {
  final TransformationController _transformCtrl = TransformationController();
  late final AnimationController _pulseAnimCtrl;
  late final AnimationController _zoomAnimCtrl;
  Animation<Matrix4>? _zoomAnim;

  // State Rute
  String? _startLocationId;
  String? _destLocationId;
  NavigationTransportMode _transportMode = NavigationTransportMode.walking;
  bool _isRouteMode = false;
  List<Offset>? _backendRouteWaypoints;
  double? _backendDistanceMeters;
  String? _lastFetchedPathKey;

  // State Pemilihan & Detail
  String? _inspectedNodeId;
  String? _lastSyncedScanRack;
  int? _inspectedBay;
  int? _inspectedLevel;
  int? _inspectedSlot;
  bool _isPlaceSheetExpanded = false;
  bool _isListView = false;
  bool _is3DView = false;
  final GlobalKey<Warehouse3DViewState> _warehouse3DKey = GlobalKey<Warehouse3DViewState>();
  final Set<String> _bookmarkedIds = {};
  bool _showBookmarkedOnly = false;
  final TextEditingController _listSearchCtrl = TextEditingController();
  String _listQuery = '';

  // Dimensi Kanvas Denah Gudang yang Proporsional untuk Layar Mobile
  static const double _canvasWidth = 560.0;
  static const double _defaultCanvasHeight = 420.0;
  static const double _mapMargin = 20.0;
  static const double _footerSpace = 26.0;
  Size? _lastViewportSize;
  bool _hasInitialFit = false;
  int? _lastFittedWarehouseId;

  ({double canvasW, double canvasH, double whW, double whL, double scale, double offsetX, double offsetY})
      _layoutMetrics(Map<String, dynamic>? layout) {
    final warehouse = layout?['warehouse'] as Map<String, dynamic>? ?? {};
    final whW = (warehouse['width_mm'] as num?)?.toDouble() ?? 15000.0;
    final whL = (warehouse['length_mm'] as num?)?.toDouble() ?? 10000.0;
    const drawW = _canvasWidth - (_mapMargin * 2);
    final scale = drawW / whW;
    final floorH = whL * scale;
    final canvasH = math.max(260.0, floorH + (_mapMargin * 2) + _footerSpace);
    return (
      canvasW: _canvasWidth,
      canvasH: canvasH,
      whW: whW,
      whL: whL,
      scale: scale,
      offsetX: _mapMargin,
      offsetY: _mapMargin,
    );
  }

  @override
  void initState() {
    super.initState();
    _pulseAnimCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
      value: 0.5,
    );
    _zoomAnimCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 220),
    )..addListener(() {
        if (_zoomAnim != null) {
          _transformCtrl.value = _zoomAnim!.value;
        }
      });

    if (widget.initialStartRack != null && widget.initialStartRack!.isNotEmpty) {
      _startLocationId = widget.initialStartRack!.trim().toUpperCase();
    }
    if (widget.initialDestinationRack != null &&
        widget.initialDestinationRack!.isNotEmpty) {
      _destLocationId = widget.initialDestinationRack!.trim().toUpperCase();
    }

    if (_destLocationId != null) {
      _startLocationId ??= 'DOK-1';
      _isRouteMode = true;
      _inspectedNodeId = _destLocationId;
    } else {
      _inspectedNodeId = widget.initialDestinationRack;
      _isRouteMode = false;
    }

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _fitMapToScreen();
      final state = context.read<WarehouseState>();
      final currentWhCode = (state.activeWarehouseLayout?['warehouse']?['code'] ?? '').toString().toUpperCase();
      if ((state.activeWarehouseLayout == null || currentWhCode == 'WH-API-TEST') && !state.isLoadingLayout) {
        state.refreshWarehouseLayout();
      }
    });
  }

  @override
  void didUpdateWidget(covariant WarehouseMapScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    final nextStart = widget.initialStartRack?.trim().toUpperCase();
    final nextDest = widget.initialDestinationRack?.trim().toUpperCase();
    final prevStart = oldWidget.initialStartRack?.trim().toUpperCase();
    final prevDest = oldWidget.initialDestinationRack?.trim().toUpperCase();
    if (nextStart != prevStart || nextDest != prevDest) {
      setState(() {
        _startLocationId = (nextStart != null && nextStart.isNotEmpty) ? nextStart : null;
        _destLocationId = (nextDest != null && nextDest.isNotEmpty) ? nextDest : null;
        _inspectedNodeId = _destLocationId ?? _startLocationId;
        _isRouteMode = _destLocationId != null;
        _backendRouteWaypoints = null;
        _backendDistanceMeters = null;
        _lastFetchedPathKey = null;
      });
    }
    if (widget.fitTrigger != oldWidget.fitTrigger) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _fitMapToScreen();
      });
    }
  }

  @override
  void dispose() {
    _zoomAnimCtrl.dispose();
    _transformCtrl.dispose();
    _pulseAnimCtrl.dispose();
    _listSearchCtrl.dispose();
    super.dispose();
  }

  /// Menghitung padding area aman vertikal di dalam viewport peta agar kanvas
  /// tidak bertabrakan dengan header mengambang atas atau bottom sheet bawah.
  ({double top, double bottom}) _visibleSafeInsets(
    BuildContext context,
    double viewH,
  ) {
    final bool hasRouteHeader =
        _isRouteMode && (_startLocationId != null || _destLocationId != null);
    final double topPad = widget.isTaskMode
        ? MediaQuery.paddingOf(context).top + 64.0
        : (hasRouteHeader ? 112.0 : 72.0);

    double bottomPad;
    if (widget.isTaskMode) {
      final rawBottom = widget.taskBottomInset ?? math.max(172.0, viewH * 0.56);
      bottomPad = math.min(rawBottom, math.max(120.0, viewH - topPad - 120.0));
    } else if (hasRouteHeader) {
      bottomPad = 172.0;
    } else if (_inspectedNodeId != null) {
      bottomPad = _isPlaceSheetExpanded ? 172.0 : 104.0;
    } else {
      bottomPad = 24.0;
    }

    return (top: topPad, bottom: bottomPad);
  }

  /// Membatasi translasi peta agar tidak pernah keluar jauh dari area pandang,
  /// baik saat zoom out maupun saat zoom in.
  void _clampTransform(double canvasH) {
    if (!mounted) return;
    final viewW = _lastViewportSize?.width ?? MediaQuery.sizeOf(context).width;
    final viewH = _lastViewportSize?.height ?? (MediaQuery.sizeOf(context).height * 0.65);
    final insets = _visibleSafeInsets(context, viewH);
    final visTop = insets.top;
    final visBottom = viewH - insets.bottom;
    final availH = math.max(140.0, visBottom - visTop);

    final matrix = _transformCtrl.value.clone();
    final scale = matrix.getMaxScaleOnAxis();
    final scaledW = _canvasWidth * scale;
    final scaledH = canvasH * scale;

    final double minTx;
    final double maxTx;
    if (scaledW > viewW - 32.0) {
      minTx = viewW - scaledW - 16.0;
      maxTx = 16.0;
    } else {
      minTx = 16.0;
      maxTx = viewW - scaledW - 16.0;
    }

    final double minTy;
    final double maxTy;
    if (scaledH > availH - 16.0) {
      minTy = visBottom - scaledH - 8.0;
      maxTy = visTop + 8.0;
    } else {
      minTy = visTop;
      maxTy = visBottom - scaledH;
    }

    final tx = matrix.getTranslation().x;
    final ty = matrix.getTranslation().y;
    final clampedTx = tx.clamp(minTx, maxTx);
    final clampedTy = ty.clamp(minTy, maxTy);

    if ((clampedTx - tx).abs() > 0.01 || (clampedTy - ty).abs() > 0.01) {
      matrix.setEntry(0, 3, clampedTx);
      matrix.setEntry(1, 3, clampedTy);
      _transformCtrl.value = matrix;
    }
  }

  void _fitMapToScreen([double? canvasHOverride]) {
    if (!mounted) return;
    final state = context.read<WarehouseState>();
    final m = _layoutMetrics(state.activeWarehouseLayout);
    final targetH = canvasHOverride ?? (state.activeWarehouseLayout != null ? m.canvasH : _defaultCanvasHeight);
    final viewW = _lastViewportSize?.width ?? MediaQuery.sizeOf(context).width;
    final viewH = _lastViewportSize?.height ?? (MediaQuery.sizeOf(context).height * 0.65);
    final insets = _visibleSafeInsets(context, viewH);
    final availW = math.max(180.0, viewW - 20.0);
    final availH = math.max(140.0, viewH - insets.top - insets.bottom);
    final scale = math.min(availW / _canvasWidth, availH / targetH).clamp(0.42, 1.45);
    final dx = (viewW - (_canvasWidth * scale)) / 2;
    final dy = insets.top + ((availH - (targetH * scale)) / 2);

    _zoomAnimCtrl.stop();
    _transformCtrl.value = Matrix4.identity()
      ..setEntry(0, 0, scale)
      ..setEntry(1, 1, scale)
      ..setEntry(2, 2, 1.0)
      ..setEntry(0, 3, dx)
      ..setEntry(1, 3, dy);
  }

  static const double _minScale = 0.35;
  static const double _maxScale = 3.0;

  void _zoomBy(double factor) {
    final matrix = _transformCtrl.value.clone();
    final currentScale = matrix.getMaxScaleOnAxis();
    final nextScale = (currentScale * factor).clamp(_minScale, _maxScale);
    final actualFactor = nextScale / currentScale;
    if ((actualFactor - 1.0).abs() < 0.001) return;

    final viewW = _lastViewportSize?.width ?? MediaQuery.sizeOf(context).width;
    final viewH = _lastViewportSize?.height ?? (MediaQuery.sizeOf(context).height * 0.65);
    final insets = _visibleSafeInsets(context, viewH);
    final availW = math.max(180.0, viewW - 20.0);
    final availH = math.max(140.0, viewH - insets.top - insets.bottom);
    final focal = Offset(viewW / 2, insets.top + (availH / 2));

    final target = Matrix4.identity()
      ..translateByDouble(focal.dx, focal.dy, 0.0, 1.0)
      ..scaleByDouble(actualFactor, actualFactor, 1.0, 1.0)
      ..translateByDouble(-focal.dx, -focal.dy, 0.0, 1.0)
      ..multiply(matrix);

    // Jika zoom out membuat peta lebih kecil dari area terlihat, posisikan di tengah area aman.
    if (actualFactor < 1.0) {
      final state = context.read<WarehouseState>();
      final m = _layoutMetrics(state.activeWarehouseLayout);
      final targetH = state.activeWarehouseLayout != null ? m.canvasH : _defaultCanvasHeight;
      final scaledW = _canvasWidth * nextScale;
      final scaledH = targetH * nextScale;
      if (scaledW <= availW) {
        target.setEntry(0, 3, (viewW - scaledW) / 2);
      }
      if (scaledH <= availH) {
        final centeredDy = insets.top + ((availH - scaledH) / 2);
        target.setEntry(1, 3, centeredDy);
      }
    }

    _zoomAnim = Matrix4Tween(begin: matrix, end: target).animate(
      CurvedAnimation(parent: _zoomAnimCtrl, curve: Curves.easeOutCubic),
    );
    _zoomAnimCtrl.forward(from: 0.0);
  }

  void _focusOnUser(Map<String, _SpatialNode> allNodes) {
    if (_is3DView) {
      _warehouse3DKey.currentState?.focusCenter();
      return;
    }
    if (!mounted || allNodes.isEmpty) return;
    final startNode = _startLocationId != null ? allNodes[_startLocationId] : null;
    final myNode = startNode ??
        allNodes.values.firstWhere(
          (n) => n.zone == 'Pintu Masuk' || n.label.toLowerCase().contains('pintu'),
          orElse: () => allNodes.values.firstWhere(
            (n) => n.isDock,
            orElse: () => allNodes.values.first,
          ),
        );

    final matrix = _transformCtrl.value.clone();
    final targetScale = math.max(matrix.getMaxScaleOnAxis(), 1.35).clamp(_minScale, _maxScale);
    final viewW = _lastViewportSize?.width ?? MediaQuery.sizeOf(context).width;
    final viewH = _lastViewportSize?.height ?? (MediaQuery.sizeOf(context).height * 0.65);
    final insets = _visibleSafeInsets(context, viewH);
    final availH = math.max(140.0, viewH - insets.top - insets.bottom);
    final centerY = insets.top + (availH / 2);

    final dx = (viewW / 2) - (myNode.position.dx * targetScale);
    final dy = centerY - (myNode.position.dy * targetScale);

    final target = Matrix4.identity()
      ..translateByDouble(dx, dy, 0.0, 1.0)
      ..scaleByDouble(targetScale, targetScale, 1.0, 1.0);

    _zoomAnim = Matrix4Tween(begin: matrix, end: target).animate(
      CurvedAnimation(parent: _zoomAnimCtrl, curve: Curves.easeOutCubic),
    );
    _zoomAnimCtrl.forward(from: 0.0);
  }

  void _zoomIn() {
    if (_is3DView) {
      _warehouse3DKey.currentState?.zoomIn();
      return;
    }
    _zoomBy(1.25);
  }

  void _zoomOut() {
    if (_is3DView) {
      _warehouse3DKey.currentState?.zoomOut();
      return;
    }
    _zoomBy(0.80);
  }

  void _swapStartAndDestination() {
    HapticFeedback.selectionClick().ignore();
    setState(() {
      final temp = _startLocationId;
      _startLocationId = _destLocationId;
      _destLocationId = temp;
      _backendRouteWaypoints = null;
      _backendDistanceMeters = null;
      _lastFetchedPathKey = null;
    });
  }

  Future<void> _scanQrForLocation({required bool isStart}) async {
    HapticFeedback.lightImpact().ignore();
    final scanned = await QrScannerScreen.scan(
      context,
      title: isStart ? 'Scan QR Titik Awal' : 'Scan QR Rak Tujuan',
      hintText: isStart
          ? 'Arahkan kamera ke QR/Barcode Rak atau Dok saat ini'
          : 'Arahkan kamera ke QR/Barcode Rak tujuan',
    );

    if (!mounted || scanned == null || scanned.trim().isEmpty) return;

    final normalized = scanned.trim().toUpperCase();
    setState(() {
      if (isStart) {
        _startLocationId = normalized;
      } else {
        _destLocationId = normalized;
      }
      _inspectedNodeId = normalized;
      _backendRouteWaypoints = null;
      _backendDistanceMeters = null;
      _lastFetchedPathKey = null;
    });

    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            const Icon(Icons.qr_code_2_rounded, color: Colors.white, size: 20),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                '${isStart ? 'Titik Awal' : 'Tujuan'}: $normalized berhasil dipilih',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
        backgroundColor: brand,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        duration: const Duration(seconds: 2),
      ),
    );
  }

  Future<void> _showLocationPicker({
    required bool isStart,
    required Map<String, _SpatialNode> allNodes,
  }) async {
    final selected = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return _LocationPickerSheet(
          title: isStart ? 'Pilih Titik Awal (Start)' : 'Pilih Rak Tujuan (Destination)',
          currentSelectedId: isStart ? _startLocationId : _destLocationId,
          nodes: allNodes.values.toList(),
          onScanTap: () => Navigator.pop(ctx, '__SCAN__'),
        );
      },
    );

    if (!mounted || selected == null) return;

    if (selected == '__SCAN__') {
      await _scanQrForLocation(isStart: isStart);
    } else {
      setState(() {
        if (isStart) {
          _startLocationId = selected;
        } else {
          _destLocationId = selected;
        }
        _inspectedNodeId = selected;
        _backendRouteWaypoints = null;
        _backendDistanceMeters = null;
        _lastFetchedPathKey = null;
      });
    }
  }

  Offset _mmToCanvas(double xMm, double yMm, WarehouseState s) {
    final m = _layoutMetrics(s.activeWarehouseLayout);
    return Offset(m.offsetX + (xMm * m.scale), m.offsetY + (yMm * m.scale));
  }

  Future<void> _fetchBackendPath(WarehouseState s, _SpatialNode start, _SpatialNode dest) async {
    if (s.token == null) return;
    final layout = s.activeWarehouseLayout;
    final whId = (layout?['warehouse']?['id'] as num?)?.toInt() ?? 1;

    String fromParam = start.id;
    if (start.isDock && start.objectId != null) {
      fromParam = 'dock_${start.objectId}';
    } else if (!start.isDock && start.rackId != null) {
      fromParam = 'rack_${start.rackId}';
    }

    String toParam = dest.id;
    if (dest.isDock && dest.objectId != null) {
      toParam = 'dock_${dest.objectId}';
    } else if (!dest.isDock && dest.rackId != null) {
      toParam = 'rack_${dest.rackId}';
    }

    try {
      final res = await s.api.getWarehousePath(
        s.token!,
        from: fromParam,
        to: toParam,
        warehouseId: whId,
      );
      if (res != null && res['path'] is List && mounted) {
        final pathList = res['path'] as List;
        final List<Offset> points = [];
        for (final item in pathList) {
          if (item is Map) {
            final x = (item['xMm'] as num?)?.toDouble() ?? 0.0;
            final y = (item['yMm'] as num?)?.toDouble() ?? 0.0;
            points.add(_mmToCanvas(x, y, s));
          }
        }
        if (points.length >= 2 &&
            _startLocationId == start.id &&
            _destLocationId == dest.id) {
          setState(() {
            _backendRouteWaypoints = _simplifyWaypoints(points);
            final distanceMm = (res['total_distance_mm'] as num?)?.toDouble() ?? 0.0;
            _backendDistanceMeters = distanceMm > 0 ? distanceMm / 1000.0 : null;
          });
        }
      }
    } catch (_) {}
  }

  Map<String, _SpatialNode> _buildSpatialNodes(WarehouseState s) {
    final Map<String, _SpatialNode> nodes = {};
    final layout = s.activeWarehouseLayout;

    if (layout != null) {
      final m = _layoutMetrics(layout);
      final whW = m.whW;
      final whL = m.whL;
      final scale = m.scale;
      final offsetX = m.offsetX;
      final offsetY = m.offsetY;

      // 1. Dok Bongkar Muat & Pintu dari Layout Objects (mendukung snake_case & camelCase)
      final layoutObjects = ((layout['layout_objects'] ?? layout['layoutObjects']) as List?)?.cast<Map<String, dynamic>>() ?? [];
      final doors = layoutObjects.where((o) => (o['object_type'] ?? '').toString().toLowerCase().startsWith('door')).toList();
      for (int i = 0; i < doors.length; i++) {
        final d = doors[i];
        final xMm = (d['x_mm'] as num?)?.toDouble() ?? 0.0;
        final yMm = (d['y_mm'] as num?)?.toDouble() ?? 0.0;
        final wMm = (d['width_mm'] as num?)?.toDouble() ?? 1500.0;
        final lMm = (d['length_mm'] as num?)?.toDouble() ?? 1500.0;
        final dx = offsetX + (xMm * scale);
        final dy = offsetY + (yMm * scale);
        final dw = math.max(18.0, wMm * scale);
        final dl = math.max(18.0, lMm * scale);
        final bounds = Rect.fromLTWH(dx, dy, dw, dl);
        final doorName = (d['name'] ?? 'Pintu Masuk').toString();
        final doorId = doorName.toUpperCase().replaceAll(' ', '-');
        nodes[doorId] = _SpatialNode(
          id: doorId,
          label: doorName,
          zone: 'Pintu Masuk',
          aisle: 'Akses Utama',
          position: bounds.center,
          accessPoint: Offset(bounds.left - 12, bounds.center.dy),
          bounds: bounds,
          isDock: true,
        );
      }

      final docks = layoutObjects.where((o) => (o['object_type'] ?? '').toString().toLowerCase() == 'dock').toList();

      if (docks.isNotEmpty) {
        for (int i = 0; i < docks.length; i++) {
          final d = docks[i];
          final objId = (d['id'] as num?)?.toInt() ?? (i + 1);
          final code = 'DOK-$objId';
          final name = (d['name'] ?? 'Dok $objId').toString();
          final xMm = (d['x_mm'] as num?)?.toDouble() ?? 0.0;
          final yMm = (d['y_mm'] as num?)?.toDouble() ?? 0.0;
          final wMm = (d['width_mm'] as num?)?.toDouble() ?? 3000.0;
          final lMm = (d['length_mm'] as num?)?.toDouble() ?? 3000.0;

          final dx = offsetX + (xMm * scale);
          final dy = offsetY + (yMm * scale);
          final dw = wMm * scale;
          final dl = lMm * scale;
          final bounds = Rect.fromLTWH(dx, dy, dw, dl);

          nodes[code] = _SpatialNode(
            id: code,
            label: name,
            zone: 'Staging Dok',
            aisle: 'Jalur Dok $objId',
            position: bounds.center,
            accessPoint: Offset(bounds.center.dx, bounds.bottom + 16),
            bounds: bounds,
            isDock: true,
            objectId: objId,
          );
        }
      } else {
        const bounds = Rect.fromLTWH(65, 45, 90, 48);
        nodes['DOK-1'] = const _SpatialNode(
          id: 'DOK-1',
          label: 'Dok 1 (Inbound Utama)',
          zone: 'Docking Bay',
          aisle: 'Jalur Masuk Dok 1',
          position: Offset(110, 69),
          accessPoint: Offset(110, 135),
          bounds: bounds,
          isDock: true,
        );
      }

      // 2. Rak Penyimpanan Aktual dari Racks
      final racks = (layout['racks'] as List?)?.cast<Map<String, dynamic>>() ?? [];
      for (final r in racks) {
        final rackId = (r['id'] as num?)?.toInt();
        final rawCode = (r['rack_code'] ?? '').toString().trim().toUpperCase();
        final code = rawCode.isNotEmpty ? rawCode : 'RACK-$rackId';
        final xMm = (r['x_mm'] as num?)?.toDouble() ?? 0.0;
        final yMm = (r['y_mm'] as num?)?.toDouble() ?? 0.0;
        final lenMm = (r['length_mm'] as num?)?.toDouble() ?? 2000.0;
        final depthMm = (r['depth_mm'] as num?)?.toDouble() ?? 600.0;
        final rot = (r['rotation'] as num?)?.toInt() ?? 0;

        final isRotated = rot == 90 || rot == 270;
        final wMm = isRotated ? depthMm : lenMm;
        final hMm = isRotated ? lenMm : depthMm;

        final rx = offsetX + (xMm * scale);
        final ry = offsetY + (yMm * scale);
        final rw = wMm * scale;
        final rh = hMm * scale;
        final bounds = Rect.fromLTWH(rx, ry, rw, rh);

        final zoneRaw = (r['zone_name'] ?? r['zone_code'] ?? 'Utama').toString();
        final zoneName = zoneRaw.contains('Zona') || zoneRaw.contains('Zone') ? zoneRaw : 'Zona $zoneRaw';

        final aisleList = (r['aisle_access'] as List?)?.cast<Map<String, dynamic>>() ?? [];
        String aisleName = 'Lorong Utama';
        if (aisleList.isNotEmpty) {
          final firstAisle = aisleList.first;
          aisleName = (firstAisle['aisle_code'] ?? firstAisle['name'] ?? 'Lorong').toString();
        }

        nodes[code] = _SpatialNode(
          id: code,
          label: 'Rak $code',
          zone: zoneName,
          aisle: aisleName,
          position: bounds.center,
          accessPoint: Offset(bounds.center.dx, bounds.bottom + 20),
          bounds: bounds,
          isDock: false,
          rackId: rackId,
        );
      }

      // 3. Fallback dari Master Locations hanya jika layout racks kosong
      if (racks.isEmpty) {
        for (final loc in s.locations) {
          final code = (loc['location_code'] ?? '').toString().trim().toUpperCase();
          if (code.isEmpty || nodes.containsKey(code)) continue;

          final zoneRaw = (loc['zone'] ?? 'A').toString().toUpperCase();
          final zoneName = zoneRaw.contains('ZONA') ? zoneRaw : 'Zona $zoneRaw';

          final double cx = offsetX + (whW * scale * 0.5);
          final double cy = offsetY + (whL * scale * 0.5);
          final bounds = Rect.fromLTWH(cx - 30, cy - 15, 60, 30);

          nodes[code] = _SpatialNode(
            id: code,
            label: code,
            zone: zoneName,
            aisle: 'Lorong Bebas',
            position: Offset(cx, cy),
            accessPoint: Offset(cx, cy + 20),
            bounds: bounds,
            isDock: false,
          );
        }
      }

      if (nodes.isNotEmpty) {
        return nodes;
      }
    }

    // Default Fallback Layout jika layout dari backend belum siap / offline
    nodes['DOK-1'] = const _SpatialNode(
      id: 'DOK-1',
      label: 'Dok 1 (Inbound Utama)',
      zone: 'Docking Bay',
      aisle: 'Jalur Masuk Dok 1',
      position: Offset(65, 55),
      accessPoint: Offset(65, 135),
      bounds: Rect.fromLTWH(30, 35, 70, 40),
      isDock: true,
    );
    nodes['DOK-2'] = const _SpatialNode(
      id: 'DOK-2',
      label: 'Dok 2 (Inbound Fast)',
      zone: 'Docking Bay',
      aisle: 'Jalur Masuk Dok 2',
      position: Offset(175, 55),
      accessPoint: Offset(175, 135),
      bounds: Rect.fromLTWH(140, 35, 70, 40),
      isDock: true,
    );
    nodes['DOK-3'] = const _SpatialNode(
      id: 'DOK-3',
      label: 'Dok 3 (Outbound Dispatch)',
      zone: 'Docking Bay',
      aisle: 'Jalur Keluar Dok 3',
      position: Offset(285, 55),
      accessPoint: Offset(285, 135),
      bounds: Rect.fromLTWH(250, 35, 70, 40),
      isDock: true,
    );
    nodes['DOK-4'] = const _SpatialNode(
      id: 'DOK-4',
      label: 'Dok 4 (Outbound Ready)',
      zone: 'Docking Bay',
      aisle: 'Jalur Keluar Dok 4',
      position: Offset(395, 55),
      accessPoint: Offset(395, 135),
      bounds: Rect.fromLTWH(360, 35, 70, 40),
      isDock: true,
    );

    final defaultRackCoords = <String, Map<String, dynamic>>{
      'RACK-A1-01-A': {'pos': const Offset(55, 185), 'acc': const Offset(75, 185), 'z': 'Zona A', 'a': 'Lorong 1'},
      'RACK-A1-02-B': {'pos': const Offset(55, 255), 'acc': const Offset(75, 255), 'z': 'Zona A', 'a': 'Lorong 1'},
      'RACK-A2-01-A': {'pos': const Offset(165, 185), 'acc': const Offset(185, 185), 'z': 'Zona A', 'a': 'Lorong 2'},
      'RACK-A2-02-B': {'pos': const Offset(165, 255), 'acc': const Offset(185, 255), 'z': 'Zona A', 'a': 'Lorong 2'},
      'RACK-B1-01-A': {'pos': const Offset(275, 185), 'acc': const Offset(295, 185), 'z': 'Zona B', 'a': 'Lorong 3'},
      'RACK-B1-02-B': {'pos': const Offset(275, 255), 'acc': const Offset(295, 255), 'z': 'Zona B', 'a': 'Lorong 3'},
      'RACK-B2-01-A': {'pos': const Offset(385, 185), 'acc': const Offset(405, 185), 'z': 'Zona B', 'a': 'Lorong 4'},
      'RACK-B2-02-B': {'pos': const Offset(385, 255), 'acc': const Offset(405, 255), 'z': 'Zona B', 'a': 'Lorong 4'},
      'RACK-C1-01-A': {'pos': const Offset(55, 385), 'acc': const Offset(75, 385), 'z': 'Zona C', 'a': 'Lorong 5'},
      'RACK-C1-02-B': {'pos': const Offset(55, 455), 'acc': const Offset(75, 455), 'z': 'Zona C', 'a': 'Lorong 5'},
      'RACK-C2-01-A': {'pos': const Offset(165, 385), 'acc': const Offset(185, 385), 'z': 'Zona C', 'a': 'Lorong 6'},
      'RACK-D1-01-A': {'pos': const Offset(275, 385), 'acc': const Offset(295, 385), 'z': 'Zona D', 'a': 'Lorong 7'},
      'RACK-D1-02-B': {'pos': const Offset(275, 455), 'acc': const Offset(295, 455), 'z': 'Zona D', 'a': 'Lorong 7'},
      'RACK-D2-01-A': {'pos': const Offset(385, 385), 'acc': const Offset(405, 385), 'z': 'Zona D', 'a': 'Lorong 8'},
    };

    defaultRackCoords.forEach((id, val) {
      final pos = val['pos'] as Offset;
      nodes[id] = _SpatialNode(
        id: id,
        label: id,
        zone: val['z'] as String,
        aisle: val['a'] as String,
        position: pos,
        accessPoint: val['acc'] as Offset,
        bounds: Rect.fromLTWH(pos.dx - 30, pos.dy - 15, 60, 30),
        isDock: false,
      );
    });

    return nodes;
  }

  Map<String, Map<String, dynamic>> _aggregateRackItems(
    WarehouseState s,
    Map<String, _SpatialNode> nodes,
  ) {
    final Map<String, Map<String, dynamic>> result = {};

    for (final entry in nodes.entries) {
      result[entry.key] = {
        'node': entry.value,
        'items': <StockItem>[],
        'totalUnits': 0,
      };
    }

    for (final item in s.items) {
      for (final rc in item.rackCounts.entries) {
        final code = rc.key.trim().toUpperCase();
        if (code.isEmpty || rc.value <= 0) continue;
        if (result.containsKey(code)) {
          (result[code]!['items'] as List<StockItem>).add(item);
          result[code]!['totalUnits'] = (result[code]!['totalUnits'] as int) + rc.value;
        }
      }

      if (item.rackCounts.isEmpty && item.rack.isNotEmpty && item.quantity > 0) {
        final code = item.rack.trim().toUpperCase();
        if (result.containsKey(code)) {
          final list = result[code]!['items'] as List<StockItem>;
          if (!list.any((i) => i.sku == item.sku)) {
            list.add(item);
            result[code]!['totalUnits'] = (result[code]!['totalUnits'] as int) + item.quantity;
          }
        }
      }
    }

    return result;
  }

  /// Menghapus titik duplikat dan titik kolinear agar garis rute statis bersih.
  List<Offset> _simplifyWaypoints(List<Offset> raw) {
    if (raw.length <= 2) return raw;
    final deduped = <Offset>[raw.first];
    for (int i = 1; i < raw.length; i++) {
      if ((raw[i] - deduped.last).distance >= 1.0) {
        deduped.add(raw[i]);
      }
    }
    if (deduped.length <= 2) return deduped;

    final simplified = <Offset>[deduped.first];
    for (int i = 1; i < deduped.length - 1; i++) {
      final a = simplified.last;
      final b = deduped[i];
      final c = deduped[i + 1];
      final ab = b - a;
      final bc = c - b;
      final cross = (ab.dx * bc.dy - ab.dy * bc.dx).abs();
      final isCollinear = cross < 0.5 && (ab.dx * bc.dx + ab.dy * bc.dy) >= 0;
      if (!isCollinear) {
        simplified.add(b);
      }
    }
    simplified.add(deduped.last);
    return simplified;
  }

  /// Memastikan semua segmen rute lurus vertikal/horizontal (tanpa diagonal menembus rak).
  List<Offset> _orthogonalizeWaypoints(List<Offset> waypoints) {
    if (waypoints.length < 2) return waypoints;
    final ortho = <Offset>[waypoints.first];
    for (int i = 1; i < waypoints.length; i++) {
      final prev = ortho.last;
      final curr = waypoints[i];
      if ((prev.dx - curr.dx).abs() > 0.5 && (prev.dy - curr.dy).abs() > 0.5) {
        ortho.add(Offset(prev.dx, curr.dy));
      }
      ortho.add(curr);
    }
    return ortho;
  }

  List<Offset> _calculateRoutePath(
    _SpatialNode start,
    _SpatialNode dest,
    Map<String, dynamic>? layout,
  ) {
    final m = _layoutMetrics(layout);
    const double cellMm = 500.0;
    final int cols = (m.whW / cellMm).ceil().clamp(4, 120);
    final int rows = (m.whL / cellMm).ceil().clamp(4, 120);
    final List<Map<String, dynamic>> aisles =
        (layout?['aisles'] as List?)?.cast<Map<String, dynamic>>() ?? [];
    final List<bool> blocked = List<bool>.filled(cols * rows, aisles.isNotEmpty);

    // Matriks 50 cm: jalan/aisle bernilai 1 (walkable), selain jalan bernilai 0 (blocked)
    if (aisles.isNotEmpty) {
      for (final a in aisles) {
        final ax = (a['x_mm'] as num?)?.toDouble() ?? 0.0;
        final ay = (a['y_mm'] as num?)?.toDouble() ?? 0.0;
        final aw = (a['width_mm'] as num?)?.toDouble() ?? 1000.0;
        final al = (a['length_mm'] as num?)?.toDouble() ?? 1000.0;
        final c0 = (ax / cellMm).floor().clamp(0, cols - 1);
        final c1 = ((ax + aw - 1) / cellMm).floor().clamp(0, cols - 1);
        final r0 = (ay / cellMm).floor().clamp(0, rows - 1);
        final r1 = ((ay + al - 1) / cellMm).floor().clamp(0, rows - 1);
        for (int rr = r0; rr <= r1; rr++) {
          for (int cc = c0; cc <= c1; cc++) {
            blocked[rr * cols + cc] = false;
          }
        }
      }
    }

    // Pastikan seluruh area rak tetap bernilai 0 (tidak boleh ditembus)
    final racks = (layout?['racks'] as List?)?.cast<Map<String, dynamic>>() ?? [];
    for (final r in racks) {
      final rx = (r['x_mm'] as num?)?.toDouble() ?? 0.0;
      final ry = (r['y_mm'] as num?)?.toDouble() ?? 0.0;
      final rot = (r['rotation'] as num?)?.toInt() ?? 0;
      final isRot = rot == 90 || rot == 270;
      final len = (r['length_mm'] as num?)?.toDouble() ?? 2000.0;
      final dep = (r['depth_mm'] as num?)?.toDouble() ?? 600.0;
      final rw = isRot ? dep : len;
      final rl = isRot ? len : dep;

      final c0 = (rx / cellMm).floor().clamp(0, cols - 1);
      final c1 = ((rx + rw - 1) / cellMm).floor().clamp(0, cols - 1);
      final r0 = (ry / cellMm).floor().clamp(0, rows - 1);
      final r1 = ((ry + rl - 1) / cellMm).floor().clamp(0, rows - 1);
      for (int rr = r0; rr <= r1; rr++) {
        for (int cc = c0; cc <= c1; cc++) {
          blocked[rr * cols + cc] = true;
        }
      }
    }

    Offset destPos = dest.position;
    Offset destAccess = dest.accessPoint;

    // Jika slot spesifik dipilih pada rak, arahkan ke sisi lorong yang langsung mengakses slot tersebut
    if (_inspectedNodeId != null &&
        _inspectedNodeId!.toUpperCase() == dest.id.toUpperCase() &&
        (_inspectedBay != null || _inspectedSlot != null)) {
      for (final r in racks) {
        final code = (r['rack_code'] ?? '').toString().toUpperCase();
        if (code != dest.id.toUpperCase()) continue;
        final rx = (r['x_mm'] as num?)?.toDouble() ?? 0.0;
        final ry = (r['y_mm'] as num?)?.toDouble() ?? 0.0;
        final rot = (r['rotation'] as num?)?.toInt() ?? 0;
        final isRot = rot == 90 || rot == 270;
        final len = (r['length_mm'] as num?)?.toDouble() ?? 2000.0;
        final dep = (r['depth_mm'] as num?)?.toDouble() ?? 600.0;
        final rw = isRot ? dep : len;
        final rl = isRot ? len : dep;
        final bays = math.max(1, ((r['bay_count'] ?? r['bays_count']) as num?)?.toInt() ?? (len / 1000).round());
        final bayIdx = ((_inspectedBay ?? 1) - 1).clamp(0, bays - 1);
        final bayFrac = (bayIdx + 0.5) / bays;
        final isMerged = r['merge_slots'] == true || r['merge_slots'] == 1;
        final slotIdx = isMerged ? 0 : (((_inspectedSlot ?? 1) - 1).clamp(0, 1));
        const double marginMm = 450.0;

        if (isRot) {
          final slotY = ry + rl * bayFrac;
          final slotX = rx + rw * (isMerged ? 0.5 : (slotIdx == 0 ? 0.25 : 0.75));
          final accX = slotIdx == 0 ? (rx - marginMm) : (rx + rw + marginMm);
          destPos = Offset(m.offsetX + slotX * m.scale, m.offsetY + slotY * m.scale);
          destAccess = Offset(m.offsetX + accX * m.scale, m.offsetY + slotY * m.scale);
        } else {
          final slotX = rx + rw * bayFrac;
          final slotY = ry + rl * (isMerged ? 0.5 : (slotIdx == 0 ? 0.25 : 0.75));
          final accY = slotIdx == 0 ? (ry - marginMm) : (ry + rl + marginMm);
          destPos = Offset(m.offsetX + slotX * m.scale, m.offsetY + slotY * m.scale);
          destAccess = Offset(m.offsetX + slotX * m.scale, m.offsetY + accY * m.scale);
        }
        break;
      }
    }

    int toCol(double canvasX) =>
        (((canvasX - m.offsetX) / m.scale) / cellMm).floor().clamp(0, cols - 1);
    int toRow(double canvasY) =>
        (((canvasY - m.offsetY) / m.scale) / cellMm).floor().clamp(0, rows - 1);

    final sc = toCol(start.accessPoint.dx);
    final sr = toRow(start.accessPoint.dy);
    final dc = toCol(destAccess.dx);
    final dr = toRow(destAccess.dy);

    int nearestWalkable(int c0, int r0) {
      final idx0 = r0 * cols + c0;
      if (!blocked[idx0]) return idx0;
      int bestIdx = idx0;
      double bestDist = double.infinity;
      for (int rr = 0; rr < rows; rr++) {
        for (int cc = 0; cc < cols; cc++) {
          final idx = rr * cols + cc;
          if (blocked[idx]) continue;
          final d = ((cc - c0) * (cc - c0) + (rr - r0) * (rr - r0)).toDouble();
          if (d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        }
      }
      return bestIdx;
    }

    final startIdx = nearestWalkable(sc, sr);
    final destIdx = nearestWalkable(dc, dr);
    blocked[startIdx] = false;
    blocked[destIdx] = false;

    // BFS 4-arah (atas, bawah, kiri, kanan) hanya melalui sel jalan yang tidak terblokir rak
    final parent = List<int>.filled(cols * rows, -1);
    final visited = List<bool>.filled(cols * rows, false);
    final queue = <int>[startIdx];
    visited[startIdx] = true;
    int head = 0;
    bool found = false;

    const dCols = [1, -1, 0, 0];
    const dRows = [0, 0, 1, -1];

    while (head < queue.length) {
      final curr = queue[head++];
      if (curr == destIdx) {
        found = true;
        break;
      }
      final cc = curr % cols;
      final cr = curr ~/ cols;
      for (int d = 0; d < 4; d++) {
        final nc = cc + dCols[d];
        final nr = cr + dRows[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        final nIdx = nr * cols + nc;
        if (visited[nIdx] || blocked[nIdx]) continue;
        visited[nIdx] = true;
        parent[nIdx] = curr;
        queue.add(nIdx);
      }
    }

    if (found) {
      final cellPath = <int>[];
      int cur = destIdx;
      while (cur != -1) {
        cellPath.add(cur);
        cur = parent[cur];
      }
      final waypoints = <Offset>[start.position];
      for (int i = cellPath.length - 1; i >= 0; i--) {
        final idx = cellPath[i];
        final c = idx % cols;
        final r = idx ~/ cols;
        final xMm = (c + 0.5) * cellMm;
        final yMm = (r + 0.5) * cellMm;
        waypoints.add(Offset(m.offsetX + xMm * m.scale, m.offsetY + yMm * m.scale));
      }
      waypoints.add(destPos);
      return _simplifyWaypoints(waypoints);
    }

    // Fallback jika jalur terblokir penuh
    return _simplifyWaypoints([
      start.position,
      start.accessPoint,
      destAccess,
      destPos,
    ]);
  }

  double _calculateDistanceMeters(List<Offset> path) {
    if (path.length < 2) return 0.0;
    double totalPx = 0.0;
    for (int i = 0; i < path.length - 1; i++) {
      totalPx += (path[i] - path[i + 1]).distance;
    }
    return totalPx / 10.0;
  }

  List<String> _generateDirections(_SpatialNode start, _SpatialNode dest, double distance) {
    final List<String> steps = [];
    steps.add('Mulai dari ${start.label} (${start.zone})');

    if (start.isDock) {
      steps.add('Keluar dari gerbang ${start.id} menuju Staging Area');
      steps.add('Masuk ke Koridor Utama Utara');
    } else {
      steps.add('Keluar ke ${start.aisle}');
    }

    if ((start.accessPoint.dx - dest.accessPoint.dx).abs() < 10) {
      steps.add('Lurus terus di ${start.aisle} sejauh ${(distance * 0.8).round()} m');
    } else {
      final headingEast = dest.accessPoint.dx > start.accessPoint.dx;
      steps.add('Belok ${headingEast ? 'Kanan' : 'Kiri'} ke Koridor Penghubung Utama');
      steps.add('Belok menuju ${dest.aisle}');
    }

    steps.add('Tiba di ${dest.label} (${dest.zone})');
    return steps;
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final allNodes = _buildSpatialNodes(s);
    final rackData = _aggregateRackItems(s, allNodes);

    if (_inspectedNodeId != null && !allNodes.containsKey(_inspectedNodeId)) {
      _inspectedNodeId = null;
    }

    _SpatialNode? startNode;
    _SpatialNode? destNode;

    if (_startLocationId != null) {
      startNode = allNodes[_startLocationId] ??
          _SpatialNode(
            id: _startLocationId!,
            label: _startLocationId!,
            zone: 'Lokasi Bebas',
            aisle: 'Lorong Utama',
            position: const Offset(75, 185),
            accessPoint: const Offset(75, 185),
            bounds: const Rect.fromLTWH(60, 175, 30, 20),
          );
    }

    if (_destLocationId != null) {
      destNode = allNodes[_destLocationId] ??
          _SpatialNode(
            id: _destLocationId!,
            label: _destLocationId!,
            zone: 'Lokasi Bebas',
            aisle: 'Lorong Utama',
            position: const Offset(295, 255),
            accessPoint: const Offset(295, 255),
            bounds: const Rect.fromLTWH(280, 245, 30, 20),
          );
    }

    List<Offset> routePath = [];
    double distanceMeters = 0.0;
    int estimatedSeconds = 0;
    List<String> steps = [];

    if (_isRouteMode && startNode != null && destNode != null) {
      final whId = (s.activeWarehouseLayout?['warehouse']?['id'] as num?)?.toInt() ?? 0;
      final pathKey = '${startNode.id}->${destNode.id}@$whId';
      if (_lastFetchedPathKey != pathKey) {
        _lastFetchedPathKey = pathKey;
        _backendRouteWaypoints = null;
        _backendDistanceMeters = null;
        final capturedStart = startNode;
        final capturedDest = destNode;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _fetchBackendPath(s, capturedStart, capturedDest);
          }
        });
      }

      routePath = _calculateRoutePath(startNode, destNode, s.activeWarehouseLayout);
      distanceMeters = _calculateDistanceMeters(routePath);
      estimatedSeconds = (distanceMeters / _transportMode.speedMps).round();
      steps = _generateDirections(startNode, destNode, distanceMeters);
    } else if (!_isRouteMode) {
      _lastFetchedPathKey = null;
      _backendRouteWaypoints = null;
      _backendDistanceMeters = null;
    }

    final incomingRack = s.scanRack?.trim();
    if (incomingRack != null &&
        incomingRack.isNotEmpty &&
        incomingRack != _lastSyncedScanRack) {
      _lastSyncedScanRack = incomingRack;
      String? matchedId;
      int? parsedBay;
      int? parsedLevel;
      int? parsedSlot;

      final upper = incomingRack.toUpperCase();
      if (allNodes.containsKey(upper)) {
        matchedId = upper;
      } else {
        for (final key in allNodes.keys) {
          if (upper.startsWith('$key-') || upper == key) {
            matchedId = key;
            break;
          }
        }
        if (matchedId == null) {
          final parts = upper.split('-');
          // Format like A-A-02-01-01 or RACK-A-02-01-01
          for (final p in parts) {
            if (allNodes.containsKey(p)) {
              matchedId = p;
              break;
            }
          }
        }
        final nums = RegExp(r'\d+').allMatches(upper).map((m) => int.tryParse(m.group(0)!)).whereType<int>().toList();
        if (nums.isNotEmpty) parsedBay = nums[0];
        if (nums.length > 1) parsedLevel = nums[1];
        if (nums.length > 2) parsedSlot = nums[2];
      }

      if (matchedId != null) {
        final targetId = matchedId;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          setState(() {
            _inspectedNodeId = targetId;
            _inspectedBay = parsedBay;
            _inspectedLevel = parsedLevel;
            _inspectedSlot = parsedSlot;
            _isRouteMode = false;
            _isListView = false;
          });
          s.scanRack = null;
        });
      }
    }

    final inspectedNode =
        _inspectedNodeId != null ? allNodes[_inspectedNodeId] : null;
    final inspectedRackDetails =
        _inspectedNodeId != null ? rackData[_inspectedNodeId] : null;

    final topOffset = widget.isEmbeddedInShell ? (MediaQuery.paddingOf(context).top + 68.0) : 0.0;
    final bottomOffset = widget.isEmbeddedInShell ? 136.0 : 0.0;
    final isRouteActive = _isRouteMode && (startNode != null || destNode != null);

    final content = Container(
      color: canvasColor(context),
      padding: EdgeInsets.only(top: topOffset, bottom: bottomOffset),
      child: _isListView
          ? Column(
              children: [
                _buildListViewHeader(),
                Expanded(child: _buildListViewLayout(s, allNodes, rackData)),
              ],
            )
          : Stack(
              children: [
                // 1. KANVAS PETA 2D / 3D LENGKAP (FULLSCREEN BACKGROUND)
                Positioned.fill(
                  child: _is3DView
                      ? Warehouse3DView(
                          key: _warehouse3DKey,
                          layout: s.activeWarehouseLayout,
                          inspectedNodeId: _inspectedNodeId,
                          inspectedBay: _inspectedBay,
                          inspectedLevel: _inspectedLevel,
                          inspectedSlot: _inspectedSlot,
                          routeWaypointsMm: isRouteActive
                              ? () {
                                  final m = _layoutMetrics(s.activeWarehouseLayout);
                                  return _orthogonalizeWaypoints(routePath)
                                      .map((p) => Offset((p.dx - m.offsetX) / m.scale, (p.dy - m.offsetY) / m.scale))
                                      .toList();
                                }()
                              : const [],
                          onSlotTap: (rackCode, bay, level, slot) {
                            String resolvedId = rackCode;
                            if (!allNodes.containsKey(resolvedId) &&
                                (resolvedId.startsWith('DOOR_') || resolvedId.startsWith('OBJ_'))) {
                              final rawKey = resolvedId.replaceFirst(RegExp(r'^(DOOR_|OBJ_)'), '');
                              final match = allNodes.values.where((n) =>
                                  n.isDock &&
                                  ('${n.objectId}' == rawKey || n.label == rawKey));
                              if (match.isNotEmpty) {
                                resolvedId = match.first.id;
                              }
                            }
                            setState(() {
                              _inspectedNodeId = resolvedId;
                              _inspectedBay = bay;
                              _inspectedLevel = level;
                              _inspectedSlot = slot;
                            });
                          },
                        )
                      : LayoutBuilder(
                    builder: (context, constraints) {
                      final metrics = _layoutMetrics(s.activeWarehouseLayout);
                      final canvasH = s.activeWarehouseLayout != null ? metrics.canvasH : _defaultCanvasHeight;
                      final nextSize = Size(constraints.maxWidth, constraints.maxHeight);
                      final loadedWhId = (s.activeWarehouseLayout?['warehouse']?['id'] as num?)?.toInt();
                      if (_lastViewportSize != nextSize || !_hasInitialFit || (loadedWhId != null && _lastFittedWarehouseId != loadedWhId)) {
                        _lastViewportSize = nextSize;
                        _hasInitialFit = true;
                        _lastFittedWarehouseId = loadedWhId;
                        WidgetsBinding.instance.addPostFrameCallback((_) {
                          _fitMapToScreen(canvasH);
                        });
                      }

                      return InteractiveViewer(
                        transformationController: _transformCtrl,
                        constrained: false,
                        panAxis: PanAxis.free,
                        minScale: _minScale,
                        maxScale: _maxScale,
                        boundaryMargin: const EdgeInsets.all(double.infinity),
                        onInteractionUpdate: (_) => _clampTransform(canvasH),
                        onInteractionEnd: (_) => _clampTransform(canvasH),
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTapUp: (details) {
                            final tapPos = details.localPosition;
                            for (final node in allNodes.values) {
                              if (node.bounds.inflate(6.0).contains(tapPos)) {
                                HapticFeedback.selectionClick().ignore();
                                setState(() {
                                  _inspectedNodeId = node.id;
                                  if (_isRouteMode) {
                                    _destLocationId = node.id;
                                    _backendRouteWaypoints = null;
                                    _backendDistanceMeters = null;
                                    _lastFetchedPathKey = null;
                                  }
                                });
                                return;
                              }
                            }
                          },
                          child: RepaintBoundary(
                            child: SizedBox(
                              width: _canvasWidth,
                              height: canvasH,
                            child: Stack(
                              clipBehavior: Clip.none,
                              children: [
                                CustomPaint(
                                  size: Size(_canvasWidth, canvasH),
                                  painter: _WarehouseFloorPlanPainter(
                                    layout: s.activeWarehouseLayout,
                                    allNodes: allNodes,
                                    inspectedNodeId: _inspectedNodeId,
                                    isRouteActive: isRouteActive,
                                    startLocationId: _startLocationId,
                                    destLocationId: _destLocationId,
                                    pulseProgress: _pulseAnimCtrl.value,
                                    is3DView: _is3DView,
                                    isDark: isDarkMode(context),
                                  ),
                                ),
                                if (routePath.length >= 2 && isRouteActive)
                                  CustomPaint(
                                    size: Size(_canvasWidth, canvasH),
                                    painter: _RouteNavigationPainter(
                                      waypoints: routePath,
                                      routeColor: brand,
                                    ),
                                  ),

                                // PENANDA POSISI KITA (TITIK BIRU ALA GOOGLE MAPS)
                                if (allNodes.isNotEmpty) ...[
                                  () {
                                    final myNode = startNode ??
                                        allNodes.values.firstWhere(
                                          (n) => n.zone == 'Pintu Masuk' || n.label.toLowerCase().contains('pintu'),
                                          orElse: () => allNodes.values.firstWhere(
                                            (n) => n.isDock,
                                            orElse: () => allNodes.values.first,
                                          ),
                                        );
                                    return Positioned(
                                      left: myNode.position.dx - 34,
                                      top: myNode.position.dy - 12,
                                      child: IgnorePointer(
                                        child: Column(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Container(
                                              width: 24,
                                              height: 24,
                                              decoration: BoxDecoration(
                                                shape: BoxShape.circle,
                                                color: const Color(0xff2563eb).withValues(alpha: 0.20),
                                              ),
                                              alignment: Alignment.center,
                                              child: Container(
                                                width: 13,
                                                height: 13,
                                                decoration: BoxDecoration(
                                                  shape: BoxShape.circle,
                                                  color: const Color(0xff2563eb),
                                                  border: Border.all(color: Colors.white, width: 2.2),
                                                  boxShadow: const [
                                                    BoxShadow(
                                                      color: Color(0x402563eb),
                                                      blurRadius: 4,
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                              decoration: BoxDecoration(
                                                color: const Color(0xff1e40af),
                                                borderRadius: BorderRadius.circular(6),
                                              ),
                                              child: const Text(
                                                'Posisi Anda',
                                                style: TextStyle(
                                                  color: Colors.white,
                                                  fontSize: 8.5,
                                                  fontWeight: FontWeight.w700,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    );
                                  }(),
                                ],

                                // PIN MERAH ALA GOOGLE MAPS TEPAT DI ATAS RAK/DOK YANG DIPILIH
                                if (inspectedNode != null && !isRouteActive)
                                  Positioned(
                                    left: inspectedNode.position.dx - 19,
                                    top: inspectedNode.bounds.top - 38,
                                    child: IgnorePointer(
                                      child: _GoogleMapsRedPin(
                                        pulseProgress: _pulseAnimCtrl.value,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          ),
                        ),
                      );
                    },
                  ),
                ),

                // 2. FLOATING BAR DI ATAS (Google Maps Search Bar atau Route Card)
                if (!widget.isTaskMode)
                  Positioned(
                    top: 10,
                    left: 14,
                    right: 14,
                    child: isRouteActive
                        ? _buildGoogleMapsRouteHeader(allNodes, startNode, destNode)
                        : _buildGoogleMapsSearchBar(allNodes, inspectedNode),
                  ),

                // 3. FLOATING KONTROL RECENTER & ZOOM (ALA GOOGLE MAPS)
                AnimatedPositioned(
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  right: 14,
                  bottom: widget.isTaskMode
                      ? math.max(24.0, (widget.taskBottomInset ?? 220.0) + 12.0)
                      : (isRouteActive
                          ? 172
                          : (inspectedNode != null
                              ? (_isPlaceSheetExpanded ? 172 : 104)
                              : 24)),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      // Tombol Toggle 2D / 3D
                      _buildRoundMapButton(
                        icon: _is3DView ? Icons.layers_rounded : Icons.view_in_ar_rounded,
                        iconColor: _is3DView ? brandTextColor(context) : inkColor(context),
                        tooltip: _is3DView ? 'Tampilan 2D' : 'Tampilan 3D',
                        onTap: () => setState(() => _is3DView = !_is3DView),
                      ),
                      const SizedBox(height: 10),
                      // Tombol Recenter / My Location bulat putih dengan target biru
                      _buildRoundMapButton(
                        icon: Icons.my_location_rounded,
                        iconColor: const Color(0xff2563eb),
                        tooltip: 'Fokus ke Posisi Saya',
                        onTap: () => _focusOnUser(allNodes),
                      ),
                      const SizedBox(height: 10),
                      // Tombol Zoom In & Out
                      Container(
                        decoration: BoxDecoration(
                          color: surfaceColor(context),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: borderColor(context)),
                          boxShadow: const [
                            BoxShadow(color: Color(0x18000000), blurRadius: 6, offset: Offset(0, 2)),
                          ],
                        ),
                        child: Column(
                          children: [
                            IconButton(
                              icon: Icon(Icons.add_rounded, size: 20, color: inkColor(context)),
                              onPressed: _zoomIn,
                              tooltip: context.t('map.zoomIn'),
                              constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                            ),
                            Container(width: 20, height: 1, color: borderColor(context)),
                            IconButton(
                              icon: Icon(Icons.remove_rounded, size: 20, color: inkColor(context)),
                              onPressed: _zoomOut,
                              tooltip: context.t('map.zoomOut'),
                              constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                // 4. FLOATING BOTTOM SHEET (Place Sheet atau Route Sheet ala Google Maps)
                if (!widget.isTaskMode && isRouteActive)
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 8,
                    child: _buildGoogleMapsRouteSheet(
                      startNode: startNode,
                      destNode: destNode,
                      distanceMeters: distanceMeters,
                      estimatedSeconds: estimatedSeconds,
                      steps: steps,
                    ),
                  )
                else if (!widget.isTaskMode && inspectedNode != null)
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 8,
                    child: _buildGoogleMapsPlaceSheet(
                      s: s,
                      inspectedNode: inspectedNode,
                      inspectedRackDetails: inspectedRackDetails,
                      allNodes: allNodes,
                    ),
                  ),
              ],
            ),
    );

    if (widget.isEmbeddedInShell || widget.isTaskMode) {
      return SizedBox.expand(child: content);
    }

    return Scaffold(
      backgroundColor: canvasColor(context),
      body: SafeArea(child: content),
    );
  }

  // Header Mode List View
  Widget _buildListViewHeader() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      color: surfaceColor(context),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            context.t('map.allRacksAndDocks'),
            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: inkColor(context)),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              FilterChip(
                label: Text(
                  context.t('map.bookmarkCount', {'count': _bookmarkedIds.length}),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: _showBookmarkedOnly ? brandTextColor(context) : inkColor(context),
                  ),
                ),
                selected: _showBookmarkedOnly,
                selectedColor: brandSoftColor(context),
                checkmarkColor: brandTextColor(context),
                visualDensity: VisualDensity.compact,
                onSelected: (v) => setState(() => _showBookmarkedOnly = v),
              ),
              const SizedBox(width: 6),
              FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: brandSoftColor(context),
              foregroundColor: brandTextColor(context),
              visualDensity: VisualDensity.compact,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
            ),
            icon: const Icon(Icons.map_rounded, size: 16),
            label: const Text('Buka Peta 2D', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
            onPressed: () => setState(() {
              _isListView = false;
              _hasInitialFit = false;
            }),
          ),
            ],
          ),
        ],
      ),
    );
  }

  // Tombol Bulat Mengambang (Recenter)
  Widget _buildRoundMapButton({
    required IconData icon,
    required Color iconColor,
    required String tooltip,
    required VoidCallback onTap,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: surfaceColor(context),
        shape: BoxShape.circle,
        border: Border.all(color: borderColor(context)),
        boxShadow: const [
          BoxShadow(color: Color(0x18000000), blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: IconButton(
        icon: Icon(icon, color: iconColor, size: 20),
        tooltip: tooltip,
        visualDensity: VisualDensity.compact,
        onPressed: onTap,
      ),
    );
  }

  // 1. Floating Google Maps Search Bar (Mode Eksplorasi)
  Widget _buildGoogleMapsSearchBar(
    Map<String, _SpatialNode> allNodes,
    _SpatialNode? inspectedNode,
  ) {
    return Container(
      height: 48,
      padding: const EdgeInsets.symmetric(horizontal: 14),
      decoration: BoxDecoration(
        color: surfaceColor(context),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: borderColor(context)),
        boxShadow: const [
          BoxShadow(color: Color(0x18000000), blurRadius: 10, offset: Offset(0, 2)),
        ],
      ),
      child: Row(
        children: [
          Icon(Icons.search_rounded, color: slateColor(context), size: 22),
          const SizedBox(width: 10),
          Expanded(
            child: InkWell(
              onTap: () => _showLocationPicker(isStart: false, allNodes: allNodes),
              child: Text(
                inspectedNode != null ? inspectedNode.label : context.t('map.searchHint'),
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: inspectedNode != null ? FontWeight.w800 : FontWeight.w500,
                  color: inspectedNode != null ? inkColor(context) : mutedColor(context),
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ),
          if (inspectedNode != null)
            IconButton(
              icon: Icon(Icons.close_rounded, size: 18, color: slateColor(context)),
              visualDensity: VisualDensity.compact,
              tooltip: context.t('common.close'),
              onPressed: () => setState(() => _inspectedNodeId = null),
            ),
          IconButton(
            tooltip: _isListView ? context.t('map.open2dMap') : context.t('map.allRacksAndDocks'),
            icon: Icon(
              _isListView ? Icons.map_rounded : Icons.view_list_rounded,
              color: inkColor(context),
              size: 20,
            ),
            visualDensity: VisualDensity.compact,
            onPressed: () => setState(() => _isListView = !_isListView),
          ),
        ],
      ),
    );
  }

  // 2. Floating Google Maps Route Header (Mode Rute Navigasi)
  Widget _buildGoogleMapsRouteHeader(
    Map<String, _SpatialNode> allNodes,
    _SpatialNode? startNode,
    _SpatialNode? destNode,
  ) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: line),
        boxShadow: const [
          BoxShadow(color: Color(0x18000000), blurRadius: 10, offset: Offset(0, 3)),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              // Tombol Kembali ke Mode Eksplorasi
              IconButton(
                icon: const Icon(Icons.arrow_back_rounded, size: 20, color: brandInk),
                visualDensity: VisualDensity.compact,
                tooltip: 'Tutup Rute Navigasi',
                onPressed: () {
                  setState(() {
                    _isRouteMode = false;
                    _startLocationId = null;
                  });
                },
              ),
              const SizedBox(width: 4),
              Expanded(
                child: Column(
                  children: [
                    // Input Titik Awal
                    InkWell(
                      onTap: () => _showLocationPicker(isStart: true, allNodes: allNodes),
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                        decoration: BoxDecoration(
                          color: const Color(0xfff8fafc),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xffe2e8f0)),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 10,
                              height: 10,
                              decoration: const BoxDecoration(
                                color: Color(0xff16a34a),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                startNode != null ? startNode.label : 'Pilih titik awal...',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: startNode != null ? FontWeight.w800 : FontWeight.w500,
                                  color: startNode != null ? brandInk : muted,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            InkWell(
                              onTap: () => _scanQrForLocation(isStart: true),
                              child: const Icon(Icons.qr_code_scanner_rounded, size: 14, color: brand),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    // Input Titik Tujuan
                    InkWell(
                      onTap: () => _showLocationPicker(isStart: false, allNodes: allNodes),
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                        decoration: BoxDecoration(
                          color: const Color(0xfff8fafc),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xffe2e8f0)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.location_on_rounded, size: 12, color: Color(0xffe11d48)),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text(
                                destNode != null ? destNode.label : 'Pilih tujuan...',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: destNode != null ? FontWeight.w800 : FontWeight.w500,
                                  color: destNode != null ? brandInk : muted,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            InkWell(
                              onTap: () => _scanQrForLocation(isStart: false),
                              child: const Icon(Icons.qr_code_scanner_rounded, size: 14, color: Color(0xffe11d48)),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                tooltip: 'Tukar Posisi',
                icon: const Icon(Icons.swap_vert_rounded, color: brand, size: 22),
                visualDensity: VisualDensity.compact,
                onPressed: _swapStartAndDestination,
              ),
            ],
          ),
          const SizedBox(height: 8),
          // Baris Pilihan Mode Transportasi
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: NavigationTransportMode.values.map((mode) {
              final isSel = _transportMode == mode;
              return Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: InkWell(
                  onTap: () {
                    HapticFeedback.selectionClick().ignore();
                    setState(() => _transportMode = mode);
                  },
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: isSel ? brand : const Color(0xfff8fafc),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: isSel ? brand : line),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(mode.icon, size: 13, color: isSel ? Colors.white : brandSlate),
                        const SizedBox(width: 4),
                        Text(
                          mode.label,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: isSel ? FontWeight.w800 : FontWeight.w600,
                            color: isSel ? Colors.white : brandInk,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
        ],
      ),
    );
  }

  // 3. Floating Google Maps Place Sheet (Sesuai Persis Tangkapan Layar Pengguna)
  Widget _buildGoogleMapsPlaceSheet({
    required WarehouseState s,
    required _SpatialNode inspectedNode,
    required Map<String, dynamic>? inspectedRackDetails,
    required Map<String, _SpatialNode> allNodes,
  }) {
    final totalUnits = (inspectedRackDetails?['totalUnits'] as int?) ?? 0;
    final items = (inspectedRackDetails?['items'] as List<StockItem>?) ?? [];

    return GestureDetector(
      onVerticalDragUpdate: (details) {
        final dy = details.delta.dy;
        if (dy < -4 && !_isPlaceSheetExpanded) {
          setState(() => _isPlaceSheetExpanded = true);
        } else if (dy > 4 && _isPlaceSheetExpanded) {
          setState(() => _isPlaceSheetExpanded = false);
        }
      },
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOutCubic,
        padding: EdgeInsets.fromLTRB(16, 8, 16, _isPlaceSheetExpanded ? 14 : 10),
        decoration: BoxDecoration(
          color: surfaceColor(context),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: borderColor(context)),
          boxShadow: const [
            BoxShadow(color: Color(0x1a000000), blurRadius: 14, offset: Offset(0, 3)),
          ],
        ),
        child: AnimatedSize(
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Drag handle tengah (tap atau swipe untuk expand/minimize)
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _isPlaceSheetExpanded = !_isPlaceSheetExpanded),
                child: Center(
                  child: Container(
                    width: 36,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 8),
                    decoration: BoxDecoration(
                      color: const Color(0xffcbd5e1),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
              ),

          // Header Informasi Tempat / Rak
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      (_inspectedBay != null && _inspectedLevel != null)
                          ? '${inspectedNode.id} • Bay $_inspectedBay • Lv $_inspectedLevel${_inspectedSlot != null ? ' • S$_inspectedSlot' : ''}'
                          : inspectedNode.id,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.2,
                        color: inkColor(context),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            '${inspectedNode.zone} • ${inspectedNode.aisle}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: slateColor(context),
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                          decoration: BoxDecoration(
                            color: totalUnits > 0
                                ? (isDarkMode(context) ? darkSuccessBg : lightSuccessBg)
                                : elevatedColor(context),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            totalUnits > 0 ? '● $totalUnits ${context.t('common.units')}' : '● ${context.t('map.emptyRack')}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: totalUnits > 0
                                  ? (isDarkMode(context) ? darkSuccessText : lightSuccessText)
                                  : slateColor(context),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    icon: Icon(
                      _bookmarkedIds.contains(inspectedNode.id)
                          ? Icons.bookmark_rounded
                          : Icons.bookmark_border_rounded,
                      size: 20,
                      color: _bookmarkedIds.contains(inspectedNode.id) ? brand : brandSlate,
                    ),
                    visualDensity: VisualDensity.compact,
                    tooltip: _bookmarkedIds.contains(inspectedNode.id) ? context.t('map.removeBookmark') : context.t('map.saveBookmark'),
                    onPressed: () {
                      final added = !_bookmarkedIds.contains(inspectedNode.id);
                      setState(() {
                        if (added) {
                          _bookmarkedIds.add(inspectedNode.id);
                        } else {
                          _bookmarkedIds.remove(inspectedNode.id);
                        }
                      });
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(added
                              ? 'Rak ${inspectedNode.id} disimpan di bookmark'
                              : 'Rak ${inspectedNode.id} dihapus dari bookmark'),
                          duration: const Duration(seconds: 1),
                          behavior: SnackBarBehavior.floating,
                        ),
                      );
                    },
                  ),
                  IconButton(
                    icon: const Icon(Icons.close_rounded, size: 22, color: brandSlate),
                    tooltip: 'Tutup',
                    constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                    onPressed: () => setState(() {
                      _inspectedNodeId = null;
                      _inspectedBay = null;
                      _inspectedLevel = null;
                      _inspectedSlot = null;
                      _isPlaceSheetExpanded = false;
                    }),
                  ),
                ],
              ),
            ],
          ),

          if (_isPlaceSheetExpanded) ...[
          const SizedBox(height: 10),

          // Deretan Tombol Kapsul Aksi (3 tombol pas memenuhi lebar kartu)
          Row(
            children: [
              // 1. [ ↱ Rute ] (Primary Teal/Olive Filled Pill)
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xff0e7490),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                  ),
                  icon: const Icon(Icons.directions_rounded, size: 16),
                  label: const Text(
                    'Rute',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                  ),
                  onPressed: () {
                    HapticFeedback.mediumImpact().ignore();
                    final defaultDockId = allNodes.values
                        .firstWhere(
                          (n) => n.zone == 'Pintu Masuk' || n.label.toLowerCase().contains('pintu'),
                          orElse: () => allNodes.values.firstWhere((n) => n.isDock, orElse: () => allNodes.values.first),
                        )
                        .id;
                    setState(() {
                      _destLocationId = inspectedNode.id;
                      _startLocationId ??= defaultDockId;
                      _isRouteMode = true;
                      _backendRouteWaypoints = null;
                      _backendDistanceMeters = null;
                      _lastFetchedPathKey = null;
                    });
                  },
                ),
              ),
              const SizedBox(width: 8),

              // 2. [ ▲ Mulai ] (Light Cyan Pill)
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: isDarkMode(context) ? darkInfoBg : const Color(0xffcffafe),
                    foregroundColor: isDarkMode(context) ? darkInfoText : const Color(0xff0e7490),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                  ),
                  icon: const Icon(Icons.navigation_rounded, size: 15),
                  label: Text(
                    context.t('map.startBtn'),
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                  ),
                  onPressed: () {
                    HapticFeedback.mediumImpact().ignore();
                    final defaultDockId = allNodes.values
                        .firstWhere(
                          (n) => n.zone == 'Pintu Masuk' || n.label.toLowerCase().contains('pintu'),
                          orElse: () => allNodes.values.firstWhere((n) => n.isDock, orElse: () => allNodes.values.first),
                        )
                        .id;
                    setState(() {
                      _destLocationId = inspectedNode.id;
                      _startLocationId ??= defaultDockId;
                      _isRouteMode = true;
                      _backendRouteWaypoints = null;
                      _backendDistanceMeters = null;
                      _lastFetchedPathKey = null;
                    });
                  },
                ),
              ),
              const SizedBox(width: 8),

              // 3. [ 📷 Scan QR ] (Outlined Pill)
              Expanded(
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: inkColor(context),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    side: BorderSide(color: controlBorderColor(context)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                  ),
                  icon: Icon(Icons.qr_code_scanner_rounded, size: 15, color: brandTextColor(context)),
                  label: Text(
                    context.t('map.scanQrBtn'),
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                  onPressed: () => _scanQrForLocation(isStart: false),
                ),
              ),
            ],
          ),

          // Preview Ringkas Produk di Rak jika ada
          if (items.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: const Color(0xfff8fafc),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xffe2e8f0)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.shelves, size: 14, color: brand),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      items.take(3).map((i) => '${i.sku} (${i.quantity})').join(', '),
                      style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: brandInk),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ],
              ),
            ),
          ],
          ],
        ],
      ),
      ),
      ),
    );
  }

  // 4. Floating Google Maps Route Sheet (Mode Navigasi)
  Widget _buildGoogleMapsRouteSheet({
    required _SpatialNode? startNode,
    required _SpatialNode? destNode,
    required double distanceMeters,
    required int estimatedSeconds,
    required List<String> steps,
  }) {
    final s = context.read<WarehouseState>();

    return Container(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
      decoration: BoxDecoration(
        color: surfaceColor(context),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: borderColor(context)),
        boxShadow: const [
          BoxShadow(color: Color(0x1a000000), blurRadius: 14, offset: Offset(0, 3)),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(bottom: 8),
              decoration: BoxDecoration(
                color: const Color(0xffcbd5e1),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Icon(_transportMode.icon, color: brandTextColor(context), size: 20),
                  const SizedBox(width: 8),
                  Text(
                    context.t('map.routeMetrics', {'dist': distanceMeters.toStringAsFixed(0), 'sec': estimatedSeconds}),
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: inkColor(context)),
                  ),
                ],
              ),
              TextButton(
                onPressed: () => _showTurnByTurnModal(steps, distanceMeters, estimatedSeconds),
                style: TextButton.styleFrom(
                  visualDensity: VisualDensity.compact,
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                ),
                child: const Text('Detail Belokan ›', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: brand)),
              ),
            ],
          ),
          if (destNode != null) ...[
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: brand,
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                onPressed: () {
                  HapticFeedback.mediumImpact().ignore();
                  s.selectRackFromMap(destNode.id);
                  if (widget.isEmbeddedInShell) {
                    widget.onSwitchToScanner?.call();
                  } else {
                    Navigator.pop(context);
                  }
                  ScaffoldMessenger.of(context).hideCurrentSnackBar();
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Row(
                        children: [
                          const Icon(Icons.check_circle_rounded, color: Colors.white, size: 18),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Menuju ke rak ${destNode.id}. Siap dipindai di Scanner.',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                        ],
                      ),
                      backgroundColor: brand,
                      behavior: SnackBarBehavior.floating,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      duration: const Duration(seconds: 2),
                    ),
                  );
                },
                icon: const Icon(Icons.qr_code_scanner_rounded, size: 18),
                label: Text(
                  'Tiba di Rak ${destNode.id} (Buka Scanner) ›',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  // Modal Daftar Stok Produk di Rak
  void _showRackItemsModal(BuildContext context, String rackCode, List<StockItem> items) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(color: const Color(0xffcbd5e1), borderRadius: BorderRadius.circular(2)),
                ),
              ),
              const SizedBox(height: 12),
              Text('Daftar Stok di $rackCode', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: brandInk)),
              const SizedBox(height: 10),
              if (items.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 24),
                  child: Center(
                    child: Text('Tidak ada produk tersimpan di rak ini.', style: TextStyle(color: brandSlate, fontSize: 12)),
                  ),
                )
              else
                Flexible(
                  child: ListView.separated(
                    shrinkWrap: true,
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const Divider(height: 1, color: line),
                    itemBuilder: (ctx, i) {
                      final item = items[i];
                      return ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(Icons.inventory_2_outlined, color: brand, size: 20),
                        title: Text(item.name, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                        subtitle: Text(item.sku, style: const TextStyle(fontSize: 10, color: brandSlate)),
                        trailing: Text('${item.quantity} unit', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: brandInk)),
                      );
                    },
                  ),
                ),
            ],
          ),
        );
      },
    );
  }

  void _showTurnByTurnModal(List<String> steps, double distanceMeters, int estimatedSeconds) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: const Color(0xffcbd5e1),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Panduan Arah Langkah demi Langkah',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: brandInk),
                  ),
                  Text(
                    '${distanceMeters.toStringAsFixed(0)} m • $estimatedSeconds dtk',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: brand),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: steps.length,
                  separatorBuilder: (_, __) => const Divider(height: 1, color: line),
                  itemBuilder: (ctx, i) {
                    final isFirst = i == 0;
                    final isLast = i == steps.length - 1;
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Row(
                        children: [
                          Container(
                            width: 22,
                            height: 22,
                            decoration: BoxDecoration(
                              color: isFirst
                                  ? const Color(0xfff0fdf4)
                                  : isLast
                                      ? const Color(0xfffff1f2)
                                      : const Color(0xfff8fafc),
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: isFirst
                                    ? const Color(0xff86efac)
                                    : isLast
                                        ? const Color(0xfffecdd3)
                                        : const Color(0xffcbd5e1),
                              ),
                            ),
                            child: Center(
                              child: Text(
                                '${i + 1}',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  color: isFirst
                                      ? const Color(0xff166534)
                                      : isLast
                                          ? const Color(0xffe11d48)
                                          : brandInk,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              steps[i],
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: isLast || isFirst ? FontWeight.w800 : FontWeight.w600,
                                color: brandInk,
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildListViewLayout(
    WarehouseState s,
    Map<String, _SpatialNode> allNodes,
    Map<String, Map<String, dynamic>> rackData,
  ) {
    final filtered = allNodes.values.where((node) {
      if (_showBookmarkedOnly && !_bookmarkedIds.contains(node.id)) return false;
      if (_listQuery.isEmpty) return true;
      final matchId = node.id.toLowerCase().contains(_listQuery);
      final matchZone = node.zone.toLowerCase().contains(_listQuery);
      final matchAisle = node.aisle.toLowerCase().contains(_listQuery);
      return matchId || matchZone || matchAisle;
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
          child: TextField(
            controller: _listSearchCtrl,
            onChanged: (v) => setState(() => _listQuery = v.trim().toLowerCase()),
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: brandInk),
            decoration: InputDecoration(
              hintText: 'Cari kode rak (cth: RACK-A1, DOK-1)...',
              prefixIcon: const Icon(Icons.search_rounded, size: 18, color: brandSlate),
              suffixIcon: _listQuery.isNotEmpty
                  ? IconButton(
                      icon: const Icon(Icons.clear_rounded, size: 16),
                      onPressed: () {
                        _listSearchCtrl.clear();
                        setState(() => _listQuery = '');
                      },
                    )
                  : null,
              filled: true,
              fillColor: Colors.white,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: line)),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: line)),
              focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: brand, width: 1.5)),
            ),
          ),
        ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
            itemCount: filtered.length,
            itemBuilder: (ctx, i) {
              final node = filtered[i];
              final data = rackData[node.id];
              final totalUnits = (data?['totalUnits'] as int?) ?? 0;
              final isStart = node.id == _startLocationId;
              final isDest = node.id == _destLocationId;

              return Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: isStart
                        ? const Color(0xff16a34a)
                        : isDest
                            ? const Color(0xffe11d48)
                            : line,
                    width: (isStart || isDest) ? 1.5 : 1,
                  ),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 30,
                      height: 30,
                      decoration: BoxDecoration(
                        color: node.isDock ? const Color(0xfffef3c7) : brandSoft,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Center(
                        child: Icon(
                          node.isDock ? Icons.local_shipping_rounded : Icons.grid_view_rounded,
                          color: node.isDock ? const Color(0xffb45309) : brand,
                          size: 15,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            node.id,
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900, fontFamily: 'monospace', color: brandInk),
                          ),
                          Text(
                            '${node.zone} • ${node.aisle} • ${totalUnits > 0 ? '$totalUnits Unit' : 'Kosong'}',
                            style: const TextStyle(fontSize: 10, color: brandSlate),
                          ),
                        ],
                      ),
                    ),
                    Row(
                      children: [
                        IconButton(
                          tooltip: 'Set Awal',
                          icon: Icon(Icons.trip_origin_rounded, color: isStart ? const Color(0xff16a34a) : brandSlate, size: 18),
                          visualDensity: VisualDensity.compact,
                          onPressed: () {
                            setState(() {
                              _startLocationId = node.id;
                              _isListView = false;
                              _backendRouteWaypoints = null;
                              _backendDistanceMeters = null;
                              _lastFetchedPathKey = null;
                              if (_destLocationId != null) {
                                _isRouteMode = true;
                              }
                            });
                          },
                        ),
                        IconButton(
                          tooltip: 'Set Tujuan',
                          icon: Icon(Icons.flag_rounded, color: isDest ? const Color(0xffe11d48) : brandSlate, size: 18),
                          visualDensity: VisualDensity.compact,
                          onPressed: () {
                            setState(() {
                              _destLocationId = node.id;
                              _isListView = false;
                              _backendRouteWaypoints = null;
                              _backendDistanceMeters = null;
                              _lastFetchedPathKey = null;
                              if (_startLocationId != null) {
                                _isRouteMode = true;
                              }
                            });
                          },
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

/// Pin Merah Khas Google Maps untuk Menandai Lokasi/Rak yang Dipilih di Peta
class _GoogleMapsRedPin extends StatelessWidget {
  final double pulseProgress;

  const _GoogleMapsRedPin({required this.pulseProgress});

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Transform.translate(
          offset: Offset(0, -pulseProgress * 4),
          child: Stack(
            alignment: Alignment.center,
            children: [
              const Icon(
                Icons.location_on_rounded,
                color: Color(0xffea4335), // Warna Merah Google Maps
                size: 38,
                shadows: [
                  Shadow(color: Color(0x3a000000), blurRadius: 6, offset: Offset(0, 3)),
                ],
              ),
              Positioned(
                top: 8,
                child: Container(
                  width: 9,
                  height: 9,
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          width: 8,
          height: 3,
          decoration: BoxDecoration(
            color: Colors.black26,
            borderRadius: BorderRadius.circular(4),
          ),
        ),
      ],
    );
  }
}

Color _parseColor(String? hexString, {Color defaultColor = const Color(0xff5c732b)}) {
  if (hexString == null || hexString.isEmpty) return defaultColor;
  try {
    String hex = hexString.replaceAll('#', '');
    if (hex.length == 6) {
      hex = 'FF$hex';
    }
    return Color(int.parse(hex, radix: 16));
  } catch (_) {
    return defaultColor;
  }
}

/// CustomPainter untuk Denah Arsitektur CAD Gudang 2D (100% Sesuai Web Layout Engine)
class _WarehouseFloorPlanPainter extends CustomPainter {
  final Map<String, dynamic>? layout;
  final Map<String, _SpatialNode> allNodes;
  final String? inspectedNodeId;
  final bool isRouteActive;
  final String? startLocationId;
  final String? destLocationId;
  final double pulseProgress;
  final bool is3DView;
  final bool isDark;

  _WarehouseFloorPlanPainter({
    this.layout,
    required this.allNodes,
    this.inspectedNodeId,
    this.isRouteActive = false,
    this.startLocationId,
    this.destLocationId,
    this.pulseProgress = 0.0,
    this.is3DView = false,
    this.isDark = false,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final warehouse = layout?['warehouse'] as Map<String, dynamic>? ?? {};
    final whW = (warehouse['width_mm'] as num?)?.toDouble() ?? 15000.0;
    final whL = (warehouse['length_mm'] as num?)?.toDouble() ?? 10000.0;
    const margin = 20.0;
    final drawW = size.width - (margin * 2);
    final scale = drawW / whW;
    const offsetX = margin;
    const offsetY = margin;

    final outerRect = Rect.fromLTWH(offsetX, offsetY, whW * scale, whL * scale);
    final outerRRect = RRect.fromRectAndRadius(outerRect, Radius.zero);

    // 1. Bayangan lembut & lantai gudang (menyatu mulus tanpa kotak ruler)
    canvas.drawRRect(
      outerRRect.shift(const Offset(0, 3)),
      Paint()
        ..color = const Color(0x140f172a)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
    );
    canvas.drawRRect(
      outerRRect,
      Paint()..color = isDark ? darkSurface : Colors.white,
    );

    // 2. Grid Lantai Halus (1m minor & 5m major agar tidak mengganggu keterbacaan lorong/rak)
    canvas.save();
    canvas.clipRRect(outerRRect);
    final minorGridPaint = Paint()
      ..color = isDark ? const Color(0xff24473e) : const Color(0xffe2e8f0)
      ..strokeWidth = 0.6;
    final majorGridPaint = Paint()
      ..color = isDark ? const Color(0xff2d6a5a) : const Color(0xffcbd5e1)
      ..strokeWidth = 0.9;

    for (double x = 1000; x < whW; x += 1000) {
      final isMajor = (x % 5000) == 0;
      final cx = offsetX + (x * scale);
      canvas.drawLine(
        Offset(cx, offsetY),
        Offset(cx, offsetY + (whL * scale)),
        isMajor ? majorGridPaint : minorGridPaint,
      );
    }
    for (double y = 1000; y < whL; y += 1000) {
      final isMajor = (y % 5000) == 0;
      final cy = offsetY + (y * scale);
      canvas.drawLine(
        Offset(offsetX, cy),
        Offset(offsetX + (whW * scale), cy),
        isMajor ? majorGridPaint : minorGridPaint,
      );
    }
    canvas.restore();

    // Dinding Perimeter Gudang (outline Mint SUSUNO)
    final wallPaint = Paint()
      ..color = mintLogo
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0;
    canvas.drawRRect(outerRRect, wallPaint);

    // 3. Zona Gudang (Translucent Fill & Border)
    final zones = (layout?['zones'] as List?)?.cast<Map<String, dynamic>>() ?? [];
    for (final z in zones) {
      final zx = offsetX + (((z['x_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final zy = offsetY + (((z['y_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final zw = ((z['width_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final zl = ((z['length_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final colorHex = (z['color_hex'] ?? '#5c732b').toString();
      final zoneColor = _parseColor(colorHex);
      final zoneRect = Rect.fromLTWH(zx, zy, zw, zl);

      canvas.drawRect(zoneRect, Paint()..color = zoneColor.withValues(alpha: 0.10));
      canvas.drawRect(
        zoneRect,
        Paint()
          ..color = zoneColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.2,
      );

      final zoneName = (z['name'] ?? z['zone_code'] ?? 'ZONA').toString().toUpperCase();
      if (zw > 24) {
        _drawText(
          canvas,
          zoneName,
          Offset(zx + 6, zy + 6),
          TextStyle(
            fontSize: 8.5,
            fontWeight: FontWeight.w900,
            color: zoneColor,
            letterSpacing: 0.3,
          ),
        );
        _drawOrientationBadge(canvas, zoneRect, zw >= zl);
      }
    }

    // 4. Lorong & Jalur Lintasan (Aisles - Two Pass Rendering)
    final aisles = (layout?['aisles'] as List?)?.cast<Map<String, dynamic>>() ?? [];

    // Pass 1: Floor Bed Fills (Menyatukan persimpangan)
    for (final a in aisles) {
      final ax = offsetX + (((a['x_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final ay = offsetY + (((a['y_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final aw = ((a['width_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final al = ((a['length_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final aisleRect = Rect.fromLTWH(ax, ay, aw, al);

      final isBoth = a['type'] == 'both' ||
          a['direction'] == 'both' ||
          (a['is_both'] == true) ||
          (a['name'] ?? '').toString().toLowerCase().contains('bersama');
      final isForklift = !isBoth &&
          ((a['name'] ?? '').toString().toLowerCase().contains('forklift') ||
              (a['aisle_code'] ?? '').toString().toLowerCase().contains('forklift') ||
              a['direction'] == 'forklift');

      if (isBoth) {
        // Base fill kuning + diagonal stripes hijau 45 derajat
        canvas.drawRect(aisleRect, Paint()..color = const Color(0xfffef08a));
        canvas.save();
        canvas.clipRect(aisleRect);
        final stripePaint = Paint()
          ..color = const Color(0xff16a34a)
          ..strokeWidth = 2.0;
        final span = aw + al;
        for (double s = -span; s <= span * 2; s += 10.0) {
          canvas.drawLine(Offset(ax + s, ay - 10), Offset(ax + s + al + 20, ay + al + 10), stripePaint);
        }
        canvas.restore();
      } else if (isForklift) {
        canvas.drawRect(aisleRect, Paint()..color = const Color(0xfffef08a));
      } else {
        canvas.drawRect(aisleRect, Paint()..color = const Color(0xff86efac));
      }
    }

    // Pass 2: Borders, Centerlines, Badges & Labels
    for (final a in aisles) {
      final ax = offsetX + (((a['x_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final ay = offsetY + (((a['y_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final aw = ((a['width_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final al = ((a['length_mm'] as num?)?.toDouble() ?? 2000.0) * scale;
      final aisleRect = Rect.fromLTWH(ax, ay, aw, al);
      final isHoriz = aw >= al;

      final isBoth = a['type'] == 'both' ||
          a['direction'] == 'both' ||
          (a['is_both'] == true) ||
          (a['name'] ?? '').toString().toLowerCase().contains('bersama');
      final isForklift = !isBoth &&
          ((a['name'] ?? '').toString().toLowerCase().contains('forklift') ||
              (a['aisle_code'] ?? '').toString().toLowerCase().contains('forklift') ||
              a['direction'] == 'forklift');

      final borderColor = isBoth || isForklift ? const Color(0xffca8a04) : const Color(0xff16a34a);
      canvas.drawRect(
        aisleRect,
        Paint()
          ..color = borderColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = isBoth ? 1.5 : 1.2,
      );

      // Centerline dash
      final centerDashPaint = Paint()
        ..color = isBoth
            ? const Color(0x8c16a34a)
            : (isForklift ? const Color(0x73d97706) : const Color(0x6664748b))
        ..strokeWidth = 1.0;
      if (isHoriz) {
        final midY = ay + al / 2;
        for (double x = ax + 8; x < ax + aw - 8; x += 12) {
          canvas.drawLine(Offset(x, midY), Offset(math.min(x + 7, ax + aw - 8), midY), centerDashPaint);
        }
      } else {
        final midX = ax + aw / 2;
        for (double y = ay + 8; y < ay + al - 8; y += 12) {
          canvas.drawLine(Offset(midX, y), Offset(midX, math.min(y + 7, ay + al - 8)), centerDashPaint);
        }
      }

      // Label teks terpusat (seragam dengan Web 2D: pill latar agar garis putus-putus tidak menabrak teks)
      final code = (a['aisle_code'] ?? '').toString();
      final baseName = (a['name'] ?? (isBoth ? 'Jalur Bersama' : (isForklift ? 'Jalur Forklift' : 'Lorong'))).toString();
      final label = code.isNotEmpty ? '$code • $baseName' : baseName;
      final textColor = isBoth ? const Color(0xff14532d) : (isForklift ? const Color(0xff854d0e) : const Color(0xff14532d));

      final labelPillBg = isBoth ? const Color(0xffdcfce7) : (isForklift ? const Color(0xfffef08a) : const Color(0xfff0fdf4));
      if (aw > 10 && al > 10) {
        if (isHoriz) {
          _drawOrientationBadge(canvas, aisleRect, true);
          _drawOrientationBadgeAt(canvas, Rect.fromLTWH(aisleRect.right - math.min(13.0, aw * 0.42) - 4, aisleRect.top, math.min(13.0, aw * 0.42) + 4, al), true);
        } else {
          _drawOrientationBadge(canvas, aisleRect, false);
          _drawOrientationBadgeAt(canvas, Rect.fromLTWH(aisleRect.left, aisleRect.bottom - math.min(10.0, al * 0.42) - 4, aw, math.min(10.0, al * 0.42) + 4), false);
        }
        canvas.save();
        canvas.clipRect(aisleRect);
        if (isHoriz && aw > 34) {
          final tp = TextPainter(
            text: TextSpan(
              text: label,
              style: TextStyle(fontSize: 7.0, fontWeight: FontWeight.w800, color: textColor),
            ),
            textDirection: TextDirection.ltr,
            maxLines: 1,
            ellipsis: '...',
          )..layout(maxWidth: math.max(8.0, aw - 36));
          final tx = aisleRect.center.dx - tp.width / 2;
          final ty = aisleRect.center.dy - tp.height / 2;
          canvas.drawRect(Rect.fromLTWH(tx - 4, ty - 1, tp.width + 8, tp.height + 2), Paint()..color = labelPillBg);
          tp.paint(canvas, Offset(tx, ty));
        } else if (!isHoriz && al > 34) {
          final tp = TextPainter(
            text: TextSpan(
              text: label,
              style: TextStyle(fontSize: 7.0, fontWeight: FontWeight.w800, color: textColor),
            ),
            textDirection: TextDirection.ltr,
            maxLines: 1,
            ellipsis: '...',
          )..layout(maxWidth: math.max(8.0, al - 32));
          canvas.translate(aisleRect.center.dx, aisleRect.center.dy);
          canvas.rotate(-math.pi / 2);
          canvas.drawRect(Rect.fromLTWH(-tp.width / 2 - 4, -tp.height / 2 - 1, tp.width + 8, tp.height + 2), Paint()..color = labelPillBg);
          tp.paint(canvas, Offset(-tp.width / 2, -tp.height / 2));
        }
        canvas.restore();
      }
    }

    // 5. Objek Tata Letak: Dok Bongkar Muat & Pintu (mendukung snake_case & camelCase)
    final layoutObjects = ((layout?['layout_objects'] ?? layout?['layoutObjects']) as List?)?.cast<Map<String, dynamic>>() ?? [];
    for (final o in layoutObjects) {
      final type = (o['object_type'] ?? '').toString().toLowerCase();
      final ox = offsetX + (((o['x_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final oy = offsetY + (((o['y_mm'] as num?)?.toDouble() ?? 0.0) * scale);
      final ow = ((o['width_mm'] as num?)?.toDouble() ?? 3000.0) * scale;
      final ol = ((o['length_mm'] as num?)?.toDouble() ?? 3000.0) * scale;
      final objRect = Rect.fromLTWH(ox, oy, ow, ol);

      if (type == 'dock') {
        canvas.drawRect(objRect, Paint()..color = const Color(0xffeff6ff));
        canvas.drawRect(
          objRect,
          Paint()
            ..color = const Color(0xff2563eb)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.5,
        );
        canvas.save();
        canvas.clipRect(objRect);
        final dockName = (o['name'] ?? 'Area Dok Bongkar Muat').toString();
        final isVertDock = ol > ow * 1.4;
        final dockTp = TextPainter(
          text: TextSpan(
            text: dockName,
            style: const TextStyle(fontSize: 7.5, fontWeight: FontWeight.w800, color: Color(0xff1d4ed8)),
          ),
          textDirection: TextDirection.ltr,
          textAlign: TextAlign.center,
          maxLines: 2,
          ellipsis: '...',
        )..layout(maxWidth: math.max(8.0, (isVertDock ? ol : ow) - 10));
        if (isVertDock) {
          canvas.translate(objRect.center.dx, objRect.center.dy);
          canvas.rotate(math.pi / 2);
          dockTp.paint(canvas, Offset(-dockTp.width / 2, -dockTp.height / 2));
        } else {
          dockTp.paint(canvas, Offset(objRect.center.dx - dockTp.width / 2, objRect.center.dy - dockTp.height / 2));
        }
        canvas.restore();
      } else if (type.startsWith('door')) {
        final isEntry = type.contains('entry') || type.contains('masuk');
        final isExit = type.contains('exit') || type.contains('keluar');
        final doorFill = isEntry
            ? const Color(0xffecfdf5)
            : (isExit ? const Color(0xfffef2f2) : const Color(0xffeff6ff));
        final doorStroke = isEntry
            ? const Color(0xff16a34a)
            : (isExit ? const Color(0xffdc2626) : const Color(0xff2563eb));
        final doorTextCol = isEntry
            ? const Color(0xff15803d)
            : (isExit ? const Color(0xffb91c1c) : const Color(0xff1d4ed8));
        canvas.drawRect(objRect, Paint()..color = doorFill);
        canvas.drawRect(
          objRect,
          Paint()
            ..color = doorStroke
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.5,
        );
        final doorLabel = (o['name'] ?? 'Pintu').toString();
        final maxDoorSpan = ol > ow * 1.4 ? ol : ow;
        final doorTp = TextPainter(
          text: TextSpan(
            text: doorLabel,
            style: TextStyle(fontSize: 7.0, fontWeight: FontWeight.w800, color: doorTextCol),
          ),
          textDirection: TextDirection.ltr,
          maxLines: 1,
          ellipsis: '...',
        )..layout(maxWidth: math.max(8.0, maxDoorSpan - 8));
        canvas.save();
        canvas.clipRect(objRect);
        if (ol > ow * 1.4) {
          canvas.translate(objRect.center.dx, objRect.center.dy);
          canvas.rotate(-math.pi / 2);
          doorTp.paint(canvas, Offset(-doorTp.width / 2, -doorTp.height / 2));
        } else {
          doorTp.paint(canvas, Offset(objRect.center.dx - doorTp.width / 2, objRect.center.dy - doorTp.height / 2));
        }
        canvas.restore();
      } else if (type == 'pillar') {
        canvas.drawRect(objRect, Paint()..color = const Color(0xff64748b));
      }
    }

    // 6. Rak Penyimpanan (CAD Racks dengan Divider Slot & Titik Akses)
    final racks = (layout?['racks'] as List?)?.cast<Map<String, dynamic>>() ?? [];
    for (final r in racks) {
      final xMm = (r['x_mm'] as num?)?.toDouble() ?? 0.0;
      final yMm = (r['y_mm'] as num?)?.toDouble() ?? 0.0;
      final lenMm = (r['length_mm'] as num?)?.toDouble() ?? 2000.0;
      final depthMm = (r['depth_mm'] as num?)?.toDouble() ?? 600.0;
      final rot = (r['rotation'] as num?)?.toInt() ?? 0;

      final isRotated = rot == 90 || rot == 270;
      final wMm = isRotated ? depthMm : lenMm;
      final hMm = isRotated ? lenMm : depthMm;

      final rx = offsetX + (xMm * scale);
      final ry = offsetY + (yMm * scale);
      final rw = wMm * scale;
      final rh = hMm * scale;
      final rackRect = Rect.fromLTWH(rx, ry, rw, rh);

      final colorHex = (r['color_hex'] as String?);
      final customColor = colorHex != null && colorHex.isNotEmpty ? _parseColor(colorHex) : null;
      final isOccupied = (r['is_occupied'] == true) || ((r['occupied_slots'] as num?)?.toInt() ?? 0) > 0 || ((r['occupancy_pct'] as num?)?.toDouble() ?? 0) > 0;
      final fillColor = isOccupied ? const Color(0xff475569) : (customColor ?? const Color(0xffdce7c5));
      final strokeColor = isOccupied ? const Color(0xff1e293b) : (customColor ?? const Color(0xff3e5510));

      // Fill & Border (dengan efek balok 2.5D/3D jika _is3DView aktif)
      if (is3DView) {
        final levels = (r['levels_count'] as num?)?.toInt() ?? 3;
        final extX = -4.0 - (levels.clamp(1, 6) * 0.8);
        final extY = -6.0 - (levels.clamp(1, 6) * 1.2);
        final topRect = rackRect.shift(Offset(extX, extY));

        // Bayangan lembut di lantai
        canvas.drawRect(
          rackRect.shift(const Offset(3, 3)),
          Paint()..color = Colors.black.withValues(alpha: 0.12),
        );

        // Sisi samping kanan & bawah (extrusion 3D)
        final sidePath = Path()
          ..moveTo(rackRect.right, rackRect.top)
          ..lineTo(topRect.right, topRect.top)
          ..lineTo(topRect.right, topRect.bottom)
          ..lineTo(rackRect.right, rackRect.bottom)
          ..close();
        canvas.drawPath(sidePath, Paint()..color = strokeColor.withValues(alpha: 0.35));

        final frontPath = Path()
          ..moveTo(rackRect.left, rackRect.bottom)
          ..lineTo(topRect.left, topRect.bottom)
          ..lineTo(topRect.right, topRect.bottom)
          ..lineTo(rackRect.right, rackRect.bottom)
          ..close();
        canvas.drawPath(frontPath, Paint()..color = strokeColor.withValues(alpha: 0.50));

        // Permukaan atas rak
        canvas.drawRect(topRect, Paint()..color = fillColor.withValues(alpha: 0.92));
        canvas.drawRect(
          topRect,
          Paint()
            ..color = strokeColor
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.4,
        );
      } else {
        canvas.drawRect(rackRect, Paint()..color = fillColor);
        canvas.drawRect(
          rackRect,
          Paint()
            ..color = strokeColor
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.4,
        );
      }

      // Garis-garis tipis pembagi slot / kompartemen rak (#a78bfa violet)
      final slotPaint = Paint()
        ..color = const Color(0xffa78bfa)
        ..strokeWidth = 0.8;

      final bayCount = (r['bay_count'] as num?)?.toInt() ?? 0;
      final baseW = (r['slot_width_mm'] as num?)?.toDouble() ?? 1000.0;
      final baseD = (r['slot_depth_mm'] as num?)?.toDouble() ?? 500.0;
      final stepXMm = isRotated ? baseD : (bayCount > 1 ? lenMm / bayCount : baseW);
      final stepYMm = isRotated ? (bayCount > 1 ? lenMm / bayCount : baseW) : baseD;
      final stepX = stepXMm * scale;
      final stepY = stepYMm * scale;

      canvas.save();
      canvas.clipRect(rackRect);
      if (stepX > 4 && stepX < rw - 2) {
        for (double sx = rx + stepX; sx <= rx + rw - 2; sx += stepX) {
          canvas.drawLine(Offset(sx, ry), Offset(sx, ry + rh), slotPaint);
        }
      }
      if (stepY > 4 && stepY < rh - 2) {
        for (double sy = ry + stepY; sy <= ry + rh - 2; sy += stepY) {
          canvas.drawLine(Offset(rx, sy), Offset(rx + rw, sy), slotPaint);
        }
      }
      canvas.restore();

      // Green access dot on aisle access side
      final aisleAccess = (r['aisle_access'] as List?)?.cast<Map<String, dynamic>>() ?? [];
      final primary = aisleAccess.isNotEmpty ? aisleAccess.first : null;
      final side = primary?['access_side']?.toString() ?? 'bottom';
      final dotPaint = Paint()..color = const Color(0xff5c732b);
      const dotRadius = 2.5;

      if (side == 'left') {
        canvas.drawCircle(Offset(rx + 4, ry + rh / 2), dotRadius, dotPaint);
      } else if (side == 'right') {
        canvas.drawCircle(Offset(rx + rw - 4, ry + rh / 2), dotRadius, dotPaint);
      } else if (side == 'top') {
        canvas.drawCircle(Offset(rx + rw / 2, ry + 4), dotRadius, dotPaint);
      } else {
        canvas.drawCircle(Offset(rx + rw / 2, ry + rh - 4), dotRadius, dotPaint);
      }
    }

    // 7. Sorotan Mode Rute Navigasi (Start = Hijau, Dest = Merah)
    if (isRouteActive) {
      if (startLocationId != null && allNodes.containsKey(startLocationId)) {
        final startNode = allNodes[startLocationId]!;
        final pulseRect = startNode.bounds.inflate(3.0 + (pulseProgress * 3.0));
        canvas.drawRect(
          pulseRect,
          Paint()
            ..color = const Color(0xff16a34a).withValues(alpha: 0.4 + (pulseProgress * 0.4))
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.5,
        );
      }
      if (destLocationId != null && allNodes.containsKey(destLocationId)) {
        final destNode = allNodes[destLocationId]!;
        final pulseRect = destNode.bounds.inflate(3.0 + (pulseProgress * 3.0));
        canvas.drawRect(
          pulseRect,
          Paint()
            ..color = const Color(0xffe11d48).withValues(alpha: 0.4 + (pulseProgress * 0.4))
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.5,
        );
      }
    }

    // 8. CAD Selection Box & 4 Corner Handles (#0284c7)
    if (inspectedNodeId != null && allNodes.containsKey(inspectedNodeId)) {
      final selBounds = allNodes[inspectedNodeId]!.bounds;
      // Blue selection fill
      canvas.drawRect(selBounds, Paint()..color = const Color(0x260284c7));
      // Blue selection border
      final selBorderPaint = Paint()
        ..color = const Color(0xff0284c7)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.0;
      canvas.drawRect(selBounds, selBorderPaint);

      // 4 Corner handles (kotak putih dengan border biru)
      const handleSize = 6.0;
      final handleFillPaint = Paint()..color = Colors.white;
      final handleBorderPaint = Paint()
        ..color = const Color(0xff0284c7)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2;

      final handlePoints = [
        Offset(selBounds.left, selBounds.top),
        Offset(selBounds.right, selBounds.top),
        Offset(selBounds.left, selBounds.bottom),
        Offset(selBounds.right, selBounds.bottom),
      ];

      for (final p in handlePoints) {
        final hRect = Rect.fromCenter(center: p, width: handleSize, height: handleSize);
        canvas.drawRect(hRect, handleFillPaint);
        canvas.drawRect(hRect, handleBorderPaint);
      }
    }

    // 9. Label dimensi gudang ringkas di bawah perimeter lantai
    final whCode = (warehouse['code'] ?? 'WH-MAIN').toString();
    final whName = (warehouse['name'] ?? 'Main Warehouse').toString();
    final dimText = '$whName ($whCode) · ${(whW / 1000).toStringAsFixed(0)}m × ${(whL / 1000).toStringAsFixed(0)}m';
    final dimTp = TextPainter(
      text: TextSpan(
        text: dimText,
        style: const TextStyle(fontSize: 9.5, fontWeight: FontWeight.w600, color: Color(0xff64748b)),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    dimTp.paint(canvas, Offset(outerRect.left, outerRect.bottom + 8));
  }

  void _drawOrientationBadge(Canvas canvas, Rect bounds, bool isHoriz) {
    _drawOrientationBadgeAt(canvas, bounds, isHoriz);
  }

  void _drawOrientationBadgeAt(Canvas canvas, Rect bounds, bool isHoriz) {
    final orient = isHoriz ? 'H' : 'V';
    final badgeW = math.min(13.0, bounds.width * 0.42);
    final badgeH = math.min(10.0, bounds.height * 0.42);
    if (badgeW < 6 || badgeH < 6) return;

    final rect = Rect.fromLTWH(bounds.left + 2, bounds.top + 2, badgeW, badgeH);
    canvas.drawRRect(
      RRect.fromRectAndRadius(rect, const Radius.circular(2)),
      Paint()..color = const Color(0xfff1f5f9).withValues(alpha: 0.9),
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(rect, const Radius.circular(2)),
      Paint()
        ..color = const Color(0xff94a3b8)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 0.6,
    );
    final span = TextSpan(
      text: orient,
      style: const TextStyle(fontSize: 6.5, fontWeight: FontWeight.w900, color: Color(0xff475569)),
    );
    final tp = TextPainter(text: span, textDirection: TextDirection.ltr)..layout();
    tp.paint(canvas, Offset(rect.left + (badgeW - tp.width) / 2, rect.top + (badgeH - tp.height) / 2));
  }

  void _drawText(Canvas canvas, String text, Offset offset, TextStyle style) {
    final span = TextSpan(text: text, style: style);
    final painter = TextPainter(text: span, textDirection: TextDirection.ltr)..layout();
    painter.paint(canvas, offset);
  }

  @override
  bool shouldRepaint(covariant _WarehouseFloorPlanPainter oldDelegate) =>
      oldDelegate.layout != layout ||
      oldDelegate.allNodes != allNodes ||
      oldDelegate.inspectedNodeId != inspectedNodeId ||
      oldDelegate.isRouteActive != isRouteActive ||
      oldDelegate.startLocationId != startLocationId ||
      oldDelegate.destLocationId != destLocationId ||
      oldDelegate.pulseProgress != pulseProgress ||
      oldDelegate.is3DView != is3DView ||
      oldDelegate.isDark != isDark;
}

/// CustomPainter untuk Garis Rute Navigasi Statis yang Bersih & Tegas
class _RouteNavigationPainter extends CustomPainter {
  final List<Offset> waypoints;
  final Color routeColor;

  _RouteNavigationPainter({
    required this.waypoints,
    required this.routeColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    if (waypoints.length < 2) return;

    // Pastikan semua segmen lurus vertikal/horizontal (tanpa garis miring/diagonal)
    final ortho = <Offset>[waypoints.first];
    for (int i = 1; i < waypoints.length; i++) {
      final prev = ortho.last;
      final curr = waypoints[i];
      if ((prev.dx - curr.dx).abs() > 0.5 && (prev.dy - curr.dy).abs() > 0.5) {
        ortho.add(Offset(prev.dx, curr.dy));
      }
      ortho.add(curr);
    }

    // Hapus titik balik arah 180° (overshoot/lebihan garis) pada segmen segaris
    final clean = <Offset>[];
    for (final pt in ortho) {
      while (clean.length >= 2) {
        final a = clean[clean.length - 2];
        final b = clean.last;
        final ab = b - a;
        final bc = pt - b;
        final collinear = (ab.dx * bc.dy - ab.dy * bc.dx).abs() < 0.5;
        final backtrack = (ab.dx * bc.dx + ab.dy * bc.dy) < 0;
        if (collinear && backtrack) {
          clean.removeLast();
        } else {
          break;
        }
      }
      if (clean.isEmpty || (pt - clean.last).distance >= 0.5) {
        clean.add(pt);
      }
    }

    final path = Path()..moveTo(clean.first.dx, clean.first.dy);
    for (int i = 1; i < clean.length; i++) {
      path.lineTo(clean[i].dx, clean[i].dy);
    }

    // Casing putih tipis agar garis rute tetap kontras di atas garis rak/lorong
    final casingPaint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5.0
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(path, casingPaint);

    // Garis rute utama statis
    final linePaint = Paint()
      ..color = routeColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3.0
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(path, linePaint);

    // Penanda titik awal statis
    final startPt = waypoints.first;
    canvas.drawCircle(startPt, 4.5, Paint()..color = Colors.white);
    canvas.drawCircle(startPt, 3.0, Paint()..color = const Color(0xff16a34a));

    // Penanda panah arah tujuan statis di segmen terakhir
    final prevPt = waypoints[waypoints.length - 2];
    final endPt = waypoints.last;
    final delta = endPt - prevPt;
    if (delta.distance > 1.0) {
      final angle = math.atan2(delta.dy, delta.dx);
      const arrowLen = 8.0;
      const arrowSpread = 0.52;
      final tip = endPt;
      final left = Offset(
        tip.dx - arrowLen * math.cos(angle - arrowSpread),
        tip.dy - arrowLen * math.sin(angle - arrowSpread),
      );
      final right = Offset(
        tip.dx - arrowLen * math.cos(angle + arrowSpread),
        tip.dy - arrowLen * math.sin(angle + arrowSpread),
      );
      final arrowPath = Path()
        ..moveTo(tip.dx, tip.dy)
        ..lineTo(left.dx, left.dy)
        ..lineTo(right.dx, right.dy)
        ..close();

      canvas.drawPath(
        arrowPath,
        Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.0
          ..strokeJoin = StrokeJoin.round,
      );
      canvas.drawPath(
        arrowPath,
        Paint()
          ..color = const Color(0xffe11d48)
          ..style = PaintingStyle.fill,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _RouteNavigationPainter oldDelegate) {
    return oldDelegate.waypoints != waypoints ||
        oldDelegate.routeColor != routeColor;
  }
}

/// Sheet Pemilih Lokasi (Search Modal untuk Titik Awal & Tujuan)
class _LocationPickerSheet extends StatefulWidget {
  final String title;
  final String? currentSelectedId;
  final List<_SpatialNode> nodes;
  final VoidCallback onScanTap;

  const _LocationPickerSheet({
    required this.title,
    required this.currentSelectedId,
    required this.nodes,
    required this.onScanTap,
  });

  @override
  State<_LocationPickerSheet> createState() => _LocationPickerSheetState();
}

class _LocationPickerSheetState extends State<_LocationPickerSheet> {
  final TextEditingController _searchCtrl = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final filtered = widget.nodes.where((n) {
      if (_query.isEmpty) return true;
      return n.id.toLowerCase().contains(_query) ||
          n.zone.toLowerCase().contains(_query) ||
          n.aisle.toLowerCase().contains(_query);
    }).toList();

    return Container(
      height: MediaQuery.of(context).size.height * 0.70,
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
      child: Column(
        children: [
          Center(
            child: Container(
              width: 36,
              height: 4,
              decoration: BoxDecoration(
                color: const Color(0xffcbd5e1),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                widget.title,
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: brandInk),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: brand,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  visualDensity: VisualDensity.compact,
                ),
                onPressed: widget.onScanTap,
                icon: const Icon(Icons.qr_code_scanner_rounded, size: 15),
                label: const Text('Scan QR', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _searchCtrl,
            onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: brandInk),
            decoration: InputDecoration(
              hintText: 'Ketik kode rak (cth: RACK-A1, DOK-1)...',
              prefixIcon: const Icon(Icons.search_rounded, size: 18, color: brandSlate),
              filled: true,
              fillColor: const Color(0xfff8fafc),
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: line)),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: line)),
              focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: brand, width: 1.5)),
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: ListView.separated(
              itemCount: filtered.length,
              separatorBuilder: (_, __) => const Divider(height: 1, color: line),
              itemBuilder: (ctx, i) {
                final node = filtered[i];
                final isSelected = node.id == widget.currentSelectedId;

                return ListTile(
                  dense: true,
                  leading: Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: node.isDock ? const Color(0xfffef3c7) : brandSoft,
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Center(
                      child: Icon(
                        node.isDock ? Icons.local_shipping_rounded : Icons.grid_view_rounded,
                        color: node.isDock ? const Color(0xffb45309) : brand,
                        size: 15,
                      ),
                    ),
                  ),
                  title: Text(
                    node.id,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w900,
                      fontFamily: 'monospace',
                      color: isSelected ? brand : brandInk,
                    ),
                  ),
                  subtitle: Text(
                    '${node.zone} • ${node.aisle}',
                    style: const TextStyle(fontSize: 10.5, color: brandSlate),
                  ),
                  trailing: isSelected
                      ? const Icon(Icons.check_circle_rounded, color: brand, size: 18)
                      : const Icon(Icons.chevron_right_rounded, color: muted, size: 16),
                  onTap: () {
                    HapticFeedback.selectionClick().ignore();
                    Navigator.pop(ctx, node.id);
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

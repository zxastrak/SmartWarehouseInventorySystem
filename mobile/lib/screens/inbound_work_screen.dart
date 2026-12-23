import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../core/api_config.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';
import '../models/models.dart';
import '../state/warehouse_state.dart';
import '../widgets/qr_scanner.dart';
import '../widgets/route_turn_sheet.dart';
import '../widgets/ui.dart';
import 'warehouse_map_screen.dart';

class InboundWorkScreen extends StatefulWidget {
  final InboundShipmentModel shipment;
  final InboundShipmentItemModel? focusedItem;
  final String? subCode;

  const InboundWorkScreen({
    super.key,
    required this.shipment,
    this.focusedItem,
    this.subCode,
  });

  @override
  State<InboundWorkScreen> createState() => _InboundWorkScreenState();
}

class _InboundWorkScreenState extends State<InboundWorkScreen> {
  late final List<_InboundWorkItemState> _workItems;
  String _fieldNotes = '';
  String? _evidencePhoto;
  bool _submitting = false;
  late final DateTime _startedAt =
      DateTime.tryParse(widget.shipment.startedAt ?? '') ?? DateTime.now();

  bool get _isPutawayBalanced => _workItems.every(
        (w) => w.acceptedQty <= 0 || w.allocatedQty == w.acceptedQty,
      );
  int _mapRefreshSeed = 0;
  String? _focusedMapRack;
  String _selectingMapTarget = 'finish';
  String? _customStartNode;
  bool _startCleared = false;
  final List<String> _extraStops = [];
  bool _showRecommendedOnly = false;
  final Map<String, Map<String, dynamic>> _slotCapacityCache = {};
  int _panelPageIndex = 0;
  int _activeItemIndex = 0;
  final PageController _panelPageCtrl = PageController();
  final TextEditingController _mapSearchCtrl = TextEditingController();
  String _mapSearchQuery = '';
  double _sheetExtent = 0.56;
  final DraggableScrollableController _sheetCtrl =
      DraggableScrollableController();

  @override
  void dispose() {
    _mapSearchCtrl.dispose();
    _panelPageCtrl.dispose();
    _sheetCtrl.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    final sourceItems = widget.focusedItem != null
        ? [widget.focusedItem!]
        : widget.shipment.items;

    _workItems = sourceItems.map((it) {
      final hasSavedDocking =
          it.acceptedQty > 0 || it.damagedQty > 0 || it.barcodes.isNotEmpty;
      return _InboundWorkItemState(
        base: it,
        acceptedQty: hasSavedDocking ? it.acceptedQty : it.orderedQty,
        damagedQty: it.damagedQty,
        barcodes: List<String>.from(it.barcodes),
        notes: it.notes,
      );
    }).toList();

    _fieldNotes = widget.shipment.notes ?? '';
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final s = context.read<WarehouseState>();
      if (s.warehouseStorageLocations.isEmpty) {
        s.refreshWarehouseLayout();
      }
    });
  }

  bool get _hasAnyProgress {
    return _workItems.any((w) =>
            w.barcodes.isNotEmpty ||
            w.rackAllocations.isNotEmpty ||
            w.damagedQty > 0 ||
            w.acceptedQty != w.base.orderedQty ||
            w.notes.isNotEmpty) ||
        _evidencePhoto != null;
  }

  int get _totalOrdered =>
      _workItems.fold(0, (sum, w) => sum + w.base.orderedQty);
  int get _totalAccepted =>
      _workItems.fold(0, (sum, w) => sum + w.acceptedQty);
  int get _totalDamaged => _workItems.fold(0, (sum, w) => sum + w.damagedQty);

  bool get _hasIssueOrDiscrepancy =>
      _totalDamaged > 0 || (_totalAccepted + _totalDamaged) != _totalOrdered;

  String _normalizedDockNode(String rawDock) {
    final clean = rawDock.trim().toUpperCase();
    if (clean.startsWith('DOK-')) return clean;
    final digits = RegExp(r'\d+').firstMatch(clean)?.group(0);
    if (digits != null) return 'DOK-${int.tryParse(digits) ?? digits}';
    return 'DOK-1';
  }

  bool _hasLayoutNodes(WarehouseState s) {
    final layout = s.activeWarehouseLayout;
    if (layout == null) return false;
    final objs = (layout['layout_objects'] ?? layout['layoutObjects']) as List?;
    final racks = layout['racks'] as List?;
    return (objs != null && objs.isNotEmpty) ||
        (racks != null && racks.isNotEmpty);
  }

  Future<bool> _confirmExitIfDirty() async {
    if (!_hasAnyProgress) return true;
    final res = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text(
          'Keluar dari Tugas?',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
        ),
        content: const Text(
          'Perubahan hitungan atau barcode yang belum diajukan akan hilang.',
          style: TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Lanjut Kerja'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Keluar'),
          ),
        ],
      ),
    );
    return res == true;
  }

  bool get _allItemsScanned =>
      _workItems.isNotEmpty && _workItems.every((w) => w.barcodes.isNotEmpty);

  void _showScanRequiredNotice() {
    final missing = _workItems
        .where((w) => w.barcodes.isEmpty)
        .map((w) => w.base.name)
        .join(', ');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: danger,
        content: Text(
          'Wajib scan barcode fisik barang terlebih dahulu ($missing)',
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
    );
  }

  bool _matchesExpectedSku(String code, String expectedSku) {
    final upperCode = code.toUpperCase();
    final upperSku = expectedSku.trim().toUpperCase();
    final resolved = context.read<WarehouseState>().resolve(code);
    return (resolved != null &&
            resolved.sku.trim().toUpperCase() == upperSku) ||
        upperCode == upperSku ||
        upperCode.startsWith('$upperSku-');
  }

  Future<void> _showProductRacksSheet(
    _InboundWorkItemState itemState,
    StockItem? stockItem,
  ) async {
    final rackEntries = <({String code, int? qty})>[];
    if (stockItem != null && stockItem.rackCounts.isNotEmpty) {
      for (final e in stockItem.rackCounts.entries) {
        if (e.value > 0 && e.key.trim().isNotEmpty) {
          rackEntries.add((code: e.key.trim().toUpperCase(), qty: e.value));
        }
      }
    }
    if (rackEntries.isEmpty &&
        stockItem != null &&
        stockItem.rack.trim().isNotEmpty) {
      for (final raw in stockItem.rack.split(',')) {
        final code = raw.trim().toUpperCase();
        if (code.isNotEmpty) {
          rackEntries.add((code: code, qty: null));
        }
      }
    }

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: surfaceColor(context),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: borderColor(ctx),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Text(
                'Lokasi Rak: ${itemState.base.name}',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: inkColor(ctx),
                ),
              ),
              const SizedBox(height: 2),
              Text(
                'SKU: ${itemState.base.sku} • ${rackEntries.length} lokasi ditemukan',
                style: TextStyle(fontSize: 12, color: mutedColor(ctx)),
              ),
              const SizedBox(height: 14),
              if (rackEntries.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: elevatedColor(ctx),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: borderColor(ctx)),
                  ),
                  child: Text(
                    'Produk ini belum tersimpan di rak mana pun.',
                    style: TextStyle(fontSize: 12.5, color: mutedColor(ctx)),
                  ),
                )
              else
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 280),
                  child: ListView.separated(
                    shrinkWrap: true,
                    itemCount: rackEntries.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (_, i) {
                      final r = rackEntries[i];
                      return InkWell(
                        borderRadius: BorderRadius.circular(12),
                        onTap: () {
                          Navigator.pop(ctx);
                          setState(() {
                            _focusedMapRack = r.code;
                            _mapRefreshSeed++;
                          });
                          _panelPageCtrl.animateToPage(
                            1,
                            duration: const Duration(milliseconds: 220),
                            curve: Curves.easeOutCubic,
                          );
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: elevatedColor(ctx),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: borderColor(ctx)),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                Icons.shelves,
                                size: 18,
                                color: brandTextColor(ctx),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  r.code,
                                  style: TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w800,
                                    color: inkColor(ctx),
                                  ),
                                ),
                              ),
                              if (r.qty != null)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: brandFillColor(ctx),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text(
                                    '${r.qty} unit',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: Colors.white,
                                    ),
                                  ),
                                ),
                              const SizedBox(width: 6),
                              Icon(
                                Icons.near_me_rounded,
                                size: 16,
                                color: brandTextColor(ctx),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _scanItemBarcode(_InboundWorkItemState itemState) async {
    final scanned = await QrScannerScreen.scan(
      context,
      title: 'Scan Barcode Fisik',
      hintText: 'Pindai kode barang',
      demoCode:
          '${itemState.base.sku}-${(itemState.barcodes.length + 1).toString().padLeft(3, '0')}',
    );
    if (!mounted || scanned == null || scanned.trim().isEmpty) return;
    final code = scanned.trim();
    final expectedSku = itemState.base.sku.trim().toUpperCase();

    if (!_matchesExpectedSku(code, expectedSku)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: danger,
          content: Text(
            'Barang salah! Barcode "$code" bukan milik ${itemState.base.name} ($expectedSku).',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
      return;
    }

    setState(() {
      if (!itemState.barcodes.contains(code)) {
        itemState.barcodes.add(code);
      }
    });
  }

  double _unitWeightKg(WarehouseState s, String sku) {
    final prod = s.resolve(sku);
    if (prod == null || prod.weight == null || prod.weight! <= 0) return 0;
    final u = (prod.weightUnit ?? 'kg').trim().toLowerCase();
    if (u == 'g' || u == 'gram') return prod.weight! / 1000.0;
    if (u == 'ton') return prod.weight! * 1000.0;
    return prod.weight!;
  }

  Future<void> _fetchSlotCapacity(WarehouseState s, String slotCode) async {
    final key = slotCode.trim().toUpperCase();
    if (key.isEmpty || s.token == null || _slotCapacityCache.containsKey(key)) {
      return;
    }
    try {
      final detail = await s.api.getWarehouseLocationDetail(s.token!, key);
      if (detail == null || !mounted) return;
      final inv = detail['inventory'] as Map<String, dynamic>? ?? {};
      final rawMax = inv['max_weight_kg'] ?? detail['max_weight_kg'];
      final rawCur = inv['current_weight_kg'] ?? 0;
      setState(() {
        _slotCapacityCache[key] = {
          'maxWeightKg': double.tryParse(rawMax?.toString() ?? ''),
          'currentWeightKg': double.tryParse(rawCur.toString()) ?? 0.0,
        };
      });
    } catch (_) {}
  }

  ({double current, double added, double projected, double? max})
      _projectedSlotWeight(WarehouseState s, String slotCode) {
    final key = slotCode.trim().toUpperCase();
    final cache = _slotCapacityCache[key];
    final current = (cache?['currentWeightKg'] as double?) ?? 0.0;
    final max = cache?['maxWeightKg'] as double?;
    double added = 0.0;
    for (final w in _workItems) {
      final qty = w.rackAllocations[key] ?? w.rackAllocations[slotCode] ?? 0;
      if (qty > 0) {
        added += qty * _unitWeightKg(s, w.base.sku);
      }
    }
    return (
      current: current,
      added: added,
      projected: current + added,
      max: max,
    );
  }

  int _maxUnitsForSlot(
    WarehouseState s,
    _InboundWorkItemState item,
    String slotCode,
  ) {
    final key = slotCode.trim().toUpperCase();
    final currentInSlot = item.rackAllocations[key] ?? item.rackAllocations[slotCode] ?? 0;
    final otherAllocated = item.allocatedQty - currentInSlot;
    final maxByItem = (item.acceptedQty - otherAllocated) < 0
        ? 0
        : (item.acceptedQty - otherAllocated);

    final info = _projectedSlotWeight(s, key);
    final unitW = _unitWeightKg(s, item.base.sku);
    if (info.max != null && info.max! > 0 && unitW > 0) {
      final otherWeight = info.projected - (currentInSlot * unitW);
      final availWeight = (info.max! - otherWeight) < 0 ? 0.0 : (info.max! - otherWeight);
      final maxByWeight = (availWeight / unitW).floor();
      return maxByItem < maxByWeight ? maxByItem : maxByWeight;
    }
    return maxByItem;
  }

  List<String> _overloadedSlotWarnings(WarehouseState s) {
    final seen = <String>{};
    final warnings = <String>[];
    for (final w in _workItems) {
      for (final slotCode in w.rackAllocations.keys) {
        final key = slotCode.trim().toUpperCase();
        if (!seen.add(key)) continue;
        final info = _projectedSlotWeight(s, key);
        if (info.max != null && info.max! > 0 && info.projected > info.max!) {
          warnings.add(
            '$key: ${info.projected.toStringAsFixed(1)} kg / Maks ${info.max!.toStringAsFixed(1)} kg',
          );
        }
      }
    }
    return warnings;
  }

  Future<void> _scanStagingRack(_InboundWorkItemState item) async {
    final remaining = item.acceptedQty - item.allocatedQty;
    if (remaining <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: brand,
          content: Text(
            'Seluruh ${item.acceptedQty} unit ${item.base.name} sudah dialokasikan ke slot.',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
      return;
    }
    final scanned = await QrScannerScreen.scan(
      context,
      title: 'Scan QR Slot / Rak',
      hintText: 'Pindai kode slot rak tujuan ${item.base.name}',
      demoCode: 'A-B01-L01-P01',
    );
    if (!mounted || scanned == null || scanned.trim().isEmpty) return;
    final racks = scanned
        .split(',')
        .map((e) => e.trim().toUpperCase())
        .where((e) => e.isNotEmpty)
        .toList();
    if (racks.isEmpty) return;
    final s = context.read<WarehouseState>();
    for (final rack in racks) {
      await _fetchSlotCapacity(s, rack);
      if (!mounted) return;
      final rem = item.acceptedQty - item.allocatedQty;
      if (rem <= 0) break;
      final maxAllowed = _maxUnitsForSlot(s, item, rack);
      final assignQty = rem < maxAllowed ? rem : maxAllowed;
      if (assignQty > 0 && !item.rackAllocations.containsKey(rack)) {
        setState(() {
          item.rackAllocations[rack] = assignQty;
        });
      }
    }
    final lastRack = racks.last;
    final info = _projectedSlotWeight(s, lastRack);
    if (info.max != null && info.max! > 0 && info.projected > info.max!) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: danger,
          duration: const Duration(seconds: 4),
          content: Text(
            'Peringatan Beban Berlebih di $lastRack: ${info.projected.toStringAsFixed(1)} kg melebihi batas maksimal ${info.max!.toStringAsFixed(1)} kg!',
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
        ),
      );
    }
  }

  void _showPutawayBalanceNotice() {
    final diffs = _workItems
        .where((w) => w.acceptedQty > 0 && w.allocatedQty != w.acceptedQty)
        .map((w) {
      final rem = w.acceptedQty - w.allocatedQty;
      return rem > 0
          ? '${w.base.name}: kurang $rem unit'
          : '${w.base.name}: kelebihan ${-rem} unit';
    }).join(', ');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: danger,
        content: Text(
          'Alokasi slot Putaway harus pas dengan jumlah diterima ($diffs).',
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
    );
  }

  Future<void> _openIssueSheet() async {
    if (_workItems.isEmpty) return;
    _InboundWorkItemState selected = _workItems.first;
    int tempDamaged = selected.damagedQty > 0 ? selected.damagedQty : 1;
    String? tempPhoto = _evidencePhoto;
    final initialNote =
        selected.notes.trim().startsWith('PO Item ') ? '' : selected.notes;
    final notesCtrl = TextEditingController(text: initialNote);

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: surfaceColor(context),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                14,
                20,
                MediaQuery.viewInsetsOf(ctx).bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: borderColor(ctx),
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    'Laporkan Masalah / Kerusakan',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: inkColor(ctx),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_workItems.length > 1) ...[
                    DropdownButtonFormField<_InboundWorkItemState>(
                      initialValue: selected,
                      decoration: const InputDecoration(
                        labelText: 'Pilih Barang',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: _workItems
                          .map(
                            (w) => DropdownMenuItem(
                              value: w,
                              child: Text(
                                '${w.base.name} (${w.base.sku})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        if (val != null) {
                          setModalState(() {
                            selected = val;
                            tempDamaged =
                                val.damagedQty > 0 ? val.damagedQty : 1;
                            notesCtrl.text =
                                val.notes.trim().startsWith('PO Item ')
                                    ? ''
                                    : val.notes;
                          });
                        }
                      },
                    ),
                    const SizedBox(height: 12),
                  ],
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Jumlah Rusak / Cacat',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: inkColor(ctx),
                        ),
                      ),
                      Row(
                        children: [
                          _QtyIconButton(
                            icon: Icons.remove,
                            onTap: tempDamaged > 0
                                ? () => setModalState(() => tempDamaged--)
                                : null,
                          ),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            child: Text(
                              '$tempDamaged',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: dangerTextColor(ctx),
                              ),
                            ),
                          ),
                          _QtyIconButton(
                            icon: Icons.add,
                            onTap: () => setModalState(() => tempDamaged++),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: notesCtrl,
                    maxLines: 2,
                    style: TextStyle(color: inkColor(ctx), fontSize: 14),
                    decoration: InputDecoration(
                      labelText: context.t('inbound.damageNotesLabel'),
                      hintText: context.t('inbound.damageNotesHint'),
                      labelStyle: TextStyle(color: mutedColor(ctx)),
                      hintStyle: TextStyle(color: mutedColor(ctx)),
                      filled: true,
                      fillColor: elevatedColor(ctx),
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    height: 44,
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: brandTextColor(ctx),
                        side: BorderSide(color: brandTextColor(ctx)),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      onPressed: () async {
                        final res = await QrScannerScreen.scan(
                          ctx,
                          title: 'Ambil Foto Bukti Kerusakan',
                          hintText:
                              'Arahkan kamera ke barang rusak lalu tekan Ambil Foto',
                          capturePhoto: true,
                        );
                        if (res != null && res.trim().isNotEmpty) {
                          setModalState(() => tempPhoto = res.trim());
                        }
                      },
                      icon: const Icon(Icons.photo_camera_rounded, size: 18),
                      label: Text(
                        tempPhoto == null ? 'Upload Foto' : 'Ganti Foto Bukti',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                  if (tempPhoto != null) ...[
                    const SizedBox(height: 8),
                    GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: () {
                        showDialog<void>(
                          context: ctx,
                          builder: (dCtx) => Dialog(
                            backgroundColor: surfaceColor(dCtx),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        'Preview Foto Bukti',
                                        style: TextStyle(
                                          fontSize: 15,
                                          fontWeight: FontWeight.w800,
                                          color: inkColor(dCtx),
                                        ),
                                      ),
                                      IconButton(
                                        icon: Icon(
                                          Icons.close_rounded,
                                          color: slateColor(dCtx),
                                        ),
                                        onPressed: () => Navigator.pop(dCtx),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 8),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(12),
                                    child: Container(
                                      width: double.infinity,
                                      height: 220,
                                      color: elevatedColor(dCtx),
                                      alignment: Alignment.center,
                                      child: (tempPhoto!.startsWith('data:image/') ||
                                              tempPhoto!.startsWith('http') ||
                                              tempPhoto!.startsWith('/'))
                                          ? InteractiveViewer(
                                              child: _buildInboundProductThumb(
                                                tempPhoto,
                                              ),
                                            )
                                          : Column(
                                              mainAxisAlignment:
                                                  MainAxisAlignment.center,
                                              children: [
                                                Icon(
                                                  Icons.photo_camera_rounded,
                                                  size: 48,
                                                  color: brandTextColor(dCtx),
                                                ),
                                                const SizedBox(height: 8),
                                                Text(
                                                  tempPhoto!,
                                                  style: TextStyle(
                                                    fontSize: 13,
                                                    fontWeight: FontWeight.w700,
                                                    color: inkColor(dCtx),
                                                  ),
                                                ),
                                              ],
                                            ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: brandFillColor(ctx),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.check_circle_outline,
                              size: 16,
                              color: Colors.white,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                tempPhoto!.startsWith('data:image/')
                                    ? 'Foto Bukti Terlampir (Ketuk untuk lihat)'
                                    : tempPhoto!,
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: Colors.white,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            IconButton(
                              constraints: const BoxConstraints(
                                minWidth: 32,
                                minHeight: 32,
                              ),
                              padding: EdgeInsets.zero,
                              icon: const Icon(
                                Icons.close,
                                size: 16,
                                color: Colors.white,
                              ),
                              onPressed: () =>
                                  setModalState(() => tempPhoto = null),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: danger),
                      onPressed: () {
                        setState(() {
                          selected.damagedQty = tempDamaged;
                          if (selected.acceptedQty + tempDamaged >
                                  selected.base.orderedQty &&
                              selected.base.orderedQty >= tempDamaged) {
                            selected.acceptedQty =
                                selected.base.orderedQty - tempDamaged;
                          }
                          selected.notes = notesCtrl.text.trim();
                          _evidencePhoto = tempPhoto;
                        });
                        Navigator.pop(ctx);
                      },
                      child: const Text(
                        'Simpan Catatan Masalah',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _handleDirectSubmit() async {
    if (_submitting) return;
    if (!_isPutawayBalanced) {
      _showPutawayBalanceNotice();
      return;
    }
    final s = context.read<WarehouseState>();
    final overloadWarnings = _overloadedSlotWarnings(s);
    if (overloadWarnings.isNotEmpty) {
      final proceed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.warning_amber_rounded, color: danger),
              SizedBox(width: 8),
              Expanded(child: Text('Peringatan Beban Berlebih')),
            ],
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Alokasi barang melebihi batas beban maksimal slot berikut:',
              ),
              const SizedBox(height: 8),
              for (final msg in overloadWarnings)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text(
                    '• $msg',
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      color: danger,
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              const Text(
                'Pindahkan sebagian unit ke slot lain atau lanjutkan jika sudah dikonfirmasi.',
                style: TextStyle(fontSize: 12.5),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Ubah Alokasi'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: danger),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Tetap Kirim'),
            ),
          ],
        ),
      );
      if (proceed != true || !mounted) return;
    }
    if (_hasIssueOrDiscrepancy &&
        (_evidencePhoto == null || _evidencePhoto!.isEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: danger,
          content: Text(
            'Ada kerusakan/selisih. Wajib upload foto bukti di tombol Masalah terlebih dahulu.',
            style: TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
      return;
    }

    final mergedAllocs = <String, int>{};
    for (final w in _workItems) {
      for (final e in w.rackAllocations.entries) {
        mergedAllocs[e.key] = (mergedAllocs[e.key] ?? 0) + e.value;
      }
    }
    final rackInfo = mergedAllocs.isNotEmpty
        ? 'Putaway: ${mergedAllocs.entries.map((e) => '${e.key}=${e.value}').join(', ')}'
        : '';
    final combinedNotes = [
      if (_fieldNotes.trim().isNotEmpty) _fieldNotes.trim(),
      if (rackInfo.isNotEmpty) rackInfo,
    ].join(' | ');

    final res = await _submitToManager(combinedNotes, _evidencePhoto);
    if (!mounted) return;
    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Laporan inspeksi terkirim ke Manager untuk ACC.'),
        ),
      );
      Navigator.of(context).popUntil((r) => r.isFirst);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            (res['message'] ?? 'Gagal mengirim laporan.').toString(),
          ),
          backgroundColor: danger,
        ),
      );
    }
  }

  Future<Map<String, dynamic>> _submitToManager(
    String notes,
    String? evidence, {
    String targetStatus = 'Inspected',
  }) async {
    if (_submitting) {
      return {'success': false, 'message': 'Sedang mengirim...'};
    }
    setState(() => _submitting = true);
    final s = context.read<WarehouseState>();

    final Map<String, _InboundWorkItemState> workMap = {
      for (final w in _workItems) w.base.sku.toUpperCase(): w,
    };

    final updatedItems = widget.shipment.items.map((it) {
      final w = workMap[it.sku.toUpperCase()];
      if (w == null) return it;
      final barcodes = List<String>.from(w.barcodes);
      final itemPutaway = w.rackAllocations.isNotEmpty
          ? 'Putaway: ${w.rackAllocations.entries.map((e) => '${e.key}=${e.value}').join(', ')}'
          : '';
      final itemNotes = [
        if (w.notes.trim().isNotEmpty) w.notes.trim(),
        if (itemPutaway.isNotEmpty) itemPutaway,
      ].join(' | ');
      return InboundShipmentItemModel(
        id: it.id,
        productId: it.productId,
        sku: it.sku,
        name: it.name,
        orderedQty: it.orderedQty,
        acceptedQty: w.acceptedQty,
        damagedQty: w.damagedQty,
        barcodes: barcodes,
        notes: itemNotes,
        assignedStaff: it.assignedStaff,
      );
    }).toList();

    final combinedNotes = notes.trim();

    final res = await s.submitInboundInspection(
      shipmentId: widget.shipment.id,
      items: updatedItems,
      status: targetStatus,
      notes: combinedNotes,
      evidenceUrl: evidence,
      startedAt: _startedAt,
      completedAt: DateTime.now(),
    );

    if (mounted) {
      setState(() => _submitting = false);
    }
    return res;
  }

  Future<void> _showEditRackQtyDialog(
    _InboundWorkItemState item,
    String rackCode,
    int currentQty,
  ) async {
    final ctrl = TextEditingController(text: '$currentQty');
    final result = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          'Jumlah Rak $rackCode',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: const InputDecoration(
            hintText: 'Masukkan jumlah unit',
            border: OutlineInputBorder(),
          ),
          onSubmitted: (val) {
            final parsed = int.tryParse(val.trim());
            Navigator.pop(ctx, parsed);
          },
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Batal'),
          ),
          FilledButton(
            onPressed: () {
              final parsed = int.tryParse(ctrl.text.trim());
              Navigator.pop(ctx, parsed);
            },
            child: const Text('Simpan'),
          ),
        ],
      ),
    );
    Future.delayed(const Duration(milliseconds: 300), ctrl.dispose);
    if (result != null && result >= 1 && mounted) {
      setState(() => item.rackAllocations[rackCode] = result);
    }
  }

  Widget _buildMapFocusPage(
    WarehouseState s,
    String dockNode,
    bool hasMap, {
    ScrollController? scrollCtrl,
  }) {
    final layout = s.activeWarehouseLayout;

    // 1. Kumpulkan semua slot/rak yang sudah terisi
    final occupiedCodes = <String>{};
    final occupiedSlots = (layout?['occupied_slots'] as List?) ?? const [];
    for (final slot in occupiedSlots) {
      final code = (slot['location_code'] ?? '').toString().trim().toUpperCase();
      if (code.isNotEmpty) occupiedCodes.add(code);
    }
    for (final item in s.items) {
      for (final rc in item.rackCounts.entries) {
        if (rc.value > 0 && rc.key.trim().isNotEmpty) {
          occupiedCodes.add(rc.key.trim().toUpperCase());
        }
      }
      if (item.rackCounts.isEmpty && item.quantity > 0 && item.rack.isNotEmpty) {
        for (final raw in item.rack.split(',')) {
          final code = raw.trim().toUpperCase();
          if (code.isNotEmpty) occupiedCodes.add(code);
        }
      }
    }

    // 2. Kumpulkan slot terpilih Putaway & rak referensi produk (untuk cari kiri/kanan)
    final rackTargets = <String, String>{};
    final productRefRacks = <String>[];
    for (final w in _workItems) {
      for (final r in w.rackAllocations.keys) {
        rackTargets.putIfAbsent(r, () => '${w.base.name} (Dipilih Putaway)');
      }
      final masterRack = s.resolve(w.base.sku)?.rack ?? '';
      for (final raw in masterRack.split(',')) {
        final code = raw.trim().toUpperCase();
        if (code.isNotEmpty) productRefRacks.add(code);
      }
    }

    // Helper: cek apakah kandidat slot berada tepat di kanan/kiri atau atas/bawah slot referensi
    bool isAdjacentSlot(String candidate, String ref) {
      if (candidate == ref) return false;
      final slotRe = RegExp(r'^(.+?)-B(\d+)-L(\d+)-P(\d+)$');
      final cm = slotRe.firstMatch(candidate);
      final rm = slotRe.firstMatch(ref);
      if (cm != null && rm != null && cm.group(1) == rm.group(1)) {
        final dBay = (int.parse(cm.group(2)!) - int.parse(rm.group(2)!)).abs();
        final dLvl = (int.parse(cm.group(3)!) - int.parse(rm.group(3)!)).abs();
        final dPos = (int.parse(cm.group(4)!) - int.parse(rm.group(4)!)).abs();
        return (dBay + dLvl + dPos) == 1;
      }
      final cParts = candidate.split('-');
      final rParts = ref.split('-');
      if (cParts.length >= 2 && cParts.length == rParts.length) {
        final prefixLen = cParts.length >= 3 ? cParts.length - 2 : cParts.length - 1;
        bool samePrefix = true;
        for (int i = 0; i < prefixLen; i++) {
          if (cParts[i] != rParts[i]) {
            samePrefix = false;
            break;
          }
        }
        if (samePrefix) {
          final cNum = int.tryParse(cParts[prefixLen].replaceAll(RegExp(r'\D'), ''));
          final rNum = int.tryParse(rParts[prefixLen].replaceAll(RegExp(r'\D'), ''));
          if (cNum != null && rNum != null && (cNum - rNum).abs() == 1) {
            return true;
          }
        }
      }
      return false;
    }

    // 3. Kumpulkan semua slot kosong hanya dari Warehouse Layout aktif (rak & storage_locations)
    final allCandidateSlots = <String>{};
    for (final slot in s.warehouseStorageLocations) {
      final status = (slot['manual_status'] ?? 'ACTIVE').toString().trim().toUpperCase();
      if (status == 'RETIRED' || status == 'BLOCKED' || status == 'MAINTENANCE') {
        continue;
      }
      final code = (slot['location_code'] ?? '').toString().trim().toUpperCase();
      if (code.isNotEmpty) allCandidateSlots.add(code);
    }
    final layoutRacks = (layout?['racks'] as List?) ?? const [];
    for (final r in layoutRacks) {
      final code = (r['rack_code'] ?? '').toString().trim().toUpperCase();
      if (code.isNotEmpty) allCandidateSlots.add(code);
    }

    final emptySlots = allCandidateSlots
        .where((code) => !occupiedCodes.contains(code))
        .toList()
      ..sort();

    // Prioritaskan slot kosong di samping kanan/kiri rak produk terlebih dahulu
    final adjacentEmpty = <String>[];
    final otherEmpty = <String>[];
    for (final slot in emptySlots) {
      if (productRefRacks.any((ref) => isAdjacentSlot(slot, ref))) {
        adjacentEmpty.add(slot);
      } else {
        otherEmpty.add(slot);
      }
    }

    for (final slot in adjacentEmpty) {
      rackTargets.putIfAbsent(slot, () => 'Rekomendasi Kosong (Samping Rak)');
    }
    for (final slot in otherEmpty) {
      rackTargets.putIfAbsent(slot, () => 'Slot Kosong Tersedia');
    }

    // 4. Tambahkan titik Dok dan Pintu dari layout_objects
    final layoutObjects =
        ((layout?['layout_objects'] ?? layout?['layoutObjects']) as List?)
            ?.cast<Map<String, dynamic>>() ??
        const [];
    for (int i = 0; i < layoutObjects.length; i++) {
      final o = layoutObjects[i];
      final type = (o['object_type'] ?? '').toString().toLowerCase();
      if (type == 'dock') {
        final objId = (o['id'] as num?)?.toInt() ?? (i + 1);
        final name = (o['name'] ?? 'Dok $objId').toString().trim();
        rackTargets.putIfAbsent('DOK-$objId', () => 'Dok • $name');
      } else if (type.startsWith('door')) {
        final name = (o['name'] ?? 'Pintu Masuk').toString().trim();
        final doorCode = name.toUpperCase().replaceAll(' ', '-');
        rackTargets.putIfAbsent(doorCode, () => 'Pintu • $name');
      }
    }

    final activeStart =
        _startCleared ? null : (_customStartNode ?? dockNode);
    final activeFinish = _focusedMapRack;

    Widget buildPointRow({
      required String label,
      required String? value,
      required String emptyText,
      required IconData icon,
      required VoidCallback onReset,
      required Future<void> Function() onScanQr,
      bool isSelected = false,
      VoidCallback? onTap,
      VoidCallback? onRemove,
    }) {
      return InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          decoration: BoxDecoration(
            color: isSelected
                ? brandSoftColor(context).withValues(alpha: 0.45)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: isSelected ? brandTextColor(context) : Colors.transparent,
            ),
          ),
          child: Row(
            children: [
              Icon(icon, size: 15, color: brandTextColor(context)),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        color: mutedColor(context),
                      ),
                    ),
                    Text(
                      value ?? emptyText,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: value != null
                            ? inkColor(context)
                            : mutedColor(context),
                      ),
                    ),
                  ],
                ),
              ),
              if (hasMap)
                value != null
                    ? TextButton(
                        style: TextButton.styleFrom(
                          minimumSize: const Size(44, 44),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        onPressed: onReset,
                        child: Text(
                          'Reset',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: brandTextColor(context),
                          ),
                        ),
                      )
                    : TextButton.icon(
                        style: TextButton.styleFrom(
                          minimumSize: const Size(44, 44),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        onPressed: onScanQr,
                        icon: Icon(
                          Icons.qr_code_scanner_rounded,
                          size: 16,
                          color: brandTextColor(context),
                        ),
                        label: Text(
                          'QR',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: brandTextColor(context),
                          ),
                        ),
                      ),
              if (onRemove != null)
                IconButton(
                  tooltip: 'Hapus tujuan',
                  constraints: const BoxConstraints(minWidth: 40, minHeight: 44),
                  padding: EdgeInsets.zero,
                  onPressed: onRemove,
                  icon: Icon(
                    Icons.close_rounded,
                    size: 18,
                    color: mutedColor(context),
                  ),
                ),
            ],
          ),
        ),
      );
    }

    return ListView(
      controller: scrollCtrl,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: elevatedColor(context),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: borderColor(context)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              buildPointRow(
                label: 'Start',
                value: activeStart,
                emptyText: 'Pilih rak di bawah / Scan QR',
                icon: Icons.trip_origin_rounded,
                isSelected: _selectingMapTarget == 'start',
                onTap: () => setState(() => _selectingMapTarget = 'start'),
                onReset: () => setState(() {
                  _customStartNode = null;
                  _startCleared = true;
                  _mapRefreshSeed++;
                }),
                onScanQr: () async {
                  final scanned = await QrScannerScreen.scan(
                    context,
                    title: 'Scan QR Titik Start',
                    hintText: 'Pindai QR dok atau lokasi awal',
                    demoCode: dockNode,
                  );
                  if (!mounted || scanned == null || scanned.trim().isEmpty) {
                    return;
                  }
                  setState(() {
                    _customStartNode = s.normalizeRackCode(scanned);
                    _startCleared = false;
                    _mapRefreshSeed++;
                  });
                },
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: [
                    Expanded(child: Divider(height: 1, color: borderColor(context))),
                    const SizedBox(width: 8),
                    InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: () => setState(() {
                        final prevStart = activeStart;
                        final prevFinish = activeFinish;
                        if (prevFinish != null) {
                          _customStartNode = prevFinish;
                          _startCleared = false;
                        } else {
                          _customStartNode = null;
                          _startCleared = true;
                        }
                        _focusedMapRack = prevStart;
                        _mapRefreshSeed++;
                      }),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: surfaceColor(context),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: borderColor(context)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.swap_vert_rounded, size: 15, color: brandTextColor(context)),
                            const SizedBox(width: 4),
                            Text(
                              'Tukar',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: brandTextColor(context),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              buildPointRow(
                label: 'Finish',
                value: activeFinish,
                emptyText: 'Pilih rak di bawah / Scan QR',
                icon: Icons.flag_outlined,
                isSelected: _selectingMapTarget == 'finish',
                onTap: () => setState(() => _selectingMapTarget = 'finish'),
                onReset: () => setState(() {
                  _focusedMapRack = null;
                  _mapRefreshSeed++;
                }),
                onScanQr: () async {
                  final scanned = await QrScannerScreen.scan(
                    context,
                    title: 'Scan QR Tujuan Rak',
                    hintText: 'Pindai QR rak/slot tujuan',
                    demoCode: 'A1',
                  );
                  if (!mounted || scanned == null || scanned.trim().isEmpty) {
                    return;
                  }
                  setState(() {
                    _focusedMapRack = s.normalizeRackCode(scanned);
                    _mapRefreshSeed++;
                  });
                },
              ),
              for (int i = 0; i < _extraStops.length; i++) ...[
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Divider(height: 1, color: borderColor(context)),
                ),
                buildPointRow(
                  label: 'Tujuan Tambahan ${i + 1}',
                  value: _extraStops[i].isEmpty ? null : _extraStops[i],
                  emptyText: 'Pilih rak di bawah / Scan QR',
                  icon: Icons.add_location_alt_outlined,
                  isSelected: _selectingMapTarget == 'extra_$i',
                  onTap: () => setState(() => _selectingMapTarget = 'extra_$i'),
                  onReset: () => setState(() {
                    _extraStops[i] = '';
                  }),
                  onRemove: () => setState(() {
                    _extraStops.removeAt(i);
                    _selectingMapTarget = 'finish';
                  }),
                  onScanQr: () async {
                    final scanned = await QrScannerScreen.scan(
                      context,
                      title: 'Scan QR Tujuan Tambahan ${i + 1}',
                      hintText: 'Pindai QR rak/slot tujuan',
                      demoCode: 'A1',
                    );
                    if (!mounted || scanned == null || scanned.trim().isEmpty) {
                      return;
                    }
                    setState(() {
                      _extraStops[i] = s.normalizeRackCode(scanned);
                    });
                  },
                ),
              ],
              if (hasMap) ...[
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(44, 44),
                          backgroundColor: brandFillColor(context),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        onPressed: () {
                          if (activeStart == null || activeFinish == null) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Pilih titik Start dan Finish terlebih dahulu untuk memulai rute.',
                                ),
                              ),
                            );
                            return;
                          }
                          setState(() => _mapRefreshSeed++);
                          if (_sheetCtrl.isAttached) {
                            _sheetCtrl.animateTo(
                              0.26,
                              duration: const Duration(milliseconds: 240),
                              curve: Curves.easeOutCubic,
                            );
                          }
                        },
                        icon: const Icon(Icons.navigation_rounded, size: 16),
                        label: const Text(
                          'Mulai Rute',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.outlined(
                      tooltip: 'Tambah Tujuan (maks. 4 titik)',
                      style: IconButton.styleFrom(
                        minimumSize: const Size(44, 44),
                        foregroundColor: brandTextColor(context),
                        side: BorderSide(color: brandTextColor(context)),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      onPressed: () {
                        if (_extraStops.length >= 2) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Maksimal 4 titik rute (2 tujuan tambahan).'),
                            ),
                          );
                          return;
                        }
                        setState(() {
                          _extraStops.add('');
                          _selectingMapTarget =
                              'extra_${_extraStops.length - 1}';
                        });
                      },
                      icon: const Icon(Icons.add_rounded, size: 20),
                    ),
                    const SizedBox(width: 8),
                    IconButton.outlined(
                      tooltip: 'Detail Belokan',
                      style: IconButton.styleFrom(
                        minimumSize: const Size(44, 44),
                        foregroundColor: brandTextColor(context),
                        side: BorderSide(color: brandTextColor(context)),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      onPressed: () => showWarehouseTurnByTurnSheet(
                        context,
                        state: s,
                        fromCode: activeStart,
                        toCode: activeFinish,
                      ),
                      icon: const Icon(Icons.alt_route_rounded, size: 18),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _mapSearchCtrl,
                onChanged: (val) => setState(() => _mapSearchQuery = val.trim()),
                style: TextStyle(fontSize: 13, color: inkColor(context)),
                decoration: InputDecoration(
                  hintText: 'Cari kode rak atau nama barang...',
                  hintStyle: TextStyle(fontSize: 12.5, color: mutedColor(context)),
                  prefixIcon: Icon(
                    Icons.search_rounded,
                    size: 18,
                    color: mutedColor(context),
                  ),
                  suffixIcon: _mapSearchQuery.isNotEmpty
                      ? IconButton(
                          icon: Icon(
                            Icons.close_rounded,
                            size: 16,
                            color: mutedColor(context),
                          ),
                          onPressed: () => setState(() {
                            _mapSearchCtrl.clear();
                            _mapSearchQuery = '';
                          }),
                        )
                      : null,
                  isDense: true,
                  filled: true,
                  fillColor: elevatedColor(context),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: borderColor(context)),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: borderColor(context)),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: brandTextColor(context)),
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Builder(
          builder: (context) {
            final q = _mapSearchQuery.toLowerCase();
            var filteredEntries = q.isEmpty
                ? rackTargets.entries.toList()
                : rackTargets.entries
                    .where((e) =>
                        e.key.toLowerCase().contains(q) ||
                        e.value.toLowerCase().contains(q))
                    .toList();

            final scannedItems =
                _workItems.where((w) => w.barcodes.isNotEmpty).toList();
            final scannedRefRacks = <String>[];
            for (final w in scannedItems) {
              final prod = s.resolve(w.base.sku);
              if (prod != null) {
                for (final rc in prod.rackCounts.entries) {
                  if (rc.value > 0 && rc.key.trim().isNotEmpty) {
                    scannedRefRacks.add(rc.key.trim().toUpperCase());
                  }
                }
                if (prod.rack.trim().isNotEmpty &&
                    prod.rack.trim().toLowerCase() != 'unassigned') {
                  for (final raw in prod.rack.split(',')) {
                    final code = raw.trim().toUpperCase();
                    if (code.isNotEmpty) scannedRefRacks.add(code);
                  }
                }
              }
            }

            if (_showRecommendedOnly &&
                scannedItems.isNotEmpty &&
                scannedRefRacks.isNotEmpty) {
              final slotMeta = <String, Map<String, dynamic>>{};
              for (final slot in s.warehouseStorageLocations) {
                final code =
                    (slot['location_code'] ?? '').toString().trim().toUpperCase();
                if (code.isNotEmpty) slotMeta[code] = slot;
              }
              final refMetas = scannedRefRacks
                  .map((r) => slotMeta[r])
                  .whereType<Map<String, dynamic>>()
                  .toList();

              final scored = <MapEntry<MapEntry<String, String>, int>>[];
              for (final entry in filteredEntries) {
                final cand = slotMeta[entry.key];
                if (cand != null && refMetas.isNotEmpty) {
                  int bestDist = 999999;
                  for (final ref in refMetas) {
                    if (cand['rack_id'] != null &&
                        cand['rack_id'] == ref['rack_id']) {
                      final dBay = ((cand['bay_number'] as num?)?.toInt() ?? 0) -
                          ((ref['bay_number'] as num?)?.toInt() ?? 0);
                      final dLvl =
                          ((cand['level_number'] as num?)?.toInt() ?? 0) -
                              ((ref['level_number'] as num?)?.toInt() ?? 0);
                      final dPos =
                          ((cand['position_number'] as num?)?.toInt() ?? 0) -
                              ((ref['position_number'] as num?)?.toInt() ?? 0);
                      final dist = dBay.abs() + dLvl.abs() + dPos.abs();
                      if (dist == 1 && dist < bestDist) {
                        bestDist = dist;
                      }
                    }
                  }
                  if (bestDist == 1) {
                    scored.add(MapEntry(entry, bestDist));
                  }
                } else if (scannedRefRacks
                    .any((ref) => isAdjacentSlot(entry.key, ref))) {
                  scored.add(MapEntry(entry, 1));
                }
              }
              scored.sort((a, b) => a.value.compareTo(b.value));
              filteredEntries = scored.map((e) => e.key).toList();
            }

            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Titik Lokasi Gudang (${filteredEntries.length})',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: inkColor(context),
                        ),
                      ),
                    ),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(44, 44),
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        elevation: 0,
                        backgroundColor: _showRecommendedOnly
                            ? const Color(0xff1b4332)
                            : brandFillColor(context),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      onPressed: () {
                        if (!_showRecommendedOnly) {
                          if (scannedItems.isEmpty) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Scan produk terlebih dahulu untuk menggunakan fitur rekomendasi.',
                                ),
                              ),
                            );
                            return;
                          }
                          if (scannedRefRacks.isEmpty) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Maaf, produk belum ditempatkan di mana pun. Tempatkan terlebih dahulu secara manual.',
                                ),
                              ),
                            );
                            return;
                          }
                        }
                        setState(
                          () => _showRecommendedOnly = !_showRecommendedOnly,
                        );
                      },
                      child: const Text(
                        'Rekomendasi',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (filteredEntries.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: elevatedColor(context),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: borderColor(context)),
                    ),
                    child: Text(
                      q.isNotEmpty
                          ? 'Maaf, rak "$_mapSearchQuery" tidak ada di Warehouse Layout.'
                          : 'Maaf, belum ada rak/slot tersedia di Warehouse Layout gudang ini.',
                      style: TextStyle(fontSize: 12, color: mutedColor(context)),
                    ),
                  )
                else
                  for (final entry in filteredEntries) ...[
                    InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: hasMap
                          ? () => setState(() {
                                if (_selectingMapTarget == 'start') {
                                  final isSame = activeStart == entry.key;
                                  if (isSame) {
                                    _customStartNode = null;
                                    _startCleared = true;
                                  } else {
                                    _customStartNode = entry.key;
                                    _startCleared = false;
                                  }
                                } else if (_selectingMapTarget.startsWith('extra_')) {
                                  final idx = int.tryParse(
                                    _selectingMapTarget.substring(6),
                                  );
                                  if (idx != null &&
                                      idx >= 0 &&
                                      idx < _extraStops.length) {
                                    _extraStops[idx] =
                                        _extraStops[idx] == entry.key
                                            ? ''
                                            : entry.key;
                                  }
                                } else {
                                  _focusedMapRack = _focusedMapRack == entry.key
                                      ? null
                                      : entry.key;
                                }
                                _mapRefreshSeed++;
                              })
                          : null,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: _focusedMapRack == entry.key ||
                                  entry.value.contains('Rekomendasi')
                              ? brandSoftColor(context)
                              : elevatedColor(context),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: _focusedMapRack == entry.key ||
                                    entry.value.contains('Rekomendasi')
                                ? brandTextColor(context)
                                : borderColor(context),
                            width: entry.value.contains('Rekomendasi')
                                ? 1.5
                                : 1.0,
                          ),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              entry.value.startsWith('Dok')
                                  ? Icons.local_shipping_outlined
                                  : (entry.value.startsWith('Pintu')
                                      ? Icons.door_front_door_outlined
                                      : Icons.shelves),
                              size: 18,
                              color: brandTextColor(context),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    entry.key,
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w800,
                                      color: inkColor(context),
                                    ),
                                  ),
                                  Text(
                                    entry.value,
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: mutedColor(context),
                                    ),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ],
                              ),
                            ),
                            Icon(
                              _focusedMapRack == entry.key
                                  ? Icons.near_me_rounded
                                  : Icons.chevron_right_rounded,
                              size: 18,
                              color: brandTextColor(context),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _buildPerItemWorkCard(WarehouseState s, int idx, Color muted) {
    final w = _workItems[idx];
    final isExpanded = idx == _activeItemIndex;
    final subtitle = w.isCompleted
        ? 'Selesai • ${w.allocatedQty}/${w.acceptedQty} unit'
        : (w.subStep == 1
            ? 'A. Scan Produk (${w.barcodes.length} scan)'
            : 'B. Scan Rak (${w.allocatedQty}/${w.acceptedQty} unit)');

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: surfaceColor(context),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: w.isCompleted
              ? (isDarkMode(context) ? darkSuccessBorder : lightSuccessBorder)
              : (isExpanded ? brandTextColor(context) : borderColor(context)),
          width: isExpanded ? 1.4 : 1.0,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () => setState(() => _activeItemIndex = idx),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: _TimelineStopHeader(
                      badgeText: w.isCompleted ? '✓' : '${idx + 1}',
                      badgeBg: w.isCompleted
                          ? successTextColor(context)
                          : (isExpanded
                              ? brandFillColor(context)
                              : elevatedColor(context)),
                      badgeColor: (w.isCompleted || isExpanded)
                          ? Colors.white
                          : muted,
                      title: '${w.base.name} (${w.base.sku})',
                      subtitle: subtitle,
                    ),
                  ),
                  Icon(
                    isExpanded
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    size: 20,
                    color: muted,
                  ),
                ],
              ),
            ),
          ),
          if (isExpanded) ...[
            Divider(height: 1, color: borderColor(context)),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () => setState(() {
                      w.subStep = 1;
                      w.isCompleted = false;
                    }),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: _TimelineStopHeader(
                              badgeText: w.barcodes.isNotEmpty ? '✓' : 'A',
                              badgeBg: w.subStep == 1
                                  ? brandFillColor(context)
                                  : (w.barcodes.isNotEmpty
                                      ? successTextColor(context)
                                      : elevatedColor(context)),
                              badgeColor: (w.subStep == 1 || w.barcodes.isNotEmpty)
                                  ? Colors.white
                                  : muted,
                              title: 'A. Scan Produk',
                              subtitle: 'Dipesan: ${w.base.orderedQty} • Diterima: ${w.acceptedQty}',
                            ),
                          ),
                          Icon(
                            w.subStep == 1
                                ? Icons.keyboard_arrow_up_rounded
                                : Icons.keyboard_arrow_down_rounded,
                            size: 18,
                            color: muted,
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (w.subStep == 1) ...[
                    const SizedBox(height: 8),
                    _InboundWorkItemCard(
                      itemState: w,
                      productImageUrl:
                          (w.base.imageUrl != null && w.base.imageUrl!.isNotEmpty)
                              ? w.base.imageUrl
                              : s.resolve(w.base.sku)?.imageUrl,
                      onAcceptedChanged: (val) => setState(() => w.acceptedQty = val),
                      onDamagedChanged: (val) => setState(() => w.damagedQty = val),
                      onScanBarcode: () => _scanItemBarcode(w),
                      onRemoveBarcode: (bc) => setState(() => w.barcodes.remove(bc)),
                      onShowRacks: () => _showProductRacksSheet(w, s.resolve(w.base.sku)),
                    ),
                  ],
                  const SizedBox(height: 8),
                  InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: w.barcodes.isNotEmpty
                        ? () => setState(() {
                              w.subStep = 2;
                              w.isCompleted = false;
                            })
                        : _showScanRequiredNotice,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: _TimelineStopHeader(
                              badgeText: (w.acceptedQty > 0 && w.allocatedQty == w.acceptedQty)
                                  ? '✓'
                                  : 'B',
                              badgeBg: w.subStep == 2
                                  ? brandFillColor(context)
                                  : elevatedColor(context),
                              badgeColor: w.subStep == 2 ? Colors.white : muted,
                              title: 'B. Scan Rak',
                              subtitle: w.barcodes.isEmpty
                                  ? 'Scan produk (A) terlebih dahulu'
                                  : 'Dialokasikan: ${w.allocatedQty}/${w.acceptedQty} unit',
                            ),
                          ),
                          Icon(
                            w.subStep == 2
                                ? Icons.keyboard_arrow_up_rounded
                                : Icons.keyboard_arrow_down_rounded,
                            size: 18,
                            color: muted,
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (w.subStep == 2 && w.barcodes.isNotEmpty && w.acceptedQty > 0) ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 44,
                            child: OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                foregroundColor: brandTextColor(context),
                                backgroundColor: elevatedColor(context),
                                side: BorderSide(color: brandTextColor(context)),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(10),
                                ),
                              ),
                              onPressed: () => _scanStagingRack(w),
                              icon: const Icon(Icons.qr_code_scanner, size: 18),
                              label: const Text(
                                'Scan Slot',
                                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                              ),
                            ),
                          ),
                        ),
                        if (_hasLayoutNodes(s)) ...[
                          const SizedBox(width: 8),
                          SizedBox(
                            height: 44,
                            child: FilledButton.icon(
                              style: FilledButton.styleFrom(
                                backgroundColor: brandFillColor(context),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(horizontal: 14),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(10),
                                ),
                              ),
                              onPressed: () {
                                setState(() {
                                  if (w.rackAllocations.isNotEmpty) {
                                    _focusedMapRack = w.rackAllocations.keys.last;
                                    _mapRefreshSeed++;
                                  }
                                });
                                _panelPageCtrl.animateToPage(
                                  1,
                                  duration: const Duration(milliseconds: 240),
                                  curve: Curves.easeOutCubic,
                                );
                              },
                              icon: const Icon(Icons.map_outlined, size: 18),
                              label: const Text(
                                'Peta Lokasi',
                                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                    if (w.rackAllocations.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      for (final entry in w.rackAllocations.entries) ...[
                        Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          decoration: BoxDecoration(
                            color: elevatedColor(context),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: isDarkMode(context)
                                  ? darkSuccessBorder
                                  : lightSuccessBorder,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(Icons.shelves, size: 16, color: brandTextColor(context)),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      'Slot: ${entry.key}',
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w700,
                                        color: inkColor(context),
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  IconButton(
                                    constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                                    padding: EdgeInsets.zero,
                                    icon: Icon(Icons.close, size: 16, color: mutedColor(context)),
                                    onPressed: () => setState(() => w.rackAllocations.remove(entry.key)),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      'Jumlah',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                        color: mutedColor(context),
                                      ),
                                    ),
                                  ),
                                  OutlinedButton(
                                    style: OutlinedButton.styleFrom(
                                      minimumSize: const Size(44, 32),
                                      padding: const EdgeInsets.symmetric(horizontal: 10),
                                      foregroundColor: brandTextColor(context),
                                      side: BorderSide(color: brandTextColor(context)),
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                    ),
                                    onPressed: () {
                                      final maxFit = _maxUnitsForSlot(s, w, entry.key);
                                      if (maxFit <= 0) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          SnackBar(
                                            backgroundColor: danger,
                                            content: Text('Slot ${entry.key} sudah penuh atau sisa unit 0.'),
                                          ),
                                        );
                                        return;
                                      }
                                      setState(() => w.rackAllocations[entry.key] = maxFit);
                                    },
                                    child: const Text(
                                      'Maks',
                                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  _QtyIconButton(
                                    icon: Icons.remove,
                                    size: 32,
                                    onTap: entry.value > 1
                                        ? () => setState(() => w.rackAllocations[entry.key] = entry.value - 1)
                                        : null,
                                  ),
                                  const SizedBox(width: 6),
                                  InkWell(
                                    onTap: () => _showEditRackQtyDialog(w, entry.key, entry.value),
                                    borderRadius: BorderRadius.circular(8),
                                    child: Container(
                                      constraints: const BoxConstraints(minWidth: 44, minHeight: 32),
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        color: surfaceColor(context),
                                        borderRadius: BorderRadius.circular(8),
                                        border: Border.all(color: borderColor(context)),
                                      ),
                                      child: Text(
                                        '${entry.value}',
                                        style: TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.w800,
                                          color: inkColor(context),
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  _QtyIconButton(
                                    icon: Icons.add,
                                    size: 32,
                                    onTap: entry.value < _maxUnitsForSlot(s, w, entry.key)
                                        ? () => setState(() => w.rackAllocations[entry.key] = entry.value + 1)
                                        : null,
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final dockNode = _normalizedDockNode(widget.shipment.dock);
    final hasMap = _hasLayoutNodes(s);

    final screenH = MediaQuery.sizeOf(context).height;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final ok = await _confirmExitIfDirty();
        if (ok && context.mounted) Navigator.pop(context);
      },
      child: Scaffold(
        backgroundColor: canvas,
        body: Stack(
          children: [
            // 1. Latar Atas: Peta Gudang (jika tersedia) atau Ringkasan Dok
            if (hasMap)
              Positioned.fill(
                child: WarehouseMapScreen(
                  isTaskMode: true,
                  taskBottomInset: screenH * _sheetExtent,
                  fitTrigger: _mapRefreshSeed,
                  initialStartRack:
                      _startCleared ? null : (_customStartNode ?? dockNode),
                  initialDestinationRack: _focusedMapRack,
                  extraDestinations: _extraStops
                      .where((e) => e.trim().isNotEmpty)
                      .toList(),
                ),
              )
            else
              Positioned(
                top: 0,
                left: 0,
                right: 0,
                height: 200,
                child: Container(
                  padding: EdgeInsets.fromLTRB(
                    20,
                    MediaQuery.paddingOf(context).top + 56,
                    20,
                    20,
                  ),
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      colors: [brand, forest],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Dok ${widget.shipment.dock}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 22,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Denah gudang belum diatur • Fokus pemeriksaan fisik di Dok',
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.85),
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ),

            // 2. Kontrol Mengambang Atas: Back
            Positioned(
              top: MediaQuery.paddingOf(context).top + 10,
              left: 14,
              right: 14,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  _CircleNavButton(
                    icon: Icons.arrow_back_rounded,
                    tooltip: 'Kembali',
                    onTap: () async {
                      final ok = await _confirmExitIfDirty();
                      if (ok && context.mounted) Navigator.pop(context);
                    },
                  ),
                ],
              ),
            ),

            // 3. Draggable Bottom Sheet Stepper
            NotificationListener<DraggableScrollableNotification>(
              onNotification: (notif) {
                if ((notif.extent - _sheetExtent).abs() > 0.005) {
                  setState(() => _sheetExtent = notif.extent);
                }
                return false;
              },
              child: DraggableScrollableSheet(
                controller: _sheetCtrl,
                initialChildSize: hasMap ? 0.56 : 0.70,
                minChildSize: 0.15,
                maxChildSize: 0.70,
                builder: (ctx, scrollCtrl) {
                const minSheetSize = 0.15;
                const maxSheetSize = 0.70;
                final initialSheetSize = hasMap ? 0.56 : 0.70;
                return Container(
                  decoration: BoxDecoration(
                    color: surfaceColor(context),
                    borderRadius:
                        const BorderRadius.vertical(top: Radius.circular(24)),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x22000000),
                        blurRadius: 16,
                        offset: Offset(0, -4),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () {
                          if (!_sheetCtrl.isAttached) return;
                          final isMin = _sheetCtrl.size <= 0.22;
                          _sheetCtrl.animateTo(
                            isMin ? initialSheetSize : minSheetSize,
                            duration: const Duration(milliseconds: 220),
                            curve: Curves.easeOutCubic,
                          );
                        },
                        onVerticalDragUpdate: (details) {
                          if (!_sheetCtrl.isAttached || screenH <= 0) return;
                          final next = (_sheetCtrl.size -
                                  (details.delta.dy / screenH))
                              .clamp(minSheetSize, maxSheetSize);
                          _sheetCtrl.jumpTo(next);
                        },
                        onVerticalDragEnd: (details) {
                          if (!_sheetCtrl.isAttached) return;
                          final vy = details.velocity.pixelsPerSecond.dy;
                          if (vy > 300) {
                            _sheetCtrl.animateTo(
                              minSheetSize,
                              duration: const Duration(milliseconds: 200),
                              curve: Curves.easeOutCubic,
                            );
                          } else if (vy < -300) {
                            _sheetCtrl.animateTo(
                              initialSheetSize,
                              duration: const Duration(milliseconds: 200),
                              curve: Curves.easeOutCubic,
                            );
                          }
                        },
                        child: Container(
                          key: const ValueKey('inbound-sheet-handle'),
                          width: double.infinity,
                          constraints: const BoxConstraints(minHeight: 44),
                          alignment: Alignment.center,
                          child: Container(
                            width: 42,
                            height: 4,
                            decoration: BoxDecoration(
                              color: borderColor(context),
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: Container(
                                padding: const EdgeInsets.all(3),
                                decoration: BoxDecoration(
                                  color: elevatedColor(context),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: borderColor(context)),
                                ),
                                child: Row(
                                  children: [
                                    for (final (idx, label, icon) in const [
                                      (0, 'Tugas', Icons.assignment_outlined),
                                      (1, 'Peta Lokasi', Icons.map_outlined),
                                    ])
                                      Expanded(
                                        child: InkWell(
                                          borderRadius: BorderRadius.circular(8),
                                          onTap: () {
                                            _panelPageCtrl.animateToPage(
                                              idx,
                                              duration: const Duration(milliseconds: 220),
                                              curve: Curves.easeOutCubic,
                                            );
                                          },
                                          child: Container(
                                            padding: const EdgeInsets.symmetric(vertical: 7),
                                            decoration: BoxDecoration(
                                              color: _panelPageIndex == idx
                                                  ? brandFillColor(context)
                                                  : Colors.transparent,
                                              borderRadius: BorderRadius.circular(8),
                                            ),
                                            child: Row(
                                              mainAxisAlignment: MainAxisAlignment.center,
                                              children: [
                                                Icon(
                                                  icon,
                                                  size: 14,
                                                  color: _panelPageIndex == idx
                                                      ? Colors.white
                                                      : mutedColor(context),
                                                ),
                                                const SizedBox(width: 6),
                                                Text(
                                                  label,
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.w700,
                                                    color: _panelPageIndex == idx
                                                        ? Colors.white
                                                        : mutedColor(context),
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: PageView(
                          controller: _panelPageCtrl,
                          onPageChanged: (idx) =>
                              setState(() => _panelPageIndex = idx),
                          children: [
                            ListView(
                              controller: _panelPageIndex == 0 ? scrollCtrl : null,
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
                              children: [
                                for (int idx = 0; idx < _workItems.length; idx++)
                                  _buildPerItemWorkCard(s, idx, muted),
                              ],
                        ),
                        _buildMapFocusPage(
                          s,
                          dockNode,
                          hasMap,
                          scrollCtrl: _panelPageIndex == 1 ? scrollCtrl : null,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            );
              },
            ),
            ),

            // 4. Sticky Bottom Action Bar (Min 44px touch targets)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: Container(
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 24),
                decoration: BoxDecoration(
                  color: surfaceColor(context),
                  border: Border(top: BorderSide(color: borderColor(context))),
                ),
                child: SafeArea(
                  top: false,
                  child: Row(
                    children: [
                      _BottomMiniAction(
                        icon: Icons.error_outline_rounded,
                        label: 'Masalah',
                        color: dangerTextColor(context),
                        onTap: _openIssueSheet,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: Builder(
                            builder: (ctx) {
                              final allDone = _workItems.isNotEmpty &&
                                  _workItems.every((it) => it.isCompleted);
                              if (allDone && _allItemsScanned && _isPutawayBalanced) {
                                return SlideToSubmitButton(
                                  label: 'Geser untuk Ajukan >>',
                                  color: const Color(0xff2563eb),
                                  submitting: _submitting,
                                  onSlideComplete: _handleDirectSubmit,
                                );
                              }
                              final active = _workItems.isNotEmpty
                                  ? _workItems[_activeItemIndex.clamp(0, _workItems.length - 1)]
                                  : null;
                              if (active == null) {
                                return const SizedBox.shrink();
                              }
                              if (active.barcodes.isEmpty) {
                                return FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: const Color(0xff94a3b8),
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                  onPressed: _showScanRequiredNotice,
                                  child: Text(
                                    'Scan Produk ${active.base.sku} Dulu',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 14,
                                    ),
                                  ),
                                );
                              }
                              if (active.subStep == 1) {
                                return SlideToSubmitButton(
                                  label: 'Geser ke Scan Rak >>',
                                  submitting: false,
                                  onSlideComplete: () => setState(() {
                                    active.subStep = 2;
                                  }),
                                );
                              }
                              if (active.acceptedQty > 0 &&
                                  active.allocatedQty != active.acceptedQty) {
                                return FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: const Color(0xff94a3b8),
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                  onPressed: _showPutawayBalanceNotice,
                                  child: Text(
                                    'Alokasi Rak (${active.allocatedQty}/${active.acceptedQty})',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 14,
                                    ),
                                  ),
                                );
                              }
                              return SlideToSubmitButton(
                                label: _workItems.length > 1
                                    ? 'Geser Selesai Item ${_activeItemIndex + 1} >>'
                                    : 'Geser untuk Ajukan >>',
                                color: _workItems.length > 1
                                    ? null
                                    : const Color(0xff2563eb),
                                submitting: _workItems.length == 1 ? _submitting : false,
                                onSlideComplete: () {
                                  if (_workItems.length == 1) {
                                    active.isCompleted = true;
                                    _handleDirectSubmit();
                                    return;
                                  }
                                  setState(() {
                                    active.isCompleted = true;
                                    final nextIdx = _workItems.indexWhere((it) => !it.isCompleted);
                                    if (nextIdx != -1) {
                                      _activeItemIndex = nextIdx;
                                    }
                                  });
                                },
                              );
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}



class _InboundWorkItemState {
  final InboundShipmentItemModel base;
  int acceptedQty;
  int damagedQty;
  List<String> barcodes;
  String notes;
  final Map<String, int> rackAllocations = {};
  int subStep = 1;
  bool isCompleted = false;

  int get allocatedQty => rackAllocations.values.fold(0, (s, q) => s + q);

  _InboundWorkItemState({
    required this.base,
    required this.acceptedQty,
    required this.damagedQty,
    required this.barcodes,
    required this.notes,
  });
}

class _CircleNavButton extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  const _CircleNavButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: surfaceColor(context),
      shape: CircleBorder(side: BorderSide(color: borderColor(context))),
      elevation: 2,
      child: IconButton(
        tooltip: tooltip,
        constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
        onPressed: onTap,
        icon: Icon(icon, color: inkColor(context), size: 20),
      ),
    );
  }
}

class _BottomMiniAction extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback? onTap;

  const _BottomMiniAction({
    required this.icon,
    required this.label,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        constraints: const BoxConstraints(minWidth: 56, minHeight: 48),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: elevatedColor(context),
          border: Border.all(color: borderColor(context)),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(height: 2),
            Text(
              label,
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w700,
                color: color,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TimelineStopHeader extends StatelessWidget {
  final String badgeText;
  final Color badgeBg;
  final Color badgeColor;
  final String title;
  final String subtitle;

  const _TimelineStopHeader({
    required this.badgeText,
    required this.badgeBg,
    required this.badgeColor,
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 26,
          height: 26,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: badgeBg,
            shape: BoxShape.circle,
          ),
          child: Text(
            badgeText,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: badgeColor,
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                  ),
                ],
              ),
              if (subtitle.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 12,
                    color: mutedColor(context),
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _InboundWorkItemCard extends StatelessWidget {
  final _InboundWorkItemState itemState;
  final String? productImageUrl;
  final ValueChanged<int> onAcceptedChanged;
  final ValueChanged<int> onDamagedChanged;
  final VoidCallback onScanBarcode;
  final ValueChanged<String> onRemoveBarcode;
  final VoidCallback onShowRacks;

  const _InboundWorkItemCard({
    required this.itemState,
    this.productImageUrl,
    required this.onAcceptedChanged,
    required this.onDamagedChanged,
    required this.onScanBarcode,
    required this.onRemoveBarcode,
    required this.onShowRacks,
  });

  @override
  Widget build(BuildContext context) {
    final item = itemState.base;
    final hasDamage = itemState.damagedQty > 0;
    final dark = isDarkMode(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: elevatedColor(context),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: hasDamage
              ? (dark ? darkDangerBorder : lightDangerBorder)
              : borderColor(context),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 44,
                height: 44,
                margin: const EdgeInsets.only(right: 10),
                decoration: BoxDecoration(
                  color: surfaceColor(context),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor(context)),
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(9),
                  child: _buildInboundProductThumb(productImageUrl),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      'SKU: ${item.sku} • Dipesan: ${item.orderedQty}',
                      style: TextStyle(
                        fontSize: 12,
                        color: mutedColor(context),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Lihat Lokasi Rak Produk',
                onPressed: onShowRacks,
                icon: Icon(
                  Icons.chevron_right_rounded,
                  color: brandTextColor(context),
                  size: 24,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            height: 44,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                side: BorderSide(color: brandTextColor(context)),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: onScanBarcode,
              icon: Icon(
                Icons.qr_code_scanner,
                size: 18,
                color: brandTextColor(context),
              ),
              label: Text(
                'Scan Barcode Fisik Unit',
                style: TextStyle(
                  color: brandTextColor(context),
                  fontWeight: FontWeight.w700,
                  fontSize: 12.5,
                ),
              ),
            ),
          ),
          if (itemState.barcodes.isNotEmpty) ...[
            const SizedBox(height: 8),
            Column(
              children: itemState.barcodes
                  .map(
                    (bc) => Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: brandFillColor(context),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              '║▌║ $bc',
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          const SizedBox(width: 8),
                          InkWell(
                            onTap: () => onRemoveBarcode(bc),
                            borderRadius: BorderRadius.circular(12),
                            child: const Padding(
                              padding: EdgeInsets.all(2),
                              child: Icon(
                                Icons.close,
                                size: 16,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: surfaceColor(context),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: borderColor(context)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Diterima',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: inkColor(context),
                      ),
                    ),
                  ),
                  _QtyIconButton(
                    icon: Icons.remove,
                    onTap: itemState.acceptedQty > 0
                        ? () => onAcceptedChanged(itemState.acceptedQty - 1)
                        : null,
                  ),
                  SizedBox(
                    width: 44,
                    child: Text(
                      '${itemState.acceptedQty}',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                  ),
                  _QtyIconButton(
                    icon: Icons.add,
                    onTap: () => onAcceptedChanged(itemState.acceptedQty + 1),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _QtyIconButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback? onTap;
  final double size;

  const _QtyIconButton({required this.icon, this.onTap, this.size = 44});

  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    return Material(
      color: onTap != null
          ? surfaceColor(context)
          : (dark ? darkElevated : const Color(0xfff1f5f9)),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(size < 40 ? 8 : 10),
        side: BorderSide(color: borderColor(context)),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(size < 40 ? 8 : 10),
        child: SizedBox(
          width: size,
          height: size,
          child: Icon(
            icon,
            size: size < 40 ? 16 : 18,
            color: onTap != null ? inkColor(context) : mutedColor(context),
          ),
        ),
      ),
    );
  }
}

Widget _buildInboundProductThumb(String? raw) {
  const fallback = Icon(Icons.inventory_2_outlined, color: muted, size: 22);
  if (raw == null || raw.trim().isEmpty) return fallback;
  final trimmed = raw.trim();
  if (trimmed.startsWith('data:image/')) {
    final commaIdx = trimmed.indexOf(',');
    if (commaIdx != -1) {
      try {
        return Image.memory(
          base64Decode(trimmed.substring(commaIdx + 1)),
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => fallback,
        );
      } catch (_) {
        return fallback;
      }
    }
  }
  final serverOrigin = ApiConfig.baseUrl.replaceFirst(RegExp(r'/api/?$'), '');
  String resolved = trimmed;
  if (trimmed.startsWith('/')) {
    resolved = '$serverOrigin$trimmed';
  } else if (trimmed.startsWith('http://localhost:') ||
      trimmed.startsWith('http://127.0.0.1:')) {
    final uri = Uri.tryParse(trimmed);
    if (uri != null) {
      resolved = '$serverOrigin${uri.path}';
    }
  }
  return Image.network(
    resolved,
    fit: BoxFit.cover,
    errorBuilder: (_, __, ___) => fallback,
  );
}

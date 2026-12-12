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
import 'warehouse_map_screen.dart';

class OutboundWorkScreen extends StatefulWidget {
  final OutboundShipmentModel shipment;
  final OutboundShipmentItemModel? focusedItem;
  final String? subCode;

  const OutboundWorkScreen({
    super.key,
    required this.shipment,
    this.focusedItem,
    this.subCode,
  });

  @override
  State<OutboundWorkScreen> createState() => _OutboundWorkScreenState();
}

class _OutboundWorkScreenState extends State<OutboundWorkScreen> {
  late final List<_OutboundWorkItemState> _workItems;
  String _fieldNotes = '';
  String? _evidencePhoto;
  bool _showDoneSteps = true;
  bool _dockExpanded = true;
  int _currentStep = 1;
  bool _submitting = false;
  late final DateTime _startedAt = DateTime.now();

  int get _totalPickedFromSlots =>
      _workItems.fold(0, (sum, w) => sum + w.pickedQty);

  bool get _isPickingBalanced => _workItems.every(
        (w) => w.fulfilledQty <= 0 || w.pickedQty == w.fulfilledQty,
      );
  int _mapRefreshSeed = 0;
  String? _focusedMapRack;
  int _panelPageIndex = 0;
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
      return _OutboundWorkItemState(
        base: it,
        fulfilledQty: it.fulfilledQty > 0 ? it.fulfilledQty : it.orderedQty,
        damagedQty: it.damagedQty,
        barcodes: List<String>.from(it.barcodes),
        notes: it.notes,
      );
    }).toList();

    _fieldNotes = widget.shipment.notes ?? '';
  }

  bool get _hasAnyProgress {
    return _workItems.any((w) =>
            w.barcodes.isNotEmpty ||
            w.pickedSlotAllocations.isNotEmpty ||
            w.damagedQty > 0 ||
            w.fulfilledQty != w.base.orderedQty ||
            w.notes.isNotEmpty) ||
        _evidencePhoto != null;
  }

  int get _totalOrdered =>
      _workItems.fold(0, (sum, w) => sum + w.base.orderedQty);
  int get _totalAccepted =>
      _workItems.fold(0, (sum, w) => sum + w.fulfilledQty);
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

  ({DateTime date, String label, String batchCode})? _parseInboundBatch(
    String code,
    String expectedSku,
  ) {
    final upper = code.trim().toUpperCase();
    final skuPrefix = '${expectedSku.trim().toUpperCase()}-';
    if (!upper.startsWith(skuPrefix)) return null;
    final rest = upper.substring(skuPrefix.length);
    final match = RegExp(r'^(\d{2})(\d{2})(\d{2})([A-Z0-9]+?)(?:-\d+)?$')
        .firstMatch(rest);
    if (match == null) return null;
    final yy = int.tryParse(match.group(1)!) ?? 0;
    final mm = int.tryParse(match.group(2)!) ?? 0;
    final dd = int.tryParse(match.group(3)!) ?? 0;
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    final parsedDate = DateTime(2000 + yy, mm, dd);
    final dStr = dd.toString().padLeft(2, '0');
    final mStr = mm.toString().padLeft(2, '0');
    final yStr = yy.toString().padLeft(2, '0');
    return (
      date: parsedDate,
      label: 'Batch $dStr/$mStr/$yStr',
      batchCode: '${match.group(1)}${match.group(2)}${match.group(3)}${match.group(4)}',
    );
  }

  InboundShipmentModel? _findOlderInboundBatch(
    WarehouseState s,
    String expectedSku,
    DateTime scannedDate,
  ) {
    InboundShipmentModel? oldest;
    DateTime? oldestDate;
    for (final sh in s.inboundShipments) {
      final st = sh.status.toLowerCase();
      if (st != 'completed' && st != 'inspected' && st != 'stocked') continue;
      final hasSku = sh.items.any(
        (it) =>
            it.sku.trim().toUpperCase() == expectedSku &&
            it.acceptedQty > 0,
      );
      if (!hasSku) continue;
      final rawDate = (sh.arrivedAt != null && sh.arrivedAt!.length >= 10)
          ? sh.arrivedAt!.substring(0, 10)
          : sh.scheduledDate;
      final d = DateTime.tryParse(rawDate);
      if (d == null) continue;
      final dayOnly = DateTime(d.year, d.month, d.day);
      if (dayOnly.isBefore(scannedDate) &&
          (oldestDate == null || dayOnly.isBefore(oldestDate))) {
        oldestDate = dayOnly;
        oldest = sh;
      }
    }
    return oldest;
  }

  Future<void> _scanItemBarcode(_OutboundWorkItemState itemState) async {
    final scanned = await QrScannerScreen.scan(
      context,
      title: 'Scan Barcode Fisik',
      hintText: 'Pindai barcode kemasan ${itemState.base.name}',
      demoCode:
          '${itemState.base.sku}-${(itemState.barcodes.length + 1).toString().padLeft(3, '0')}',
    );
    if (!mounted || scanned == null || scanned.trim().isEmpty) return;
    final code = scanned.trim();
    final upperCode = code.toUpperCase();
    final expectedSku = itemState.base.sku.trim().toUpperCase();
    final ws = context.read<WarehouseState>();
    final resolved = ws.resolve(code);
    final matchesProduct = (resolved != null &&
            resolved.sku.trim().toUpperCase() == expectedSku) ||
        upperCode == expectedSku ||
        upperCode.startsWith('$expectedSku-');

    if (!matchesProduct) {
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

    final batch = _parseInboundBatch(code, expectedSku);
    if (batch != null) {
      final older = _findOlderInboundBatch(ws, expectedSku, batch.date);
      if (older != null && mounted) {
        final olderDate = (older.arrivedAt != null && older.arrivedAt!.length >= 10)
            ? older.arrivedAt!.substring(0, 10)
            : older.scheduledDate;
        final proceed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Peringatan FIFO'),
            content: Text(
              'QR yang dipindai berasal dari ${batch.label}, namun terdapat batch lebih lama pada ${older.inboundNumber} ($olderDate).\n\nTetap ambil batch ini?',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Batal'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Lanjutkan'),
              ),
            ],
          ),
        );
        if (proceed != true || !mounted) return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: const Color(0xff166534),
          content: Text(
            'QR Batch terdeteksi: ${batch.label} ($code)',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
    }

    setState(() {
      if (!itemState.barcodes.contains(code)) {
        itemState.barcodes.add(code);
      }
    });
  }

  Future<void> _openIssueSheet() async {
    if (_workItems.isEmpty) return;
    _OutboundWorkItemState selected = _workItems.first;
    int tempDamaged = selected.damagedQty > 0 ? selected.damagedQty : 1;
    final notesCtrl = TextEditingController(text: selected.notes);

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
                    DropdownButtonFormField<_OutboundWorkItemState>(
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
                            notesCtrl.text = val.notes;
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
                      labelText: context.t('outbound.damageNotesLabel'),
                      hintText: 'Contoh: Kemasan rusak, stok slot kurang...',
                      labelStyle: TextStyle(color: mutedColor(ctx)),
                      hintStyle: TextStyle(color: mutedColor(ctx)),
                      filled: true,
                      fillColor: elevatedColor(ctx),
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: danger),
                      onPressed: () {
                        setState(() {
                          selected.damagedQty = tempDamaged;
                          if (selected.fulfilledQty + tempDamaged >
                                  selected.base.orderedQty &&
                              selected.base.orderedQty >= tempDamaged) {
                            selected.fulfilledQty =
                                selected.base.orderedQty - tempDamaged;
                          }
                          selected.notes = notesCtrl.text.trim();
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

  Future<void> _scanSourceSlot(
    _OutboundWorkItemState item, {
    String? presetSlot,
  }) async {
    final remaining = item.fulfilledQty - item.pickedQty;
    if (remaining <= 0 && presetSlot == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: brand,
          content: Text(
            'Seluruh ${item.fulfilledQty} unit ${item.base.name} sudah diambil dari slot.',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
      return;
    }

    String? slotCode = presetSlot;
    if (slotCode == null) {
      final fallbackDemo = item.recommendedSlots.isNotEmpty
          ? item.recommendedSlots.first
          : 'A-B01-L01-P01';
      final scanned = await QrScannerScreen.scan(
        context,
        title: 'Scan QR Slot Asal',
        hintText: 'Pindai slot rak pengambilan ${item.base.name}',
        demoCode: fallbackDemo,
      );
      if (!mounted || scanned == null || scanned.trim().isEmpty) return;
      slotCode = scanned;
    }

    final normalized = slotCode.trim().toUpperCase();
    if (normalized.isEmpty) return;
    final s = context.read<WarehouseState>();
    final availableStock = s.resolve(item.base.sku)?.quantity ?? 0;
    final currentPickedOther = item.pickedSlotAllocations.entries
        .where((e) => e.key != normalized)
        .fold<int>(0, (sum, e) => sum + e.value);
    final maxAllowed = availableStock > 0
        ? (availableStock - currentPickedOther).clamp(0, remaining)
        : remaining;
    if (availableStock > 0 && maxAllowed <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: danger,
          content: Text(
            'Stok ${item.base.name} tidak mencukupi (tersedia: $availableStock unit).',
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      );
      return;
    }
    setState(() {
      if (!item.pickedSlotAllocations.containsKey(normalized)) {
        item.pickedSlotAllocations[normalized] =
            maxAllowed > 0 ? maxAllowed : 1;
      }
    });
  }

  Future<void> _showEditPickedSlotQtyDialog(
    _OutboundWorkItemState item,
    String slotCode,
    int currentQty,
  ) async {
    final ctrl = TextEditingController(text: '$currentQty');
    final result = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          'Jumlah dari Slot $slotCode',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: const InputDecoration(
            hintText: 'Masukkan jumlah unit diambil',
            border: OutlineInputBorder(),
          ),
          onSubmitted: (val) => Navigator.pop(ctx, int.tryParse(val.trim())),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Batal'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, int.tryParse(ctrl.text.trim())),
            child: const Text('Simpan'),
          ),
        ],
      ),
    );
    Future.delayed(const Duration(milliseconds: 300), ctrl.dispose);
    if (result != null && result >= 1 && mounted) {
      setState(() => item.pickedSlotAllocations[slotCode] = result);
    }
  }

  void _showPickingBalanceNotice() {
    final diffs = _workItems
        .where((w) => w.fulfilledQty > 0 && w.pickedQty != w.fulfilledQty)
        .map((w) {
      final rem = w.fulfilledQty - w.pickedQty;
      return rem > 0
          ? '${w.base.name}: kurang $rem unit'
          : '${w.base.name}: kelebihan ${-rem} unit';
    }).join(', ');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: danger,
        content: Text(
          'Konfirmasi slot asal harus pas dengan jumlah diambil ($diffs).',
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
    );
  }

  void _openDetailPage() {
    final summarySlots = _workItems
        .expand((w) => w.pickedSlotAllocations.entries)
        .map((e) => '${e.key} (${e.value} unit)')
        .join(', ');
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => _OUTBOUNDOrderDetailPage(
          shipment: widget.shipment,
          code: widget.subCode ?? widget.shipment.outboundNumber,
          workItems: _workItems,
          optionalRack: summarySlots.isNotEmpty ? summarySlots : null,
        ),
      ),
    );
  }

  Future<void> _openSubmitPage() async {
    if (!_isPickingBalanced) {
      _showPickingBalanceNotice();
      return;
    }
    final summarySlots = _workItems
        .expand((w) => w.pickedSlotAllocations.entries)
        .map((e) => '${e.key} (${e.value} unit)')
        .join(', ');
    final result = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => _OUTBOUNDSubmitEvidencePage(
          shipment: widget.shipment,
          code: widget.subCode ?? widget.shipment.outboundNumber,
          workItems: _workItems,
          optionalRack: summarySlots.isNotEmpty ? summarySlots : null,
          initialNotes: _fieldNotes,
          initialEvidence: _evidencePhoto,
          requiresEvidence: _hasIssueOrDiscrepancy,
          onSubmit: (notes, evidence) async {
            return _submitToManager(notes, evidence);
          },
        ),
      ),
    );

    if (result == true && mounted) {
      Navigator.of(context).popUntil((r) => r.isFirst);
    }
  }

  Future<Map<String, dynamic>> _submitToManager(
    String notes,
    String? evidence,
  ) async {
    if (_submitting) {
      return {'success': false, 'message': 'Sedang mengirim...'};
    }
    setState(() => _submitting = true);
    final s = context.read<WarehouseState>();

    final Map<String, _OutboundWorkItemState> workMap = {
      for (final w in _workItems) w.base.sku.toUpperCase(): w,
    };

    final updatedItems = widget.shipment.items.map((it) {
      final w = workMap[it.sku.toUpperCase()];
      if (w == null) return it;
      final barcodes = List<String>.from(w.barcodes);
      final itemPick = w.pickedSlotAllocations.isNotEmpty
          ? 'Picking: ${w.pickedSlotAllocations.entries.map((e) => '${e.key}=${e.value}').join(', ')}'
          : '';
      final itemNotes = [
        if (w.notes.trim().isNotEmpty) w.notes.trim(),
        if (itemPick.isNotEmpty) itemPick,
      ].join(' | ');
      return OutboundShipmentItemModel(
        id: it.id,
        productId: it.productId,
        sku: it.sku,
        name: it.name,
        rack: it.rack,
        orderedQty: it.orderedQty,
        fulfilledQty: w.fulfilledQty,
        damagedQty: w.damagedQty,
        barcodes: barcodes,
        notes: itemNotes,
      );
    }).toList();

    final mergedPicks = <String, int>{};
    for (final w in _workItems) {
      for (final e in w.pickedSlotAllocations.entries) {
        mergedPicks[e.key] = (mergedPicks[e.key] ?? 0) + e.value;
      }
    }
    final pickSummary = mergedPicks.isNotEmpty
        ? 'Picking: ${mergedPicks.entries.map((e) => '${e.key}=${e.value}').join(', ')}'
        : '';
    final combinedNotes = [
      if (notes.trim().isNotEmpty) notes.trim(),
      if (pickSummary.isNotEmpty) pickSummary,
    ].join(' | ');

    final res = await s.submitOutboundInspection(
      shipmentId: widget.shipment.id,
      items: updatedItems,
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

  Widget _buildMapFocusPage(
    WarehouseState s,
    String dockNode,
    bool hasMap,
  ) {
    final rackTargets = <String, String>{};
    for (final w in _workItems) {
      for (final r in w.pickedSlotAllocations.keys) {
        rackTargets.putIfAbsent(r, () => '${w.base.name} (Picking)');
      }
      final masterRack = s.resolve(w.base.sku)?.rack ?? '';
      for (final raw in masterRack.split(',')) {
        final code = raw.trim().toUpperCase();
        if (code.isNotEmpty) {
          rackTargets.putIfAbsent(code, () => '${w.base.name} (Rak Asal)');
        }
      }
    }

    final layout = s.activeWarehouseLayout;
    final whName =
        (layout?['name'] ?? layout?['warehouse_name'] ?? 'Gudang Aktif')
            .toString();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: elevatedColor(context),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: borderColor(context)),
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: brandFillColor(context),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.local_shipping_outlined,
                  color: Colors.white,
                  size: 18,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Tujuan Akhir: Dok ${widget.shipment.dock} ($dockNode)',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      hasMap
                          ? '$whName • Ketuk rak di bawah untuk lihat rute ke dok'
                          : 'Denah gudang belum tersedia untuk gudang ini',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: mutedColor(context),
                      ),
                    ),
                  ],
                ),
              ),
              if (hasMap)
                TextButton(
                  onPressed: () => setState(() {
                    _focusedMapRack = null;
                    _mapRefreshSeed++;
                  }),
                  child: Text(
                    'Reset',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: brandTextColor(context),
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        TextField(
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
        const SizedBox(height: 12),
        Builder(
          builder: (context) {
            final q = _mapSearchQuery.toLowerCase();
            final filteredEntries = q.isEmpty
                ? rackTargets.entries.toList()
                : rackTargets.entries
                    .where((e) =>
                        e.key.toLowerCase().contains(q) ||
                        e.value.toLowerCase().contains(q))
                    .toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Rak Asal Pengambilan (${filteredEntries.length})',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: inkColor(context),
                  ),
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
                          ? 'Rak "$_mapSearchQuery" tidak ditemukan.'
                          : 'Belum ada rak asal terdeteksi. Scan QR slot pada tahap Picking untuk melihat rute di peta.',
                      style: TextStyle(fontSize: 12, color: mutedColor(context)),
                    ),
                  )
                else
                  for (final entry in filteredEntries) ...[
                    InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: hasMap
                          ? () => setState(() {
                                _focusedMapRack = _focusedMapRack == entry.key
                                    ? null
                                    : entry.key;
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
                          color: _focusedMapRack == entry.key
                              ? brandSoftColor(context)
                              : elevatedColor(context),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: _focusedMapRack == entry.key
                                ? brandTextColor(context)
                                : borderColor(context),
                          ),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              Icons.shelves,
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
                    if (_focusedMapRack == entry.key && hasMap) ...[
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: SizedBox(
                          width: double.infinity,
                          height: 40,
                          child: FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: brandFillColor(context),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            onPressed: () {
                              setState(() {
                                _focusedMapRack = entry.key;
                                _mapRefreshSeed++;
                              });
                              if (_sheetCtrl.isAttached) {
                                _sheetCtrl.animateTo(
                                  0.22,
                                  duration: const Duration(milliseconds: 240),
                                  curve: Curves.easeOutCubic,
                                );
                              }
                            },
                            icon: const Icon(Icons.directions_rounded, size: 18),
                            label: Text(
                              'Mulai Rute dari ${entry.key}',
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
              ],
            );
          },
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final code = widget.subCode ?? widget.shipment.outboundNumber;
    final dockNode = _normalizedDockNode(widget.shipment.dock);
    final hasMap = _hasLayoutNodes(s);
    final firstSourceSlot = _workItems
        .expand((w) => w.recommendedSlots)
        .cast<String?>()
        .firstWhere((r) => r != null && r.isNotEmpty, orElse: () => null);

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
                  initialStartRack: _focusedMapRack ?? firstSourceSlot ?? dockNode,
                  initialDestinationRack:
                      (_focusedMapRack ?? firstSourceSlot) != null
                          ? dockNode
                          : null,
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

            // 2. Kontrol Mengambang Atas: Back + Petunjuk Arah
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
                  if (hasMap)
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: brand,
                        foregroundColor: Colors.white,
                        minimumSize: const Size(44, 44),
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        shape: const StadiumBorder(),
                      ),
                      onPressed: () {
                        setState(() => _mapRefreshSeed++);
                      },
                      icon: const Icon(Icons.near_me_rounded, size: 18),
                      label: const Text(
                        'Petunjuk Arah',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  const SizedBox(width: 44),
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
                          key: const ValueKey('OUTBOUND-sheet-handle'),
                          width: double.infinity,
                          constraints: const BoxConstraints(minHeight: 44),
                          alignment: Alignment.center,
                          child: Container(
                            width: 42,
                            height: 4,
                            decoration: BoxDecoration(
                              color: const Color(0xffcbd5e1),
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
                              controller: scrollCtrl,
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
                              children: [
                            // Toggle ringkas langkah selesai
                            InkWell(
                              onTap: () => setState(
                                () => _showDoneSteps = !_showDoneSteps,
                              ),
                              borderRadius: BorderRadius.circular(8),
                              child: Padding(
                                padding:
                                    const EdgeInsets.symmetric(vertical: 4),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      _showDoneSteps
                                          ? 'Tampilkan lebih sedikit'
                                          : 'Tampilkan info tujuan pengiriman',
                                      style: const TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                        color: muted,
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                    Icon(
                                      _showDoneSteps
                                          ? Icons.keyboard_arrow_up_rounded
                                          : Icons.keyboard_arrow_down_rounded,
                                      size: 18,
                                      color: muted,
                                    ),
                                  ],
                                ),
                              ),
                            ),

                            if (_showDoneSteps) ...[
                              _TimelineStopHeader(
                                badgeText: '✓',
                                badgeBg: const Color(0xfff0fdf4),
                                badgeColor: const Color(0xff166534),
                                title: widget.shipment.destination,
                                subtitle: [
                                  if (widget.shipment.reference != null)
                                    widget.shipment.reference!,
                                  if (widget.shipment.reference != null &&
                                      widget.shipment.reference!.isNotEmpty)
                                    'PO ${widget.shipment.reference}',
                                ].join(' • '),
                                trailingCode: code,
                              ),
                              const SizedBox(height: 10),
                            ],

                            // Step 1: Picking dari Slot Rak & Scan Unit
                            InkWell(
                              onTap: () => setState(() {
                                _currentStep = 1;
                                _dockExpanded = !_dockExpanded;
                              }),
                              borderRadius: BorderRadius.circular(10),
                              child: Padding(
                                padding:
                                    const EdgeInsets.symmetric(vertical: 4),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: _TimelineStopHeader(
                                        badgeText:
                                            _currentStep > 1 ? '✓' : '1',
                                        badgeBg: _currentStep > 1
                                            ? const Color(0xffdcfce7)
                                            : brand,
                                        badgeColor: _currentStep > 1
                                            ? const Color(0xff166534)
                                            : Colors.white,
                                        title:
                                            'Picking Rak & Scan Unit',
                                        subtitle:
                                            '${_workItems.length} jenis barang • Diambil dari slot: $_totalPickedFromSlots/$_totalAccepted unit',
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Icon(
                                      _dockExpanded
                                          ? Icons.keyboard_arrow_up_rounded
                                          : Icons.keyboard_arrow_down_rounded,
                                      size: 20,
                                      color: muted,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(height: 10),

                            // Daftar Kartu Item Picking
                            if (_dockExpanded) ...[
                              for (final w in _workItems) ...[
                                _OUTBOUNDWorkItemCard(
                                  itemState: w,
                                  productImageUrl:
                                      s.resolve(w.base.sku)?.imageUrl,
                                  onAcceptedChanged: (val) =>
                                      setState(() => w.fulfilledQty = val),
                                  onDamagedChanged: (val) =>
                                      setState(() => w.damagedQty = val),
                                  onScanBarcode: () => _scanItemBarcode(w),
                                  onRemoveBarcode: (bc) =>
                                      setState(() => w.barcodes.remove(bc)),
                                ),
                                const SizedBox(height: 8),
                                if (w.fulfilledQty > 0)
                                  Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: isDarkMode(context)
                                          ? darkSuccessBg
                                          : lightSuccessBg,
                                      borderRadius: BorderRadius.circular(12),
                                      border: Border.all(
                                        color: isDarkMode(context)
                                            ? darkSuccessBorder
                                            : lightSuccessBorder,
                                      ),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment:
                                              MainAxisAlignment.spaceBetween,
                                          children: [
                                            Expanded(
                                              child: Text(
                                                'Slot Asal (${w.base.sku}) • Stok: ${s.resolve(w.base.sku)?.quantity ?? 0} → ${((s.resolve(w.base.sku)?.quantity ?? 0) - w.pickedQty).clamp(0, 999999)}',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w800,
                                                  color: inkColor(context),
                                                ),
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ),
                                            const SizedBox(width: 8),
                                            Text(
                                              '${w.pickedQty}/${w.fulfilledQty} unit',
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w800,
                                                color: w.pickedQty ==
                                                        w.fulfilledQty
                                                    ? successTextColor(context)
                                                    : dangerTextColor(context),
                                              ),
                                            ),
                                          ],
                                        ),
                                        if (w.recommendedSlots.isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Wrap(
                                            spacing: 6,
                                            runSpacing: 6,
                                            children: w.recommendedSlots
                                                .map(
                                                  (slotCode) => ActionChip(
                                                    backgroundColor:
                                                        surfaceColor(context),
                                                    side: BorderSide(
                                                      color: isDarkMode(context)
                                                          ? darkSuccessBorder
                                                          : lightSuccessBorder,
                                                    ),
                                                    label: Text(
                                                      'Ambil: $slotCode',
                                                      style: TextStyle(
                                                        fontSize: 11,
                                                        fontWeight:
                                                            FontWeight.w700,
                                                        color: inkColor(context),
                                                      ),
                                                    ),
                                                    onPressed: () =>
                                                        _scanSourceSlot(
                                                      w,
                                                      presetSlot: slotCode,
                                                    ),
                                                  ),
                                                )
                                                .toList(),
                                          ),
                                        ],
                                        const SizedBox(height: 8),
                                        SizedBox(
                                          width: double.infinity,
                                          height: 40,
                                          child: OutlinedButton.icon(
                                            style: OutlinedButton.styleFrom(
                                              foregroundColor: brandTextColor(context),
                                              backgroundColor: elevatedColor(context),
                                              side: BorderSide(
                                                  color: brandTextColor(context)),
                                              shape: RoundedRectangleBorder(
                                                borderRadius:
                                                    BorderRadius.circular(10),
                                              ),
                                            ),
                                            onPressed: () =>
                                                _scanSourceSlot(w),
                                            icon: const Icon(
                                              Icons.qr_code_scanner,
                                              size: 16,
                                            ),
                                            label: const Text(
                                              'Scan QR Slot Asal',
                                              style: TextStyle(
                                                fontWeight: FontWeight.w700,
                                                fontSize: 12.5,
                                              ),
                                            ),
                                          ),
                                        ),
                                        if (w.pickedSlotAllocations
                                            .isNotEmpty) ...[
                                          const SizedBox(height: 8),
                                          for (final entry in w
                                              .pickedSlotAllocations.entries)
                                            Container(
                                              margin: const EdgeInsets.only(
                                                  bottom: 6),
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                horizontal: 10,
                                                vertical: 8,
                                              ),
                                              decoration: BoxDecoration(
                                                color: elevatedColor(context),
                                                borderRadius:
                                                    BorderRadius.circular(10),
                                                border: Border.all(
                                                  color: isDarkMode(context)
                                                      ? darkSuccessBorder
                                                      : lightSuccessBorder,
                                                ),
                                              ),
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Row(
                                                    children: [
                                                      Icon(
                                                        Icons.shelves,
                                                        size: 16,
                                                        color: brandTextColor(context),
                                                      ),
                                                      const SizedBox(width: 8),
                                                      Expanded(
                                                        child: Text(
                                                          'Slot: ${entry.key}',
                                                          style:
                                                              TextStyle(
                                                            fontSize: 12.5,
                                                            fontWeight:
                                                                FontWeight.w700,
                                                            color: inkColor(context),
                                                          ),
                                                          overflow: TextOverflow
                                                              .ellipsis,
                                                        ),
                                                      ),
                                                      IconButton(
                                                        constraints:
                                                            const BoxConstraints(
                                                          minWidth: 28,
                                                          minHeight: 28,
                                                        ),
                                                        padding:
                                                            EdgeInsets.zero,
                                                        icon: const Icon(
                                                          Icons.close,
                                                          size: 16,
                                                          color: muted,
                                                        ),
                                                        onPressed: () =>
                                                            setState(
                                                          () => w
                                                              .pickedSlotAllocations
                                                              .remove(
                                                                  entry.key),
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 6),
                                                  Row(
                                                    children: [
                                                      const Expanded(
                                                        child: Text(
                                                          'Diambil',
                                                          style: TextStyle(
                                                            fontSize: 12,
                                                            fontWeight:
                                                                FontWeight.w600,
                                                            color: muted,
                                                          ),
                                                        ),
                                                      ),
                                                      _QtyIconButton(
                                                        icon: Icons.remove,
                                                        onTap: entry.value > 1
                                                            ? () => setState(
                                                                  () {
                                                                    w.pickedSlotAllocations[
                                                                            entry
                                                                                .key] =
                                                                        entry.value -
                                                                            1;
                                                                  },
                                                                )
                                                            : null,
                                                      ),
                                                      const SizedBox(width: 6),
                                                      InkWell(
                                                        onTap: () =>
                                                            _showEditPickedSlotQtyDialog(
                                                          w,
                                                          entry.key,
                                                          entry.value,
                                                        ),
                                                        borderRadius:
                                                            BorderRadius
                                                                .circular(8),
                                                        child: Container(
                                                          constraints:
                                                              const BoxConstraints(
                                                            minWidth: 44,
                                                            minHeight: 32,
                                                          ),
                                                          padding:
                                                              const EdgeInsets
                                                                  .symmetric(
                                                            horizontal: 10,
                                                            vertical: 6,
                                                          ),
                                                          alignment:
                                                              Alignment.center,
                                                          decoration:
                                                              BoxDecoration(
                                                            color: const Color(
                                                                0xfff8fafc),
                                                            borderRadius:
                                                                BorderRadius
                                                                    .circular(
                                                                        8),
                                                            border: Border.all(
                                                              color:
                                                                  const Color(
                                                                      0xffcbd5e1),
                                                            ),
                                                          ),
                                                          child: Text(
                                                            '${entry.value}',
                                                            style:
                                                                const TextStyle(
                                                              fontSize: 13,
                                                              fontWeight:
                                                                  FontWeight
                                                                      .w800,
                                                              color: brandInk,
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                      const SizedBox(width: 6),
                                                      _QtyIconButton(
                                                        icon: Icons.add,
                                                        onTap: () =>
                                                            setState(() {
                                                          w.pickedSlotAllocations[
                                                                  entry.key] =
                                                              entry.value + 1;
                                                        }),
                                                      ),
                                                    ],
                                                  ),
                                                ],
                                              ),
                                            ),
                                        ],
                                      ],
                                    ),
                                  ),
                              ],
                            ],

                            const SizedBox(height: 6),

                            // Step 2: Dispatching di Dok Muat
                            InkWell(
                              onTap: (!_allItemsScanned)
                                  ? _showScanRequiredNotice
                                  : (!_isPickingBalanced)
                                      ? _showPickingBalanceNotice
                                      : () => setState(() {
                                            _currentStep = 2;
                                            _dockExpanded = false;
                                          }),
                              borderRadius: BorderRadius.circular(10),
                              child: Padding(
                                padding:
                                    const EdgeInsets.symmetric(vertical: 4),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: _TimelineStopHeader(
                                        badgeText: '2',
                                        badgeBg: _currentStep == 2
                                            ? brand
                                            : const Color(0xfff1f5f9),
                                        badgeColor: _currentStep == 2
                                            ? Colors.white
                                            : muted,
                                        title:
                                            'Dispatching • Dok ${widget.shipment.dock}',
                                        subtitle:
                                            'Barang hasil picking disiapkan ke dok muat untuk ACC Manager',
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            if (_currentStep == 2) ...[
                              const SizedBox(height: 8),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: const Color(0xfff0fdf4),
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: const Color(0xff86efac),
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Siap Dispatch di Dok ${widget.shipment.dock}: $_totalAccepted unit (${_workItems.length} item)',
                                      style: const TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w700,
                                        color: brandInk,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    for (final w in _workItems)
                                      if (w.pickedSlotAllocations.isNotEmpty)
                                        Text(
                                          '• ${w.base.name}: ${w.pickedSlotAllocations.entries.map((e) => '${e.key} (${e.value})').join(', ')}',
                                          style: const TextStyle(
                                            fontSize: 12,
                                            color: brandSlate,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                        _buildMapFocusPage(s, dockNode, hasMap),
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
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                decoration: BoxDecoration(
                  color: surfaceColor(context),
                  border: Border(top: BorderSide(color: borderColor(context))),
                ),
                child: SafeArea(
                  top: false,
                  child: Row(
                    children: [
                      _BottomMiniAction(
                        icon: Icons.receipt_long_outlined,
                        label: 'Detail',
                        color: inkColor(context),
                        onTap: _openDetailPage,
                      ),
                      const SizedBox(width: 8),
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
                          child: FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: (_allItemsScanned &&
                                      _isPickingBalanced)
                                  ? brand
                                  : const Color(0xff94a3b8),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            onPressed: !_allItemsScanned
                                ? _showScanRequiredNotice
                                : !_isPickingBalanced
                                    ? _showPickingBalanceNotice
                                    : _currentStep == 1
                                        ? () => setState(() {
                                              _currentStep = 2;
                                              _dockExpanded = false;
                                            })
                                        : _openSubmitPage,
                            child: Text(
                              !_allItemsScanned
                                  ? 'Scan Barang Terlebih Dahulu'
                                  : !_isPickingBalanced
                                      ? 'Pilih Slot Asal ($_totalPickedFromSlots/$_totalAccepted)'
                                      : _currentStep == 1
                                          ? 'Lanjut ke Dispatching'
                                          : 'Lanjut ke Bukti & Ajukan',
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 14,
                              ),
                            ),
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

class _OutboundWorkItemState {
  final OutboundShipmentItemModel base;
  int fulfilledQty;
  int damagedQty;
  List<String> barcodes;
  String notes;
  final Map<String, int> pickedSlotAllocations = {};

  int get pickedQty => pickedSlotAllocations.values.fold(0, (s, q) => s + q);

  List<String> get recommendedSlots {
    final raw = base.rack.trim();
    if (raw.isEmpty ||
        raw.toLowerCase() == 'unassigned' ||
        raw == '-') {
      return const [];
    }
    return raw
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .where((s) => s.isNotEmpty && s != 'UNASSIGNED' && s != '-')
        .toList();
  }

  _OutboundWorkItemState({
    required this.base,
    required this.fulfilledQty,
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
  final VoidCallback onTap;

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
  final String? trailingCode;

  const _TimelineStopHeader({
    required this.badgeText,
    required this.badgeBg,
    required this.badgeColor,
    required this.title,
    required this.subtitle,
    this.trailingCode,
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
                  if (trailingCode != null && trailingCode!.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 7,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: elevatedColor(context),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        trailingCode!,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: slateColor(context),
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

class _OUTBOUNDWorkItemCard extends StatelessWidget {
  final _OutboundWorkItemState itemState;
  final String? productImageUrl;
  final ValueChanged<int> onAcceptedChanged;
  final ValueChanged<int> onDamagedChanged;
  final VoidCallback onScanBarcode;
  final ValueChanged<String> onRemoveBarcode;

  const _OUTBOUNDWorkItemCard({
    required this.itemState,
    this.productImageUrl,
    required this.onAcceptedChanged,
    required this.onDamagedChanged,
    required this.onScanBarcode,
    required this.onRemoveBarcode,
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
                  child: _buildOUTBOUNDProductThumb(productImageUrl),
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
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: hasDamage
                      ? (dark ? darkDangerBg : lightDangerBg)
                      : itemState.barcodes.isNotEmpty
                          ? (dark ? darkSuccessBg : lightSuccessBg)
                          : (dark ? darkInfoBg : lightInfoBg),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  hasDamage
                      ? 'Ada Rusak'
                      : itemState.barcodes.isNotEmpty
                          ? 'Terpindai'
                          : 'Periksa',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: hasDamage
                        ? (dark ? darkDangerText : lightDangerText)
                        : itemState.barcodes.isNotEmpty
                            ? (dark ? darkSuccessText : lightSuccessText)
                            : (dark ? darkInfoText : lightInfoText),
                  ),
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
                    (bc) {
                      final batchMatch = RegExp(
                        r'-(\d{2})(\d{2})(\d{2})[A-Z0-9]+(?:-\d+)?$',
                        caseSensitive: false,
                      ).firstMatch(bc.trim());
                      final batchTag = batchMatch != null
                          ? ' · Batch ${batchMatch.group(3)}/${batchMatch.group(2)}/${batchMatch.group(1)}'
                          : '';
                      return Container(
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
                                '║▌║ $bc$batchTag',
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
                      );
                    },
                  )
                  .toList(),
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

  const _QtyIconButton({required this.icon, this.onTap});

  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    return Material(
      color: onTap != null
          ? surfaceColor(context)
          : (dark ? darkElevated : const Color(0xfff1f5f9)),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: borderColor(context)),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: SizedBox(
          width: 44,
          height: 44,
          child: Icon(
            icon,
            size: 18,
            color: onTap != null ? inkColor(context) : mutedColor(context),
          ),
        ),
      ),
    );
  }
}

class _OUTBOUNDOrderDetailPage extends StatelessWidget {
  final OutboundShipmentModel shipment;
  final String code;
  final List<_OutboundWorkItemState> workItems;
  final String? optionalRack;

  const _OUTBOUNDOrderDetailPage({
    required this.shipment,
    required this.code,
    required this.workItems,
    this.optionalRack,
  });

  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    return Scaffold(
      backgroundColor: canvasColor(context),
      appBar: AppBar(
        title: const Text(
          'Detail Pengiriman',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
        ),
        backgroundColor: surfaceColor(context),
        foregroundColor: inkColor(context),
        elevation: 0,
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '#$code',
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
                  color: inkColor(context),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: dark ? darkInfoBg : lightInfoBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  shipment.status.toUpperCase(),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: dark ? darkInfoText : lightInfoText,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: surfaceColor(context),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: borderColor(context)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _TimelineStopHeader(
                  badgeText: 'S',
                  badgeBg: dark ? darkSuccessBg : lightSuccessBg,
                  badgeColor: dark ? darkSuccessText : lightSuccessText,
                  title: shipment.destination,
                  subtitle: [
                    if (shipment.reference != null &&
                        shipment.reference!.isNotEmpty)
                      'Referensi: ${shipment.reference!}',
                  ].join(' • '),
                ),
                const SizedBox(height: 14),
                _TimelineStopHeader(
                  badgeText: 'D',
                  badgeBg: dark ? darkInfoBg : lightInfoBg,
                  badgeColor: dark ? darkInfoText : lightInfoText,
                  title: 'Dok ${shipment.dock}',
                  subtitle: optionalRack != null
                      ? 'Slot Picking: $optionalRack'
                      : 'Area Dispatch Dok',
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: surfaceColor(context),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: borderColor(context)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Rincian Barang (${workItems.length} Item)',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: inkColor(context),
                  ),
                ),
                const SizedBox(height: 10),
                for (final w in workItems)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${w.base.orderedQty} x ${w.base.name}',
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                  color: brandInk,
                                ),
                              ),
                              Text(
                                'SKU: ${w.base.sku}',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Text(
                          '${w.fulfilledQty} OK${w.damagedQty > 0 ? ' • ${w.damagedQty} Rusak' : ''}',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: w.damagedQty > 0
                                ? danger
                                : const Color(0xff166534),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _OUTBOUNDSubmitEvidencePage extends StatefulWidget {
  final OutboundShipmentModel shipment;
  final String code;
  final List<_OutboundWorkItemState> workItems;
  final String? optionalRack;
  final String initialNotes;
  final String? initialEvidence;
  final bool requiresEvidence;
  final Future<Map<String, dynamic>> Function(String notes, String? evidence)
      onSubmit;

  const _OUTBOUNDSubmitEvidencePage({
    required this.shipment,
    required this.code,
    required this.workItems,
    this.optionalRack,
    required this.initialNotes,
    this.initialEvidence,
    required this.requiresEvidence,
    required this.onSubmit,
  });

  @override
  State<_OUTBOUNDSubmitEvidencePage> createState() =>
      _OUTBOUNDSubmitEvidencePageState();
}

class _OUTBOUNDSubmitEvidencePageState
    extends State<_OUTBOUNDSubmitEvidencePage> {
  late final TextEditingController _notesCtrl;
  String? _evidence;
  bool _expandedItems = true;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _notesCtrl = TextEditingController(text: widget.initialNotes);
    _evidence = widget.initialEvidence;
  }

  @override
  void dispose() {
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _capturePhoto() async {
    final res = await QrScannerScreen.scan(
      context,
      title: 'Ambil Foto Bukti Fisik',
      hintText: 'Arahkan kamera ke barang/dokumen lalu tekan Ambil Foto',
      demoCode:
          'FOTO-OUT-${DateTime.now().millisecondsSinceEpoch.toString().substring(7)}',
    );
    if (!mounted || res == null || res.trim().isEmpty) return;
    setState(() => _evidence = res.trim());
  }

  @override
  Widget build(BuildContext context) {
    final canSubmit = !widget.requiresEvidence ||
        (_evidence != null && _evidence!.isNotEmpty);

    return Scaffold(
      backgroundColor: canvasColor(context),
      appBar: AppBar(
        title: const Text(
          'Bukti & Ajukan ke Manager',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
        ),
        backgroundColor: surfaceColor(context),
        foregroundColor: inkColor(context),
        elevation: 0,
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: surfaceColor(context),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: borderColor(context)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '#${widget.code}',
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                    color: brandTextColor(context),
                  ),
                ),
                const SizedBox(height: 10),
                _SummaryRow('Tujuan / Buyer', widget.shipment.destination),
                _SummaryRow('Dok Muat (Dispatch)', 'Dok ${widget.shipment.dock}'),
                _SummaryRow(
                  'Slot Pengambilan',
                  widget.optionalRack ?? 'Area Dispatch Dok',
                ),
                Divider(height: 20, color: borderColor(context)),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'Rincian Barang',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                    TextButton(
                      onPressed: () =>
                          setState(() => _expandedItems = !_expandedItems),
                      child: Text(
                        _expandedItems
                            ? 'Tampilkan lebih sedikit'
                            : 'Lihat semua (${widget.workItems.length})',
                        style: TextStyle(
                          fontSize: 12,
                          color: brandTextColor(context),
                        ),
                      ),
                    ),
                  ],
                ),
                if (_expandedItems)
                  for (final w in widget.workItems)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              '${w.base.orderedQty} x ${w.base.name}',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: inkColor(context),
                              ),
                            ),
                          ),
                          Text(
                            '${w.fulfilledQty} OK${w.damagedQty > 0 ? ' • ${w.damagedQty} Rusak' : ''}',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: w.damagedQty > 0
                                  ? dangerTextColor(context)
                                  : successTextColor(context),
                            ),
                          ),
                        ],
                      ),
                    ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: surfaceColor(context),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: borderColor(context)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  widget.requiresEvidence
                      ? 'Bukti Fisik / Foto Kerusakan *'
                      : 'Bukti Fisik / Foto (Opsional)',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: inkColor(context),
                  ),
                ),
                const SizedBox(height: 10),
                if (_evidence != null)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xfff0fdf4),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xff86efac)),
                    ),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.photo_camera_rounded,
                          color: Color(0xff166534),
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _evidence!,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: Color(0xff166534),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.refresh, size: 18),
                          onPressed: _capturePhoto,
                        ),
                        IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            size: 18,
                            color: danger,
                          ),
                          onPressed: () => setState(() => _evidence = null),
                        ),
                      ],
                    ),
                  )
                else
                  InkWell(
                    onTap: _capturePhoto,
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(vertical: 22),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: widget.requiresEvidence ? danger : brand,
                          width: 1.3,
                        ),
                      ),
                      child: Column(
                        children: [
                          Icon(
                            Icons.camera_alt_outlined,
                            size: 28,
                            color: widget.requiresEvidence ? danger : brand,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            widget.requiresEvidence
                                ? 'Tambah Foto (Wajib)'
                                : 'Tambah Foto (Opsional)',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: widget.requiresEvidence ? danger : brand,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                const SizedBox(height: 14),
                TextField(
                  controller: _notesCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Catatan Kondisi Segel / Lapangan',
                    hintText: 'Opsional: segel utuh, kemasan baik...',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
        decoration: BoxDecoration(
          color: surfaceColor(context),
          border: Border(top: BorderSide(color: borderColor(context))),
        ),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 48,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: canSubmit ? brand : const Color(0xffcbd5e1),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed: (!canSubmit || _submitting)
                  ? null
                  : () async {
                      setState(() => _submitting = true);
                      final res = await widget.onSubmit(
                        _notesCtrl.text,
                        _evidence,
                      );
                      if (!context.mounted) return;
                      setState(() => _submitting = false);
                      if (res['success'] == true) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text(
                              'Laporan inspeksi terkirim ke Manager untuk ACC.',
                            ),
                          ),
                        );
                        Navigator.pop(context, true);
                      } else {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              (res['message'] ?? 'Gagal mengirim laporan.')
                                  .toString(),
                            ),
                            backgroundColor: danger,
                          ),
                        );
                      }
                    },
              child: Text(
                _submitting ? 'Mengajukan...' : 'Ajukan ke Manager',
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 14,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SummaryRow extends StatelessWidget {
  final String label;
  final String value;
  const _SummaryRow(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontSize: 12, color: muted)),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: brandInk,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

Widget _buildOUTBOUNDProductThumb(String? raw) {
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



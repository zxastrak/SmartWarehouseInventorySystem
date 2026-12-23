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
  bool _submitting = false;
  late final DateTime _startedAt =
      DateTime.tryParse(widget.shipment.startedAt ?? '') ?? DateTime.now();

  bool get _isPickingBalanced => _workItems.every(
        (w) => w.fulfilledQty <= 0 || w.pickedQty == w.fulfilledQty,
      );
  int _mapRefreshSeed = 0;
  String? _focusedMapRack;
  String _selectingMapTarget = 'start';
  bool _startCleared = false;
  String? _customFinishNode;
  bool _finishCleared = false;
  final List<String> _extraStops = [];
  bool _showRecommendedOnly = false;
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
    String? tempEvidence = _evidencePhoto;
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
            Future<void> captureIssuePhoto() async {
              final res = await QrScannerScreen.scan(
                ctx,
                title: 'Ambil Foto Bukti Masalah',
                hintText:
                    'Arahkan kamera ke barang/kerusakan lalu tekan Ambil Foto',
                demoCode:
                    'FOTO-OUT-${DateTime.now().millisecondsSinceEpoch.toString().substring(7)}',
              );
              if (!ctx.mounted || res == null || res.trim().isEmpty) return;
              setModalState(() => tempEvidence = res.trim());
            }

            return Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                14,
                20,
                MediaQuery.viewInsetsOf(ctx).bottom + 20,
              ),
              child: SingleChildScrollView(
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
                  const SizedBox(height: 12),
                  Text(
                    'Foto Bukti Masalah / Kerusakan',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: inkColor(ctx),
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (tempEvidence != null)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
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
                              tempEvidence!,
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
                            onPressed: captureIssuePhoto,
                          ),
                          IconButton(
                            icon: const Icon(
                              Icons.delete_outline,
                              size: 18,
                              color: danger,
                            ),
                            onPressed: () =>
                                setModalState(() => tempEvidence = null),
                          ),
                        ],
                      ),
                    )
                  else
                    InkWell(
                      onTap: captureIssuePhoto,
                      borderRadius: BorderRadius.circular(10),
                      child: Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        decoration: BoxDecoration(
                          color: elevatedColor(ctx),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: danger.withValues(alpha: 0.6)),
                        ),
                        child: const Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              Icons.camera_alt_outlined,
                              size: 20,
                              color: danger,
                            ),
                            SizedBox(width: 8),
                            Text(
                              'Ambil Foto Bukti Kerusakan',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: danger,
                              ),
                            ),
                          ],
                        ),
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
                          _evidencePhoto = tempEvidence;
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
    final maxByStock = availableStock > 0
        ? (availableStock - item.pickedQty).clamp(0, remaining)
        : remaining;
    final maxAllowed = maxByStock;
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

    int qtyToAdd = maxAllowed;
    if (maxAllowed > 1) {
      final chosen = await _promptPickQtyForSlot(
        item,
        normalized,
        maxAllowed,
      );
      if (!mounted || chosen == null || chosen <= 0) return;
      qtyToAdd = chosen.clamp(1, maxAllowed);
    }

    setState(() {
      item.pickedSlotAllocations[normalized] =
          (item.pickedSlotAllocations[normalized] ?? 0) + qtyToAdd;
    });
  }

  Future<int?> _promptPickQtyForSlot(
    _OutboundWorkItemState item,
    String slotCode,
    int maxAllowed,
  ) async {
    final existing = item.pickedSlotAllocations[slotCode] ?? 0;
    final defaultQty = maxAllowed >= 1 ? 1 : maxAllowed;
    final ctrl = TextEditingController(text: '$defaultQty');
    final presets = <int>{
      1,
      if (maxAllowed >= 5) 5,
      if (maxAllowed >= 10) 10,
      maxAllowed,
    }.toList()
      ..sort();

    final result = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          existing > 0 ? 'Tambah Ambil dari $slotCode' : 'Ambil dari Slot $slotCode',
          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${item.base.name} · Sisa kebutuhan: $maxAllowed unit'
              '${existing > 0 ? ' (sudah diambil $existing)' : ''}',
              style: const TextStyle(fontSize: 12.5, color: brandSlate),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: presets
                  .map(
                    (p) => ActionChip(
                      label: Text(
                        p == maxAllowed ? 'Semua ($p)' : '+$p',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      onPressed: () => Navigator.pop(ctx, p),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              keyboardType: TextInputType.number,
              autofocus: true,
              decoration: InputDecoration(
                labelText: 'Jumlah diambil (1 – $maxAllowed)',
                border: const OutlineInputBorder(),
              ),
              onSubmitted: (val) {
                final parsed = int.tryParse(val.trim());
                if (parsed != null && parsed >= 1) {
                  Navigator.pop(ctx, parsed.clamp(1, maxAllowed));
                }
              },
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: brand),
            onPressed: () {
              final parsed = int.tryParse(ctrl.text.trim()) ?? defaultQty;
              Navigator.pop(ctx, parsed.clamp(1, maxAllowed));
            },
            child: const Text('Simpan'),
          ),
        ],
      ),
    );
    Future.delayed(const Duration(milliseconds: 300), ctrl.dispose);
    return result;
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
      final s = context.read<WarehouseState>();
      final availableStock = s.resolve(item.base.sku)?.quantity ?? 0;
      final otherPicked = item.pickedQty - (item.pickedSlotAllocations[slotCode] ?? 0);
      final maxByOrder = (item.fulfilledQty - otherPicked).clamp(1, item.fulfilledQty);
      final maxAllowed = availableStock > 0
          ? (availableStock - otherPicked).clamp(1, maxByOrder)
          : maxByOrder;
      setState(() => item.pickedSlotAllocations[slotCode] = result.clamp(1, maxAllowed));
    }
  }

  Future<void> _handleDirectSubmit() async {
    if (_submitting) return;
    if (!_isPickingBalanced) {
      _showPickingBalanceNotice();
      return;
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
      if (_fieldNotes.trim().isNotEmpty) _fieldNotes.trim(),
      if (pickSummary.isNotEmpty) pickSummary,
    ].join(' | ');

    final res = await _submitToManager(combinedNotes, _evidencePhoto);
    if (!mounted) return;
    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Laporan picking outbound terkirim ke Manager untuk ACC.'),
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
    bool hasMap, {
    ScrollController? scrollCtrl,
  }) {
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

    // Tambahkan titik Dok dan Pintu dari layout_objects
    final layout = s.activeWarehouseLayout;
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

    final activeStart = _startCleared ? null : _focusedMapRack;
    final activeFinish = _finishCleared ? null : (_customFinishNode ?? dockNode);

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
                label: 'Start (Rak Asal)',
                value: activeStart,
                emptyText: 'Pilih rak di bawah / Scan QR',
                icon: Icons.trip_origin_rounded,
                isSelected: _selectingMapTarget == 'start',
                onTap: () => setState(() => _selectingMapTarget = 'start'),
                onReset: () => setState(() {
                  _focusedMapRack = null;
                  _startCleared = true;
                  _mapRefreshSeed++;
                }),
                onScanQr: () async {
                  final scanned = await QrScannerScreen.scan(
                    context,
                    title: 'Scan QR Titik Start',
                    hintText: 'Pindai QR rak/slot asal',
                    demoCode: 'A1',
                  );
                  if (!mounted || scanned == null || scanned.trim().isEmpty) {
                    return;
                  }
                  setState(() {
                    _focusedMapRack = s.normalizeRackCode(scanned);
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
                          _focusedMapRack = prevFinish;
                          _startCleared = false;
                        } else {
                          _focusedMapRack = null;
                          _startCleared = true;
                        }
                        if (prevStart != null) {
                          _customFinishNode = prevStart;
                          _finishCleared = false;
                        } else {
                          _customFinishNode = null;
                          _finishCleared = true;
                        }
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
                label: 'Finish (Dok Tujuan)',
                value: activeFinish,
                emptyText: 'Pilih rak di bawah / Scan QR',
                icon: Icons.flag_outlined,
                isSelected: _selectingMapTarget == 'finish',
                onTap: () => setState(() => _selectingMapTarget = 'finish'),
                onReset: () => setState(() {
                  _customFinishNode = null;
                  _finishCleared = true;
                  _mapRefreshSeed++;
                }),
                onScanQr: () async {
                  final scanned = await QrScannerScreen.scan(
                    context,
                    title: 'Scan QR Titik Finish',
                    hintText: 'Pindai QR dok atau lokasi tujuan',
                    demoCode: dockNode,
                  );
                  if (!mounted || scanned == null || scanned.trim().isEmpty) {
                    return;
                  }
                  setState(() {
                    _customFinishNode = s.normalizeRackCode(scanned);
                    _finishCleared = false;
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

            if (_showRecommendedOnly) {
              final earliestByRack = <String, DateTime>{};
              for (final act in s.activities) {
                if (act.kind != MovementKind.stockIn &&
                    act.kind != MovementKind.putaway) {
                  continue;
                }
                for (final r in act.racks) {
                  final code = r.trim().toUpperCase();
                  if (code.isEmpty) continue;
                  final prev = earliestByRack[code];
                  if (prev == null || act.time.isBefore(prev)) {
                    earliestByRack[code] = act.time;
                  }
                }
              }
              filteredEntries.sort((a, b) {
                final tA = earliestByRack[a.key];
                final tB = earliestByRack[b.key];
                if (tA != null && tB != null) return tA.compareTo(tB);
                if (tA != null) return -1;
                if (tB != null) return 1;
                return a.key.compareTo(b.key);
              });
            }

            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Rak Asal Pengambilan (${filteredEntries.length})',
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
                      onPressed: () => setState(
                        () => _showRecommendedOnly = !_showRecommendedOnly,
                      ),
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
                                if (_selectingMapTarget == 'finish') {
                                  final isSame = activeFinish == entry.key;
                                  if (isSame) {
                                    _customFinishNode = null;
                                    _finishCleared = true;
                                  } else {
                                    _customFinishNode = entry.key;
                                    _finishCleared = false;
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
                                  _startCleared = _focusedMapRack == null;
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
                                  _showRecommendedOnly
                              ? brandSoftColor(context)
                              : elevatedColor(context),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: _focusedMapRack == entry.key ||
                                    _showRecommendedOnly
                                ? brandTextColor(context)
                                : borderColor(context),
                            width: _showRecommendedOnly ? 1.5 : 1.0,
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
    final availableStock = s.resolve(w.base.sku)?.quantity ?? 0;
    final subtitle = w.isCompleted
        ? 'Selesai • ${w.pickedQty}/${w.fulfilledQty} unit'
        : (w.subStep == 1
            ? 'A. Scan Produk (${w.barcodes.length} scan)'
            : 'B. Scan Rak Asal (${w.pickedQty}/${w.fulfilledQty} unit)');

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
                              subtitle: 'Dipesan: ${w.base.orderedQty} • Diambil: ${w.fulfilledQty}',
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
                    _OUTBOUNDWorkItemCard(
                      itemState: w,
                      productImageUrl: s.resolve(w.base.sku)?.imageUrl,
                      onAcceptedChanged: (val) => setState(() => w.fulfilledQty = val),
                      onDamagedChanged: (val) => setState(() => w.damagedQty = val),
                      onScanBarcode: () => _scanItemBarcode(w),
                      onRemoveBarcode: (bc) => setState(() => w.barcodes.remove(bc)),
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
                              badgeText: (w.fulfilledQty > 0 && w.pickedQty == w.fulfilledQty)
                                  ? '✓'
                                  : 'B',
                              badgeBg: w.subStep == 2
                                  ? brandFillColor(context)
                                  : elevatedColor(context),
                              badgeColor: w.subStep == 2 ? Colors.white : muted,
                              title: 'B. Scan Rak Asal',
                              subtitle: w.barcodes.isEmpty
                                  ? 'Scan produk (A) terlebih dahulu'
                                  : 'Stok: $availableStock → ${(availableStock - w.pickedQty).clamp(0, 999999)} • Diambil: ${w.pickedQty}/${w.fulfilledQty}',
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
                  if (w.subStep == 2 && w.barcodes.isNotEmpty && w.fulfilledQty > 0) ...[
                    const SizedBox(height: 8),
                    if (w.recommendedSlots.isNotEmpty) ...[
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: w.recommendedSlots
                            .map(
                              (slotCode) => ActionChip(
                                backgroundColor: surfaceColor(context),
                                side: BorderSide(
                                  color: isDarkMode(context)
                                      ? darkSuccessBorder
                                      : lightSuccessBorder,
                                ),
                                label: Text(
                                  'Ambil: $slotCode',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: inkColor(context),
                                  ),
                                ),
                                onPressed: () => _scanSourceSlot(
                                  w,
                                  presetSlot: slotCode,
                                ),
                              ),
                            )
                            .toList(),
                      ),
                      const SizedBox(height: 8),
                    ],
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
                              onPressed: () => _scanSourceSlot(w),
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
                                  if (w.pickedSlotAllocations.isNotEmpty) {
                                    _focusedMapRack = w.pickedSlotAllocations.keys.last;
                                    _startCleared = false;
                                    _mapRefreshSeed++;
                                  } else if (w.recommendedSlots.isNotEmpty) {
                                    _focusedMapRack = w.recommendedSlots.first;
                                    _startCleared = false;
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
                    if (w.pickedSlotAllocations.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      for (final entry in w.pickedSlotAllocations.entries)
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
                                      'Slot Asal: ${entry.key}',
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
                                    onPressed: () => setState(() => w.pickedSlotAllocations.remove(entry.key)),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      'Diambil',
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
                                      final otherPicked = w.pickedQty - entry.value;
                                      final maxByOrder = (w.fulfilledQty - otherPicked).clamp(0, w.fulfilledQty);
                                      final maxFit = availableStock > 0
                                          ? (availableStock - otherPicked).clamp(0, maxByOrder)
                                          : maxByOrder;
                                      if (maxFit <= 0) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          SnackBar(
                                            backgroundColor: danger,
                                            content: Text('Stok habis atau sisa kebutuhan unit 0.'),
                                          ),
                                        );
                                        return;
                                      }
                                      setState(() => w.pickedSlotAllocations[entry.key] = maxFit);
                                    },
                                    child: const Text(
                                      'Maks',
                                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  _QtyIconButton(
                                    icon: Icons.remove,
                                    onTap: entry.value > 1
                                        ? () => setState(() => w.pickedSlotAllocations[entry.key] = entry.value - 1)
                                        : null,
                                  ),
                                  const SizedBox(width: 6),
                                  InkWell(
                                    onTap: () => _showEditPickedSlotQtyDialog(w, entry.key, entry.value),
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
                                    onTap: (w.pickedQty < w.fulfilledQty &&
                                            (availableStock <= 0 || w.pickedQty < availableStock))
                                        ? () => setState(() => w.pickedSlotAllocations[entry.key] = entry.value + 1)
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
                  initialStartRack: _startCleared
                      ? null
                      : (_focusedMapRack ?? firstSourceSlot),
                  initialDestinationRack: _finishCleared
                      ? null
                      : (_customFinishNode ?? dockNode),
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
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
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
                              if (allDone && _allItemsScanned && _isPickingBalanced) {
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
                              if (active.fulfilledQty > 0 &&
                                  active.pickedQty != active.fulfilledQty) {
                                return FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: const Color(0xff94a3b8),
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                  onPressed: _showPickingBalanceNotice,
                                  child: Text(
                                    'Pilih Slot Asal (${active.pickedQty}/${active.fulfilledQty})',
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

class _OutboundWorkItemState {
  final OutboundShipmentItemModel base;
  int fulfilledQty;
  int damagedQty;
  List<String> barcodes;
  String notes;
  int subStep = 1;
  bool isCompleted = false;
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



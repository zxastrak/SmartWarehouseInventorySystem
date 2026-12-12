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
  bool _dockExpanded = true;
  int _currentStep = 1;
  bool _submitting = false;
  late final DateTime _startedAt = DateTime.now();

  int get _totalAllocatedToRacks =>
      _workItems.fold(0, (sum, w) => sum + w.allocatedQty);

  bool get _isPutawayBalanced => _workItems.every(
        (w) => w.acceptedQty <= 0 || w.allocatedQty == w.acceptedQty,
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
      return _InboundWorkItemState(
        base: it,
        acceptedQty: it.acceptedQty > 0 ? it.acceptedQty : it.orderedQty,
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
    final rack = scanned.trim().toUpperCase();
    setState(() {
      if (!item.rackAllocations.containsKey(rack)) {
        item.rackAllocations[rack] = remaining;
      }
    });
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
        final dark = isDarkMode(ctx);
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

  void _openDetailPage() {
    final summaryAllocs = _workItems
        .expand((w) => w.rackAllocations.entries)
        .map((e) => '${e.key} (${e.value} unit)')
        .join(', ');
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => _InboundOrderDetailPage(
          shipment: widget.shipment,
          code: widget.subCode ?? widget.shipment.inboundNumber,
          workItems: _workItems,
          optionalRack: summaryAllocs.isNotEmpty ? summaryAllocs : null,
        ),
      ),
    );
  }

  Future<void> _handleDirectSubmit() async {
    if (_submitting) return;
    if (!_isPutawayBalanced) {
      _showPutawayBalanceNotice();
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
    String? evidence,
  ) async {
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
      status: 'Inspected',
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
    bool hasMap,
  ) {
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

    // Helper: cek apakah kandidat slot berada di sebelah kiri/kanan rak referensi
    bool isAdjacentSlot(String candidate, String ref) {
      if (candidate == ref) return false;
      final cParts = candidate.split('-');
      final rParts = ref.split('-');
      if (cParts.length >= 2 && cParts.length == rParts.length) {
        // Cocokkan prefix sampai sebelum segmen bay/posisi (atau 2 segmen terakhir)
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
          if (cNum != null && rNum != null && (cNum - rNum).abs() <= 1) {
            return true;
          }
        }
      }
      // Fallback: satu rak/lorong prefix sama
      final dashIdx = ref.lastIndexOf('-');
      if (dashIdx > 0) {
        final rackPrefix = ref.substring(0, dashIdx);
        if (candidate.startsWith(rackPrefix)) return true;
      }
      return false;
    }

    // 3. Kumpulkan semua slot kosong dari master locations & layout racks
    final allCandidateSlots = <String>{};
    for (final loc in s.locations) {
      final code = (loc['location_code'] ?? '').toString().trim().toUpperCase();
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
                      'Titik Awal: Dok ${widget.shipment.dock} ($dockNode)',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                        color: inkColor(context),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      hasMap
                          ? '$whName • Ketuk rak di bawah untuk lihat rute'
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
                  'Target Rak / Slot (${filteredEntries.length})',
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
                          : 'Belum ada rak tujuan. Scan QR slot pada tahap Putaway untuk melihat rute di peta.',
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
                              'Mulai Rute ke ${entry.key}',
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
                  initialStartRack: dockNode,
                  initialDestinationRack: _focusedMapRack,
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
                              controller: scrollCtrl,
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
                              children: [
                            // Step 1: Inspeksi Fisik (Aktif)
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
                                        badgeBg: brandFillColor(context),
                                        badgeColor: Colors.white,
                                        title: 'Inspeksi Fisik',
                                        subtitle:
                                            '${_workItems.length} jenis barang • Total $_totalOrdered unit',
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

                            // Daftar Kartu Item Inspeksi
                            if (_dockExpanded) ...[
                              for (final w in _workItems) ...[
                                _InboundWorkItemCard(
                                  itemState: w,
                                  productImageUrl:
                                      (w.base.imageUrl != null &&
                                              w.base.imageUrl!.isNotEmpty)
                                          ? w.base.imageUrl
                                          : s.resolve(w.base.sku)?.imageUrl,
                                  onAcceptedChanged: (val) =>
                                      setState(() => w.acceptedQty = val),
                                  onDamagedChanged: (val) =>
                                      setState(() => w.damagedQty = val),
                                  onScanBarcode: () => _scanItemBarcode(w),
                                  onRemoveBarcode: (bc) =>
                                      setState(() => w.barcodes.remove(bc)),
                                  onShowRacks: () => _showProductRacksSheet(
                                    w,
                                    s.resolve(w.base.sku),
                                  ),
                                ),
                                const SizedBox(height: 10),
                              ],
                            ],

                            const SizedBox(height: 6),

                            // Step 2: Putaway (Scan rak & konfirmasi jumlah per rak)
                            InkWell(
                              onTap: _allItemsScanned
                                  ? () => setState(() {
                                        _currentStep = 2;
                                        _dockExpanded = false;
                                      })
                                  : _showScanRequiredNotice,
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
                                        title: 'Putaway',
                                        subtitle: _currentStep == 2
                                            ? 'Pindahkan barang ke rak tujuan'
                                            : '',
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
                                  color: elevatedColor(context),
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: borderColor(context),
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        const Icon(
                                          Icons.inventory_2_outlined,
                                          size: 20,
                                          color: brand,
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                            child: Text(
                                            '$_totalAccepted unit diterima${_totalDamaged > 0 ? ', $_totalDamaged rusak' : ''} • Dialokasikan: $_totalAllocatedToRacks/$_totalAccepted unit',
                                            style: TextStyle(
                                              fontSize: 12.5,
                                              fontWeight: FontWeight.w600,
                                              color: inkColor(context),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 10),
                                    for (final w in _workItems)
                                      if (w.acceptedQty > 0) ...[
                                        if (_workItems.length > 1)
                                          Padding(
                                            padding: const EdgeInsets.only(
                                              top: 6,
                                              bottom: 6,
                                            ),
                                            child: Row(
                                              mainAxisAlignment:
                                                  MainAxisAlignment
                                                      .spaceBetween,
                                              children: [
                                                  Expanded(
                                                    child: Text(
                                                      '${w.base.name} (${w.base.sku})',
                                                      style: TextStyle(
                                                        fontSize: 12.5,
                                                        fontWeight:
                                                            FontWeight.w700,
                                                        color: inkColor(context),
                                                      ),
                                                    ),
                                                  ),
                                                  Text(
                                                    '${w.allocatedQty}/${w.acceptedQty} unit',
                                                    style: TextStyle(
                                                      fontSize: 12,
                                                      fontWeight: FontWeight.w800,
                                                      color: w.allocatedQty ==
                                                              w.acceptedQty
                                                          ? successTextColor(context)
                                                          : dangerTextColor(context),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          SizedBox(
                                            width: double.infinity,
                                            height: 44,
                                            child: OutlinedButton.icon(
                                              style: OutlinedButton.styleFrom(
                                                foregroundColor: brandTextColor(context),
                                                backgroundColor: elevatedColor(context),
                                                side: BorderSide(
                                                  color: brandTextColor(context),
                                                ),
                                                shape: RoundedRectangleBorder(
                                                  borderRadius:
                                                      BorderRadius.circular(10),
                                                ),
                                              ),
                                            onPressed: () =>
                                                _scanStagingRack(w),
                                            icon: const Icon(
                                              Icons.qr_code_scanner,
                                              size: 18,
                                            ),
                                            label: Text(
                                              _workItems.length > 1
                                                  ? 'Scan Slot (${w.base.sku})'
                                                  : 'Scan Slot / Rak',
                                              style: const TextStyle(
                                                fontWeight: FontWeight.w700,
                                                fontSize: 13,
                                              ),
                                            ),
                                          ),
                                        ),
                                        if (w.rackAllocations.isNotEmpty) ...[
                                          const SizedBox(height: 8),
                                          for (final entry
                                              in w.rackAllocations.entries) ...[
                                            Container(
                                              margin: const EdgeInsets.only(
                                                bottom: 6,
                                              ),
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
                                                          style: TextStyle(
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
                                                        icon: Icon(
                                                          Icons.close,
                                                          size: 16,
                                                          color: mutedColor(context),
                                                        ),
                                                        onPressed: () =>
                                                            setState(
                                                          () => w
                                                              .rackAllocations
                                                              .remove(
                                                                  entry.key),
                                                        ),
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
                                                            fontWeight:
                                                                FontWeight.w600,
                                                            color: mutedColor(context),
                                                          ),
                                                        ),
                                                      ),
                                                      _QtyIconButton(
                                                        icon: Icons.remove,
                                                        size: 32,
                                                        onTap: entry.value > 1
                                                            ? () => setState(
                                                                  () {
                                                                    w.rackAllocations[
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
                                                            _showEditRackQtyDialog(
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
                                                            color: surfaceColor(context),
                                                            borderRadius:
                                                                BorderRadius
                                                                    .circular(
                                                                        8),
                                                            border: Border.all(
                                                              color:
                                                                  borderColor(context),
                                                            ),
                                                          ),
                                                          child: Text(
                                                            '${entry.value}',
                                                            style: TextStyle(
                                                              fontSize: 13,
                                                              fontWeight:
                                                                  FontWeight
                                                                      .w800,
                                                              color: inkColor(context),
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                      const SizedBox(width: 6),
                                                      _QtyIconButton(
                                                        icon: Icons.add,
                                                        size: 32,
                                                        onTap: () =>
                                                            setState(() {
                                                          w.rackAllocations[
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
                                        const SizedBox(height: 6),
                                      ],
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
                          child: (_allItemsScanned &&
                                  _currentStep == 2 &&
                                  _isPutawayBalanced)
                              ? _SlideToSubmitButton(
                                  label: 'Geser untuk Ajukan >>',
                                  submitting: _submitting,
                                  onSlideComplete: _handleDirectSubmit,
                                )
                              : FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: (_allItemsScanned &&
                                            _currentStep != 2)
                                        ? brand
                                        : const Color(0xff94a3b8),
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                  onPressed: !_allItemsScanned
                                      ? _showScanRequiredNotice
                                      : _currentStep == 2
                                          ? _showPutawayBalanceNotice
                                          : () => setState(() {
                                                _currentStep = 2;
                                                _dockExpanded = false;
                                              }),
                                  child: Text(
                                    !_allItemsScanned
                                        ? 'Scan Barang Terlebih Dahulu'
                                        : _currentStep == 2
                                            ? 'Lengkapi Alokasi Slot ($_totalAllocatedToRacks/$_totalAccepted)'
                                            : 'Lanjut ke Putaway',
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

class _SlideToSubmitButton extends StatefulWidget {
  final String label;
  final bool submitting;
  final VoidCallback onSlideComplete;

  const _SlideToSubmitButton({
    required this.label,
    required this.submitting,
    required this.onSlideComplete,
  });

  @override
  State<_SlideToSubmitButton> createState() => _SlideToSubmitButtonState();
}

class _SlideToSubmitButtonState extends State<_SlideToSubmitButton> {
  double _dragX = 0;

  @override
  void didUpdateWidget(covariant _SlideToSubmitButton oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.submitting && !widget.submitting) {
      _dragX = 0;
    }
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const double pad = 4;
        const double thumbSize = 40;
        final double maxDrag =
            (constraints.maxWidth - thumbSize - pad * 2).clamp(1.0, 1000.0);
        final double progress = (_dragX / maxDrag).clamp(0.0, 1.0);

        return Container(
          height: 48,
          decoration: BoxDecoration(
            color: brand,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Stack(
            alignment: Alignment.center,
            children: [
              if (widget.submitting)
                const Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    ),
                    SizedBox(width: 8),
                    Text(
                      'Mengirim...',
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 13.5,
                      ),
                    ),
                  ],
                )
              else
                Opacity(
                  opacity: (1.0 - progress * 0.85).clamp(0.15, 1.0),
                  child: Padding(
                    padding: const EdgeInsets.only(left: 28),
                    child: Text(
                      widget.label,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 13.5,
                      ),
                    ),
                  ),
                ),
              if (!widget.submitting)
                Positioned(
                  left: pad + _dragX,
                  child: GestureDetector(
                    onHorizontalDragUpdate: (details) {
                      setState(() {
                        _dragX = (_dragX + details.delta.dx).clamp(0.0, maxDrag);
                      });
                    },
                    onHorizontalDragEnd: (_) {
                      if (_dragX >= maxDrag * 0.85) {
                        setState(() => _dragX = maxDrag);
                        widget.onSlideComplete();
                        Future.delayed(const Duration(milliseconds: 250), () {
                          if (mounted && !widget.submitting) {
                            setState(() => _dragX = 0);
                          }
                        });
                      } else {
                        setState(() => _dragX = 0);
                      }
                    },
                    child: Container(
                      width: thumbSize,
                      height: thumbSize,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(9),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x26000000),
                            blurRadius: 4,
                            offset: Offset(0, 2),
                          ),
                        ],
                      ),
                      child: const Icon(
                        Icons.double_arrow_rounded,
                        color: brand,
                        size: 22,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        );
      },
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

class _InboundOrderDetailPage extends StatelessWidget {
  final InboundShipmentModel shipment;
  final String code;
  final List<_InboundWorkItemState> workItems;
  final String? optionalRack;

  const _InboundOrderDetailPage({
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
                  title: shipment.supplierName,
                  subtitle: [
                    if (shipment.supplierAddress != null)
                      shipment.supplierAddress!,
                    if (shipment.supplierPhone != null)
                      'Telp: ${shipment.supplierPhone}',
                  ].join(' • '),
                ),
                const SizedBox(height: 14),
                _TimelineStopHeader(
                  badgeText: 'D',
                  badgeBg: dark ? darkInfoBg : lightInfoBg,
                  badgeColor: dark ? darkInfoText : lightInfoText,
                  title: 'Dok ${shipment.dock}',
                  subtitle: optionalRack != null
                      ? 'Staging / Rak: $optionalRack'
                      : context.t('inbound.dockStagingNote'),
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
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                  color: inkColor(context),
                                ),
                              ),
                              Text(
                                'SKU: ${w.base.sku}',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: mutedColor(context),
                                ),
                              ),
                            ],
                          ),
                        ),
                        Text(
                          '${w.acceptedQty} OK${w.damagedQty > 0 ? ' • ${w.damagedQty} Rusak' : ''}',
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
        ],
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

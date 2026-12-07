import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/app_theme.dart';
import '../models/models.dart';
import '../state/warehouse_state.dart';
import '../widgets/barcode_input.dart';
import 'warehouse_map_screen.dart';

class PutawayWorkScreen extends StatefulWidget {
  final InboundShipmentModel shipment;
  final InboundShipmentItemModel? focusedItem;
  final String? subCode;

  const PutawayWorkScreen({
    super.key,
    required this.shipment,
    this.focusedItem,
    this.subCode,
  });

  @override
  State<PutawayWorkScreen> createState() => _PutawayWorkScreenState();
}

class _PutawayWorkScreenState extends State<PutawayWorkScreen> {
  bool _showCamera = false;
  String? _scannedRack;
  bool _submitting = false;

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final shipment = widget.shipment;
    final focusedItem = widget.focusedItem;
    final subCode = widget.subCode;
    final pending = shipment.items
        .where(
          (it) =>
              !((it.acceptedQty + it.damagedQty) >= it.orderedQty ||
                  it.acceptedQty > 0 ||
                  it.barcodes.isNotEmpty),
        )
        .toList();
    final target = focusedItem ??
        (pending.isNotEmpty
            ? pending.first
            : (shipment.items.isNotEmpty ? shipment.items.first : null));
    final targetProduct = target != null ? s.resolve(target.sku) : null;
    final code = subCode ?? shipment.inboundNumber;

    return PopScope(
      canPop: false,
      child: Scaffold(
      backgroundColor: const Color(0xfff0fdf4),
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: Text(
          'Kerjakan • $code',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        backgroundColor: Colors.white,
        foregroundColor: brandInk,
        elevation: 0,
      ),
      body: Stack(
        children: [
          // Latar penuh: Peta Gudang atau Kamera QR
          Positioned.fill(
            child: _showCamera
                ? Container(
                    color: Colors.black,
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 220),
                    child: BarcodeInput(
                      key: const ValueKey('putaway-driver-rack-scan'),
                      title: 'Pindai QR/Barcode Rak',
                      demoCode: targetProduct?.rack ?? 'A-01',
                      onResult: (val) => setState(() {
                        _scannedRack = val;
                        _showCamera = false;
                      }),
                    ),
                  )
                : const WarehouseMapScreen(),
          ),
          // Bottom Sheet ala ShopeeFood Driver
          DraggableScrollableSheet(
            initialChildSize: 0.42,
            minChildSize: 0.25,
            maxChildSize: 0.78,
            builder: (ctx, scrollController) => Container(
              decoration: const BoxDecoration(
                color: Color(0xfff0fdf4),
                borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
                boxShadow: [
                  BoxShadow(
                    color: Color(0x22000000),
                    blurRadius: 14,
                    offset: Offset(0, -4),
                  ),
                ],
              ),
              child: Column(
                children: [
                  const SizedBox(height: 10),
                  Container(
                    width: 42,
                    height: 4,
                    decoration: BoxDecoration(
                      color: const Color(0xffcbd5e1),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                  Expanded(
                    child: ListView(
                      controller: scrollController,
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(color: const Color(0xff86efac)),
                          ),
                          child: Text(
                            _scannedRack != null
                                ? '✓ Rak Terpindai: $_scannedRack • Siap Konfirmasi'
                                : (_showCamera
                                    ? 'Langkah 2: Arahkan Kamera ke QR Rak'
                                    : 'Langkah 1: Menuju Rak Tujuan'),
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: brand,
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xffe2e8f0)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                target?.name ?? 'Semua Barang ($code)',
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                  color: brandInk,
                                ),
                              ),
                              const SizedBox(height: 6),
                              if (target != null)
                                Text(
                                  'SKU: ${target.sku} • Target: ${target.orderedQty} ${targetProduct?.unit ?? 'Unit'}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: brandSlate,
                                  ),
                                ),
                              const SizedBox(height: 6),
                              Text(
                                'Lokasi Dok: Dok ${shipment.dock}${targetProduct?.rack != null && targetProduct!.rack.isNotEmpty ? ' → Rak ${targetProduct.rack}' : ''}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: brand,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      border: Border(top: BorderSide(color: Color(0xffe2e8f0))),
                    ),
                    child: SafeArea(
                      top: false,
                      child: Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(vertical: 14),
                                side: const BorderSide(color: brand),
                              ),
                              onPressed: () => setState(() => _showCamera = !_showCamera),
                              icon: Icon(_showCamera ? Icons.map_outlined : Icons.qr_code_scanner),
                              label: Text(_showCamera ? 'Lihat Map' : 'Scan QR Rak'),
                            ),
                          ),
                          if (_scannedRack != null) ...[
                            const SizedBox(width: 10),
                            Expanded(
                              child: FilledButton.icon(
                                style: FilledButton.styleFrom(
                                  backgroundColor: brand,
                                  padding: const EdgeInsets.symmetric(vertical: 14),
                                ),
                                onPressed: _submitting
                                    ? null
                                    : () async {
                                        setState(() => _submitting = true);
                                        final updatedItems = shipment.items.map((it) {
                                          if (target == null || it.sku == target.sku) {
                                            final qty = it.orderedQty > 0 ? it.orderedQty : 1;
                                            return InboundShipmentItemModel(
                                              id: it.id,
                                              sku: it.sku,
                                              name: it.name,
                                              orderedQty: it.orderedQty,
                                              acceptedQty: qty,
                                              damagedQty: 0,
                                              barcodes: it.barcodes,
                                            );
                                          }
                                          return it;
                                        }).toList();
                                        final res = await s.submitInboundInspection(
                                          shipmentId: shipment.id,
                                          items: updatedItems,
                                          status: 'Inspected',
                                          notes: 'Rak tujuan: $_scannedRack',
                                        );
                                        if (res['success'] == true && target != null) {
                                          final qty = target.orderedQty > 0 ? target.orderedQty : 1;
                                          s.saveMovement(
                                            sku: target.sku,
                                            quantity: qty,
                                            kind: MovementKind.putaway,
                                            rack: _scannedRack!,
                                            label: 'Putaway',
                                          );
                                          final prod = s.resolve(target.sku);
                                          if (prod?.id != null && s.token != null) {
                                            try {
                                              await s.api.updateProductLocation(
                                                token: s.token!,
                                                productId: prod!.id!,
                                                location: _scannedRack!,
                                              );
                                            } catch (_) {}
                                          }
                                        }
                                        if (!mounted) return;
                                        setState(() => _submitting = false);
                                        if (res['success'] == true) {
                                          Navigator.of(context).popUntil((r) => r.isFirst);
                                        }
                                      },
                                icon: const Icon(Icons.check),
                                label: Text(_submitting ? 'Menyimpan...' : 'Konfirmasi'),
                              ),
                            ),
                          ],
                        ],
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
    );
  }
}


class PutawayScanScreen extends StatefulWidget {
  final InboundShipmentModel shipment;
  final InboundShipmentItemModel? target;
  final String code;

  const PutawayScanScreen({
    super.key,
    required this.shipment,
    required this.target,
    required this.code,
  });

  @override
  State<PutawayScanScreen> createState() => _PutawayScanScreenState();
}

class _PutawayScanScreenState extends State<PutawayScanScreen> {
  int _step = 1; // 1 = Rak, 2 = Barang, 3 = Konfirmasi
  String? _scannedRack;
  String? _scannedItem;
  bool _submitting = false;

  @override
  Widget build(BuildContext context) {
    final target = widget.target;
    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: const Color(0xfff0fdf4),
        appBar: AppBar(
          automaticallyImplyLeading: false,
          title: Text(
            'Scan Tugas • ${widget.code}',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          backgroundColor: Colors.white,
          foregroundColor: brandInk,
          elevation: 0,
        ),
        body: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Indikator 3 Langkah: Rak -> Barang -> Konfirmasi
              Row(
                children: [
                  _StepBadge(num: '1', label: 'Rak', active: _step == 1, done: _step > 1),
                  const Expanded(child: Divider(thickness: 1.5)),
                  _StepBadge(num: '2', label: 'Barang', active: _step == 2, done: _step > 2),
                  const Expanded(child: Divider(thickness: 1.5)),
                  _StepBadge(num: '3', label: 'Konfirmasi', active: _step == 3, done: false),
                ],
              ),
              const SizedBox(height: 12),
              if (_step == 1) ...[
                BarcodeInput(
                  key: const ValueKey('putaway-step-rack'),
                  title: 'Langkah 1: Pindai QR/Barcode Rak',
                  demoCode: 'A-01',
                  onResult: (code) => setState(() {
                    _scannedRack = code;
                    _step = 2;
                  }),
                ),
              ] else if (_step == 2) ...[
                BarcodeInput(
                  key: const ValueKey('putaway-step-item'),
                  title: 'Langkah 2: Pindai Barcode Barang Fisik',
                  demoCode: target?.sku ?? 'SKU-001',
                  onResult: (code) => setState(() {
                    _scannedItem = code;
                    _step = 3;
                  }),
                ),
              ],
              const SizedBox(height: 12),
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_scannedRack != null)
                        Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xff86efac)),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Rak: $_scannedRack',
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w800,
                                  color: brandInk,
                                ),
                              ),
                              TextButton(
                                onPressed: () => setState(() {
                                  _scannedRack = null;
                                  _scannedItem = null;
                                  _step = 1;
                                }),
                                child: const Text('Ubah'),
                              ),
                            ],
                          ),
                        ),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: const Color(0xffe2e8f0)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              target?.name ?? 'Barang (${widget.code})',
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w800,
                                color: brandInk,
                              ),
                            ),
                            const SizedBox(height: 4),
                            if (target != null)
                              Text(
                                'SKU: ${target.sku} • Target: ${target.orderedQty}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: brandSlate,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            const SizedBox(height: 8),
                            Text(
                              _step == 1
                                  ? 'Pindai QR/barcode rak tujuan terlebih dahulu.'
                                  : _step == 2
                                      ? 'Rak terpilih ($_scannedRack). Sekarang pindai barcode fisik barang.'
                                      : 'Barang ($_scannedItem) siap disimpan ke Rak $_scannedRack.',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: _step == 3 ? brand : muted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              if (_step == 3) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => setState(() {
                          _scannedItem = null;
                          _step = 2;
                        }),
                        child: const Text('Scan Ulang'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      flex: 2,
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: brand,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                        ),
                        onPressed: _submitting
                            ? null
                            : () async {
                                setState(() => _submitting = true);
                                final s = context.read<WarehouseState>();
                                final updatedItems = widget.shipment.items.map((it) {
                                  if (target == null || it.sku == target.sku) {
                                    final qty = it.orderedQty > 0 ? it.orderedQty : 1;
                                    return InboundShipmentItemModel(
                                      id: it.id,
                                      sku: it.sku,
                                      name: it.name,
                                      orderedQty: it.orderedQty,
                                      acceptedQty: qty,
                                      damagedQty: 0,
                                      barcodes: [
                                        ...it.barcodes,
                                        if (_scannedItem != null && _scannedItem!.isNotEmpty)
                                          _scannedItem!,
                                      ],
                                    );
                                  }
                                  return it;
                                }).toList();

                                final res = await s.submitInboundInspection(
                                  shipmentId: widget.shipment.id,
                                  items: updatedItems,
                                  status: 'Inspected',
                                  notes: 'Rak tujuan: ${_scannedRack ?? '-'}',
                                );
                                if (res['success'] == true &&
                                    target != null &&
                                    _scannedRack != null &&
                                    _scannedRack!.isNotEmpty) {
                                  final qty =
                                      target.orderedQty > 0 ? target.orderedQty : 1;
                                  s.saveMovement(
                                    sku: target.sku,
                                    quantity: qty,
                                    kind: MovementKind.putaway,
                                    rack: _scannedRack!,
                                    label: 'Putaway',
                                  );
                                  final prod = s.resolve(target.sku);
                                  if (prod?.id != null && s.token != null) {
                                    try {
                                      await s.api.updateProductLocation(
                                        token: s.token!,
                                        productId: prod!.id!,
                                        location: _scannedRack!,
                                      );
                                    } catch (_) {}
                                  }
                                }
                                if (!mounted) return;
                                setState(() => _submitting = false);
                                if (res['success'] == true) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text('Inspeksi terkirim. Menunggu ACC Manager.'),
                                    ),
                                  );
                                  Navigator.of(context).popUntil((route) => route.isFirst);
                                } else {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        (res['message'] ?? 'Gagal mengirim inspeksi.').toString(),
                                      ),
                                    ),
                                  );
                                }
                              },
                        icon: _submitting
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(Icons.check),
                        label: Text(_submitting ? 'Mengirim...' : 'Konfirmasi & Simpan'),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _StepBadge extends StatelessWidget {
  final String num;
  final String label;
  final bool active;
  final bool done;

  const _StepBadge({
    required this.num,
    required this.label,
    required this.active,
    required this.done,
  });

  @override
  Widget build(BuildContext context) {
    final color = (active || done) ? brand : muted;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        CircleAvatar(
          radius: 12,
          backgroundColor: (active || done) ? brand : const Color(0xffe2e8f0),
          child: done
              ? const Icon(Icons.check, size: 14, color: Colors.white)
              : Text(
                  num,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: active ? Colors.white : brandSlate,
                  ),
                ),
        ),
        const SizedBox(width: 5),
        Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: color,
          ),
        ),
      ],
    );
  }
}

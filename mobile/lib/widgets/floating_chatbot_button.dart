import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/app_route_observer.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';
import '../services/api_service.dart';
import '../state/warehouse_state.dart';

/// Tombol AI Chatbot mengambang yang menempel di tepi kiri/kanan layar
/// sebagai setengah lingkaran, mengembang menjadi lingkaran utuh saat diketuk,
/// dan membuka percakapan AI Chatbot pada ketukan kedua.
class FloatingChatbotButton extends StatefulWidget {
  const FloatingChatbotButton({super.key});

  @override
  State<FloatingChatbotButton> createState() => _FloatingChatbotButtonState();
}

class _FloatingChatbotButtonState extends State<FloatingChatbotButton> {
  bool _isRightSide = true;
  bool _isExpanded = false;
  bool _isDragging = false;
  double _top = 260;
  double? _left;
  Timer? _collapseTimer;

  static const double _size = 52;

  @override
  void dispose() {
    _collapseTimer?.cancel();
    super.dispose();
  }

  void _scheduleAutoCollapse() {
    _collapseTimer?.cancel();
    _collapseTimer = Timer(const Duration(seconds: 2), () {
      if (mounted && !_isDragging) {
        setState(() => _isExpanded = false);
      }
    });
  }

  void _handleTap() {
    if (!_isExpanded) {
      setState(() => _isExpanded = true);
      _scheduleAutoCollapse();
      return;
    }
    _collapseTimer?.cancel();
    _openChatSheet();
    _scheduleAutoCollapse();
  }

  void _openChatSheet() {
    final navContext = appNavigatorKey.currentContext;
    if (navContext == null) return;
    const maxChatCache = 20;
    final controller = TextEditingController();
    final apiService = ApiService();
    bool isLoading = false;
    final messages = <({bool isUser, String text})>[
      (
        isUser: false,
        text: navContext.read<AppI18n>().t('chatbot.greeting'),
      ),
    ];

    void trimToMaxCache() {
      // Index 0 adalah pesan sapaan awal; simpan maksimal 20 pesan percakapan
      while (messages.length > maxChatCache + 1) {
        messages.removeAt(1);
      }
    }

    showModalBottomSheet<void>(
      context: navContext,
      isScrollControlled: true,
      backgroundColor: surfaceColor(navContext),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          Future<void> send() async {
            final text = controller.text.trim();
            if (text.isEmpty || isLoading) return;
            controller.clear();

            final historyItems = messages.skip(1).toList();
            final recentHistory = historyItems.length > maxChatCache
                ? historyItems.sublist(historyItems.length - maxChatCache)
                : historyItems;
            final historyPayload = recentHistory
                .map((m) => {
                      'role': m.isUser ? 'user' : 'model',
                      'text': m.text,
                    })
                .toList();

            setModalState(() {
              messages.add((isUser: true, text: text));
              trimToMaxCache();
              isLoading = true;
            });

            String reply = '';
            final token = navContext.read<WarehouseState>().token;
            if (token != null && token.isNotEmpty) {
              final res = await apiService.sendAiChatMessage(
                token: token,
                message: text,
                history: historyPayload,
              );
              if (res['success'] == true &&
                  (res['reply'] as String).trim().isNotEmpty) {
                reply = (res['reply'] as String).trim();
              }
            }

            if (reply.isEmpty) {
              reply = _answerFromKnowledgeBase(text);
            }

            if (ctx.mounted) {
              setModalState(() {
                messages.add((isUser: false, text: reply));
                trimToMaxCache();
                isLoading = false;
              });
            }
          }

          return Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.of(ctx).viewInsets.bottom,
            ),
            child: SizedBox(
              height: MediaQuery.of(ctx).size.height * 0.62,
              child: Column(
                children: [
                  const SizedBox(height: 12),
                  Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: borderColor(ctx),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 14, 16, 10),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: brandSoftColor(ctx),
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.smart_toy_rounded,
                            color: brandTextColor(ctx),
                            size: 20,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            navContext.read<AppI18n>().t('chatbot.title'),
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w800,
                              color: inkColor(ctx),
                            ),
                          ),
                        ),
                        IconButton(
                          icon: Icon(Icons.close_rounded, color: slateColor(ctx)),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 1, color: borderColor(ctx)),
                  Expanded(
                    child: ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: messages.length,
                      itemBuilder: (_, i) {
                        final m = messages[i];
                        return Align(
                          alignment: m.isUser
                              ? Alignment.centerRight
                              : Alignment.centerLeft,
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 10,
                            ),
                            constraints: const BoxConstraints(maxWidth: 280),
                            decoration: BoxDecoration(
                              color: m.isUser
                                  ? brandFillColor(ctx)
                                  : elevatedColor(ctx),
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: Text(
                              m.text,
                              style: TextStyle(
                                fontSize: 13,
                                color: m.isUser ? Colors.white : inkColor(ctx),
                                height: 1.35,
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      16,
                      8,
                      16,
                      14 + MediaQuery.of(ctx).padding.bottom,
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: controller,
                            style: TextStyle(color: inkColor(ctx), fontSize: 13.5),
                            textInputAction: TextInputAction.send,
                            onSubmitted: (_) => send(),
                            decoration: InputDecoration(
                              hintText: navContext.read<AppI18n>().t('chatbot.inputHint'),
                              hintStyle: TextStyle(color: mutedColor(ctx), fontSize: 13.5),
                              filled: true,
                              fillColor: elevatedColor(ctx),
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 10,
                              ),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(24),
                                borderSide: BorderSide(color: controlBorderColor(ctx)),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(24),
                                borderSide: BorderSide(color: controlBorderColor(ctx)),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(24),
                                borderSide: BorderSide(
                                  color: brandTextColor(ctx),
                                  width: 1.6,
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton.filled(
                          onPressed: send,
                          style: IconButton.styleFrom(
                            backgroundColor: brandFillColor(ctx),
                            foregroundColor: Colors.white,
                          ),
                          icon: const Icon(Icons.send_rounded, size: 18),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    ).whenComplete(() {
      messages.clear();
      controller.dispose();
      if (mounted) setState(() => _isExpanded = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final topPadding = MediaQuery.of(context).padding.top + 70;
    final bottomLimit = size.height - 150;
    final clampedTop = _top.clamp(topPadding, bottomLimit);

    final double width = (_isExpanded || _isDragging) ? _size : 44.0;
    final double edgeOffset = _isExpanded ? 12 : 0;
    final double? leftPos = _isDragging
        ? _left
        : (_isRightSide ? null : edgeOffset);
    final double? rightPos = _isDragging
        ? null
        : (_isRightSide ? edgeOffset : null);

    return AnimatedPositioned(
      duration: Duration(milliseconds: _isDragging ? 0 : 240),
      curve: Curves.easeOutCubic,
      top: clampedTop,
      left: leftPos,
      right: rightPos,
      child: Semantics(
        button: true,
        label: 'Asisten AI SUSUNO',
        child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: _handleTap,
        onPanStart: (_) {
          _collapseTimer?.cancel();
          setState(() {
            _isDragging = true;
            _isExpanded = true;
            _left ??= _isRightSide ? size.width - _size - edgeOffset : edgeOffset;
          });
        },
        onPanUpdate: (details) {
          setState(() {
            _top = (_top + details.delta.dy).clamp(topPadding, bottomLimit);
            _left = ((_left ?? 0) + details.delta.dx)
                .clamp(0.0, size.width - _size);
          });
        },
        onPanEnd: (_) {
          final centerX = (_left ?? 0) + _size / 2;
          setState(() {
            _isRightSide = centerX >= size.width / 2;
            _isDragging = false;
            _isExpanded = true;
            _left = null;
          });
          _scheduleAutoCollapse();
        },
        child: Padding(
          padding: EdgeInsets.only(
            left: (!_isExpanded && !_isDragging && _isRightSide) ? 14 : 0,
            right: (!_isExpanded && !_isDragging && !_isRightSide) ? 14 : 0,
          ),
          child: AnimatedOpacity(
            duration: const Duration(milliseconds: 200),
            opacity: (_isExpanded || _isDragging) ? 1.0 : 0.60,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 220),
              curve: Curves.easeOutCubic,
              width: (_isExpanded || _isDragging) ? width : 26,
              height: _size,
              clipBehavior: Clip.hardEdge,
              decoration: BoxDecoration(
                color: isDarkMode(context) ? darkBrand : mint,
                borderRadius: (_isExpanded || _isDragging)
                    ? BorderRadius.circular(_size / 2)
                    : (_isRightSide
                        ? const BorderRadius.horizontal(left: Radius.circular(_size / 2))
                        : const BorderRadius.horizontal(right: Radius.circular(_size / 2))),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x28000000),
                    blurRadius: 10,
                    offset: Offset(0, 3),
                  ),
                ],
              ),
              child: Center(
                child: Transform.translate(
                  offset: Offset(
                    (!_isExpanded && !_isDragging)
                        ? (_isRightSide ? 7.0 : -7.0)
                        : 0.0,
                    0.0,
                  ),
                  child: Icon(
                    Icons.smart_toy_rounded,
                    color: Colors.white,
                    size: (_isExpanded || _isDragging) ? 24 : 20,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    );
  }
}


String _answerFromKnowledgeBase(String query) {
  final q = query.toLowerCase();
  const entries = <({List<String> keys, String answer})>[
    (
      keys: ['inbound', 'terima', 'penerimaan', 'datang', 'inspeksi', 'inspect'],
      answer:
          'Alur Inbound & Inspeksi:\n'
          '1. Manajer menandai armada Arrived di Web.\n'
          '2. Tugas otomatis muncul di Home/Shift Hub staf.\n'
          '3. Buka detail tugas → Rincian Produk.\n'
          '4. Buka Scanner, pindai barcode fisik barang, lalu isi jumlah Diterima & Rusak.\n'
          '5. Simpan laporan agar diperiksa & di-ACC Manajer (barang baru masuk stok setelah di-ACC).',
    ),
    (
      keys: ['putaway', 'tata', 'penataan', 'simpan rak'],
      answer:
          'Alur Putaway (Penataan ke Rak):\n'
          '1. Pilih tugas Putaway.\n'
          '2. Langkah 1: Pindai QR/barcode rak tujuan.\n'
          '3. Langkah 2: Pindai barcode barang (kamera tetap di atas, info bisa di-scroll).\n'
          '4. Langkah 3: Konfirmasi Putaway & Simpan.',
    ),
    (
      keys: ['outbound', 'dispatch', 'kirim', 'buyer', 'keluar'],
      answer:
          'Alur Outbound / Dispatch:\n'
          '1. Pilih tugas Outbound untuk pengiriman ke Buyer.\n'
          '2. Ambil barang dari rak sesuai jumlah pesanan.\n'
          '3. Pindai barcode barang lewat Scanner untuk verifikasi SKU.\n'
          '4. Tekan Konfirmasi Dispatch & Simpan.',
    ),
    (
      keys: ['scan', 'scanner', 'kamera', 'barcode', 'manual', 'flash'],
      answer:
          'Tips Scanner:\n'
          '• Kamera selalu berada di bagian atas layar; info rak & produk di bawahnya bisa di-scroll.\n'
          '• Gunakan "Manual Kode" jika barcode rusak/tidak terbaca.\n'
          '• Gunakan tombol "Flash" di pojok kanan atas kamera jika gudang redup.',
    ),
    (
      keys: ['sku', 'kode'],
      answer:
          'SKU (Stock Keeping Unit) adalah kode unik untuk mengidentifikasi setiap jenis produk di gudang (contoh: BRSMY3).',
    ),
    (
      keys: ['po', 'purchase order'],
      answer:
          'PO (Purchase Order) adalah dokumen pesanan pembelian barang dari perusahaan ke Supplier.',
    ),
    (
      keys: ['dok', 'dock'],
      answer:
          'Dok (Dock) adalah area pintu bongkar/muat barang tempat armada/truk berhenti.',
    ),
    (
      keys: ['acc', 'setuju', 'manajer', 'manager'],
      answer:
          'ACC Manager adalah persetujuan akhir Manajer setelah memeriksa laporan inspeksi staf. Barang baru resmi masuk ke stok inventaris setelah di-ACC.',
    ),
    (
      keys: ['rak', 'slot', 'kompartemen', 'kapasitas'],
      answer:
          'Rak & Slot adalah lokasi penyimpanan fisik barang di gudang (misalnya A-01). Satu slot yang sudah terisi barang dihitung penuh.',
    ),
    (
      keys: ['rusak', 'selisih', 'damaged', 'mismatch'],
      answer:
          'Selisih / Rusak terjadi jika jumlah fisik barang yang datang tidak sesuai pesanan atau ada unit yang cacat saat inspeksi.',
    ),
  ];

  for (final e in entries) {
    if (e.keys.any((k) => q.contains(k))) {
      return e.answer;
    }
  }

  return 'Saya bisa membantu menjelaskan alur kerja & istilah gudang. '
      'Coba tanyakan tentang: Inbound, Putaway, Outbound, Scanner, SKU, PO, Dok, ACC Manager, atau Rak/Slot.';
}

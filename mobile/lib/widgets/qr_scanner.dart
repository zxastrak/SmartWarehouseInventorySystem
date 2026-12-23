import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'camera_lifecycle.dart';

/// Format barcode standar industri gudang SUSUNO:
/// Mendukung 1D Barcode (Code 128, Code 39, EAN-13) dan 2D Barcode (QR Code, DataMatrix).
/// Mendukung 1D Barcode (Code 128, Code 39, Code 93, EAN-13, EAN-8, UPC-A, UPC-E)
/// dan 2D Barcode (QR Code, DataMatrix, Aztec, PDF417).
const List<BarcodeFormat> defaultWarehouseFormats = [
  BarcodeFormat.qrCode,
  BarcodeFormat.code128,
  BarcodeFormat.code39,
  BarcodeFormat.code93,
  BarcodeFormat.ean13,
  BarcodeFormat.ean8,
  BarcodeFormat.upcA,
  BarcodeFormat.upcE,
  BarcodeFormat.dataMatrix,
  BarcodeFormat.aztec,
  BarcodeFormat.pdf417,
];

/// Modul Barcode & QR Scanner Mandiri (Self-Contained Scanner Module)
///
/// Modul ini menyediakan:
/// 1. [QrScannerScreen] - Halaman penuh untuk memindai via `QrScannerScreen.scan(context)`.
/// 2. [QrScannerView]   - Widget scanner yang dapat disematkan ke dalam container/dialog mana pun.
class QrScannerScreen extends StatefulWidget {
  final String title;
  final String hintText;
  final String? demoCode;
  final List<BarcodeFormat> formats;
  final bool capturePhoto;

  const QrScannerScreen({
    super.key,
    this.title = 'Scan Barcode / QR',
    this.hintText = 'Arahkan kamera ke Barcode atau QR Code',
    this.demoCode,
    this.formats = defaultWarehouseFormats,
    this.capturePhoto = false,
  });

  /// Helper statis untuk membuka scanner dan langsung mendapatkan teks yang dipindai.
  static Future<String?> scan(
    BuildContext context, {
    String title = 'Scan Barcode / QR',
    String hintText = 'Arahkan kamera ke Barcode atau QR Code',
    String? demoCode,
    List<BarcodeFormat> formats = defaultWarehouseFormats,
    bool capturePhoto = false,
  }) {
    return Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder:
            (_) => QrScannerScreen(
              title: title,
              hintText: hintText,
              demoCode: demoCode,
              formats: formats,
              capturePhoto: capturePhoto,
            ),
      ),
    );
  }

  /// Helper statis untuk memindai beberapa QR/Barcode sekaligus dalam satu sesi.
  static Future<List<String>?> scanMultiple(
    BuildContext context, {
    String title = 'Multi-Scan QR / Barcode',
    String hintText = 'Pindai beberapa QR secara beruntun, lalu tekan Selesai',
    String? demoCode,
    List<BarcodeFormat> formats = defaultWarehouseFormats,
  }) {
    return Navigator.of(context).push<List<String>>(
      MaterialPageRoute(
        builder:
            (_) => _MultiQrScannerScreen(
              title: title,
              hintText: hintText,
              demoCode: demoCode,
              formats: formats,
            ),
      ),
    );
  }

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final GlobalKey<QrScannerViewState> _scannerKey =
      GlobalKey<QrScannerViewState>();
  bool _multiMode = false;
  final List<String> _multiCodes = [];

  void resetScan() => _scannerKey.currentState?.resetScan();

  Future<void> _handleClose() async {
    await _scannerKey.currentState?.stopCamera();
    if (mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _handleMultiDone() async {
    await _scannerKey.currentState?.stopCamera();
    if (mounted) {
      Navigator.of(context).pop(_multiCodes.join(','));
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: true,
      onPopInvokedWithResult: (didPop, result) {
        _scannerKey.currentState?.stopCamera();
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        extendBodyBehindAppBar: true,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          foregroundColor: Colors.white,
          elevation: 0,
          leading: IconButton(
            tooltip: 'Tutup Kamera',
            icon: const Icon(
              Icons.close_rounded,
              size: 28,
              color: Colors.white,
            ),
            onPressed: _handleClose,
          ),
          title: Text(
            widget.title,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: Colors.white,
            ),
          ),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: FilledButton(
                style: FilledButton.styleFrom(
                  minimumSize: const Size(56, 36),
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  elevation: 0,
                  backgroundColor: _multiMode
                      ? const Color(0xff25705e)
                      : Colors.black.withValues(alpha: 0.35),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                    side: BorderSide(
                      color: _multiMode
                          ? const Color(0xff25705e)
                          : Colors.white54,
                    ),
                  ),
                ),
                onPressed: () {
                  setState(() {
                    _multiMode = !_multiMode;
                    if (!_multiMode) {
                      _multiCodes.clear();
                    }
                  });
                },
                child: const Text(
                  'Multi',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ),
          ],
        ),
        body: Stack(
          children: [
            QrScannerView(
              key: _scannerKey,
              hintText: widget.hintText,
              demoCode: widget.demoCode,
              formats: widget.formats,
              capturePhoto: widget.capturePhoto,
              bottomPanel: _multiMode
                  ? _MultiScanBottomPanel(
                      codes: _multiCodes,
                      onRemoveAt: (i) => setState(() => _multiCodes.removeAt(i)),
                      onDone: _handleMultiDone,
                    )
                  : null,
              onScanned: (value) async {
                if (_multiMode) {
                  final clean = value.trim().toUpperCase();
                  if (clean.isNotEmpty) {
                    setState(() {
                      if (!_multiCodes.contains(clean)) {
                        _multiCodes.add(clean);
                      }
                    });
                  }
                  Future.delayed(const Duration(milliseconds: 700), () {
                    if (mounted) _scannerKey.currentState?.resetScan();
                  });
                  return;
                }
                await _scannerKey.currentState?.stopCamera();
                if (context.mounted) {
                  Navigator.of(context).pop(value);
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _MultiQrScannerScreen extends StatefulWidget {
  final String title;
  final String hintText;
  final String? demoCode;
  final List<BarcodeFormat> formats;

  const _MultiQrScannerScreen({
    required this.title,
    required this.hintText,
    this.demoCode,
    this.formats = defaultWarehouseFormats,
  });

  @override
  State<_MultiQrScannerScreen> createState() => _MultiQrScannerScreenState();
}

class _MultiQrScannerScreenState extends State<_MultiQrScannerScreen> {
  final GlobalKey<QrScannerViewState> _scannerKey =
      GlobalKey<QrScannerViewState>();
  final List<String> _scannedCodes = [];

  Future<void> _handleDone() async {
    await _scannerKey.currentState?.stopCamera();
    if (mounted) {
      Navigator.of(context).pop(List<String>.from(_scannedCodes));
    }
  }

  Future<void> _handleClose() async {
    await _scannerKey.currentState?.stopCamera();
    if (mounted) {
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: true,
      onPopInvokedWithResult: (didPop, result) {
        _scannerKey.currentState?.stopCamera();
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        extendBodyBehindAppBar: true,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          foregroundColor: Colors.white,
          elevation: 0,
          leading: IconButton(
            tooltip: 'Tutup Kamera',
            icon: const Icon(Icons.close_rounded, size: 28, color: Colors.white),
            onPressed: _handleClose,
          ),
          title: Text(
            widget.title,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: Colors.white,
            ),
          ),
        ),
        body: Stack(
          children: [
            QrScannerView(
              key: _scannerKey,
              hintText: widget.hintText,
              demoCode: widget.demoCode,
              formats: widget.formats,
              bottomPanel: _MultiScanBottomPanel(
                codes: _scannedCodes,
                onRemoveAt: (i) => setState(() => _scannedCodes.removeAt(i)),
                onDone: _handleDone,
              ),
              onScanned: (value) {
                final clean = value.trim().toUpperCase();
                if (clean.isNotEmpty) {
                  setState(() {
                    if (!_scannedCodes.contains(clean)) {
                      _scannedCodes.add(clean);
                    }
                  });
                }
                Future.delayed(const Duration(milliseconds: 700), () {
                  if (mounted) _scannerKey.currentState?.resetScan();
                });
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// Widget modular Barcode & QR Scanner yang dapat disematkan di mana saja.
class QrScannerView extends StatefulWidget {
  final ValueChanged<String> onScanned;
  final String hintText;
  final String? demoCode;
  final List<BarcodeFormat> formats;
  final double scanWindowSize;
  final Color cornerColor;
  final Color scanLineColor;
  final bool showControls;
  final bool capturePhoto;
  final Widget? bottomPanel;

  const QrScannerView({
    super.key,
    required this.onScanned,
    this.hintText = 'Arahkan kamera ke Barcode atau QR Code',
    this.demoCode,
    this.formats = defaultWarehouseFormats,
    this.scanWindowSize = 250.0,
    this.cornerColor = const Color(0xff22c55e),
    this.scanLineColor = const Color(0xff4ade80),
    this.showControls = true,
    this.capturePhoto = false,
    this.bottomPanel,
  });

  @override
  State<QrScannerView> createState() => QrScannerViewState();
}

class QrScannerViewState extends State<QrScannerView>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver, RouteAware {
  late final MobileScannerController _controller;
  late final CameraLifecycleGuard _guard;
  late final AnimationController _animController;
  late final Animation<double> _animPosition;
  bool _isDispatched = false;
  bool _torchEnabled = false;
  bool _isFlashing = false;
  Uint8List? _latestFrameBytes;
  final GlobalKey _previewBoundaryKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);

    _controller = MobileScannerController(
      autoStart: false,
      formats: widget.capturePhoto ? const [] : widget.formats,
      returnImage: widget.capturePhoto,
      detectionSpeed: widget.capturePhoto
          ? DetectionSpeed.unrestricted
          : DetectionSpeed.noDuplicates,
      facing: CameraFacing.back,
    );
    _guard = CameraLifecycleGuard(controller: _controller, routeAware: this);

    _animController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2200),
    )..repeat(reverse: true);

    _animPosition = Tween<double>(begin: 0.0, end: 1.0).animate(
      CurvedAnimation(parent: _animController, curve: Curves.easeInOut),
    );
  }

  /// Membuka kembali sensor pemindaian agar siap membaca barcode berikutnya
  void resetScan() {
    if (mounted) {
      setState(() {
        _isDispatched = false;
      });
    } else {
      _isDispatched = false;
    }
    _guard.setPaused(false);
  }

  Future<void> stopCamera() async {
    try {
      if (_torchEnabled) {
        await _controller.toggleTorch();
        _torchEnabled = false;
      }
    } catch (_) {}
    await _guard.stopNow();
  }

  Future<void> toggleTorch() async {
    await _controller.toggleTorch();
    if (mounted) {
      setState(() {
        _torchEnabled = !_torchEnabled;
      });
    }
  }

  Future<void> switchCamera() async {
    await _controller.switchCamera();
  }

  Future<void> _takePhotoSnapshot() async {
    if (_isDispatched) return;
    HapticFeedback.heavyImpact().ignore();
    setState(() {
      _isFlashing = true;
    });
    Future.delayed(const Duration(milliseconds: 160), () {
      if (mounted) {
        setState(() {
          _isFlashing = false;
        });
      }
    });

    if (widget.capturePhoto) {
      if (_latestFrameBytes != null) {
        widget.onScanned(
          'data:image/jpeg;base64,${base64Encode(_latestFrameBytes!)}',
        );
        return;
      }
      try {
        final boundary = _previewBoundaryKey.currentContext?.findRenderObject()
            as RenderRepaintBoundary?;
        if (boundary != null) {
          final image = await boundary.toImage(pixelRatio: 1.5);
          final byteData =
              await image.toByteData(format: ui.ImageByteFormat.png);
          if (byteData != null) {
            final pngBytes = byteData.buffer.asUint8List();
            widget.onScanned(
              'data:image/png;base64,${base64Encode(pngBytes)}',
            );
            return;
          }
        }
      } catch (_) {}
    }
    final photoId = 'FOTO-${DateTime.now().millisecondsSinceEpoch}';
    widget.onScanned(photoId);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _guard.attachContext(context);
  }

  @override
  void didPushNext() {
    _guard.onRouteCovered();
  }

  @override
  void didPopNext() {
    _guard.onRouteUncovered();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _guard.onAppLifecycleState(state);
  }

  @override
  void deactivate() {
    _guard.onDeactivate();
    super.deactivate();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _animController.dispose();
    _guard.dispose();
    super.dispose();
  }

  void _handleDetect(BarcodeCapture capture) {
    if (capture.image != null) {
      _latestFrameBytes = capture.image;
    }
    if (widget.capturePhoto || _isDispatched) return;

    for (final barcode in capture.barcodes) {
      final value = barcode.rawValue;
      if (value != null && value.trim().isNotEmpty) {
        _isDispatched = true;
        _guard.setPaused(true);
        HapticFeedback.mediumImpact().ignore();
        widget.onScanned(value.trim());
        break;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final minDim = math.min(constraints.maxWidth, constraints.maxHeight);
        final boxSize = (minDim * 0.65).clamp(190.0, 320.0);

        return Stack(
          alignment: Alignment.center,
          children: [
            // Kamera Feed
            Positioned.fill(
              child: RepaintBoundary(
                key: _previewBoundaryKey,
                child: MobileScanner(
                  controller: _controller,
                  fit: BoxFit.cover,
                  onDetect: _handleDetect,
                errorBuilder: (context, error) {
                  return Container(
                    color: const Color(0xff090d16),
                    padding: const EdgeInsets.all(24),
                    child: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.videocam_off_outlined,
                            color: Colors.white54,
                            size: 48,
                          ),
                          const SizedBox(height: 12),
                          const Text(
                            'Kamera Tidak Tersedia',
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            error.errorDetails?.message ??
                                'Pastikan izin kamera telah diberikan pada perangkat Anda.',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 13,
                            ),
                          ),
                          const SizedBox(height: 16),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: widget.cornerColor,
                              foregroundColor: Colors.black,
                            ),
                            onPressed: _guard.retryStart,
                            icon: const Icon(Icons.refresh, size: 18),
                            label: const Text('Coba Lagi'),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
              ),
            ),

            // Semi-transparan cutout overlay di luar kotak pemindaian (Presisi Tengah Layar)
            Positioned.fill(
              child: CustomPaint(
                painter: _CutoutOverlayPainter(
                  cutoutSize: boxSize,
                  overlayColor: Colors.black.withValues(alpha: 0.55),
                ),
              ),
            ),

            // Bingkai & Laser Pemindaian Tepat di Tengah (Center Aligned)
            Center(
              child: SizedBox(
                width: boxSize,
                height: boxSize,
                child: Stack(
                  children: [
                    // Sudut bingkai QR (Corner Reticles)
                    Positioned.fill(
                      child: CustomPaint(
                        painter: _QrCornerPainter(
                          color: widget.cornerColor,
                          cornerLength: 26,
                          strokeWidth: 4,
                        ),
                      ),
                    ),

                    // Garis Laser Animasi
                    Positioned.fill(
                      child: AnimatedBuilder(
                        animation: _animPosition,
                        builder: (context, child) {
                          return Align(
                            alignment: Alignment(
                              0,
                              -1.0 + (_animPosition.value * 2.0),
                            ),
                            child: Container(
                              height: 2.5,
                              margin: const EdgeInsets.symmetric(
                                horizontal: 12,
                              ),
                              decoration: BoxDecoration(
                                color: widget.scanLineColor,
                                borderRadius: BorderRadius.circular(2),
                                boxShadow: [
                                  BoxShadow(
                                    color: widget.scanLineColor.withValues(
                                      alpha: 0.8,
                                    ),
                                    blurRadius: 10,
                                    spreadRadius: 2,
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

            // Petunjuk Teks di Bawah Kotak Scanner
            Positioned(
              top: (constraints.maxHeight / 2) + (boxSize / 2) + 20,
              left: 24,
              right: 24,
              child: Center(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.65),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: Colors.white12),
                  ),
                  child: Text(
                    widget.hintText,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      letterSpacing: 0.3,
                    ),
                  ),
                ),
              ),
            ),

            // Shutter Flash Effect
            if (_isFlashing)
              Positioned.fill(
                child: IgnorePointer(
                  child: Container(color: Colors.white.withValues(alpha: 0.85)),
                ),
              ),

            // Bar Kontrol Bawah (Flashlight, Tombol Shutter Ambil Foto & Panel Multi-Scan)
            if (widget.showControls || widget.bottomPanel != null)
              Positioned(
                bottom: widget.bottomPanel != null ? 16 : 32,
                left: 12,
                right: 12,
                child: SafeArea(
                  top: false,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (widget.showControls) ...[
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            _RoundControlButton(
                              icon: _torchEnabled
                                  ? Icons.flash_on
                                  : Icons.flash_off,
                              isActive: _torchEnabled,
                              label: 'Flash',
                              onTap: toggleTorch,
                            ),
                            _ShutterCaptureButton(onTap: _takePhotoSnapshot),
                            const SizedBox(width: 56),
                          ],
                        ),
                        if (widget.bottomPanel != null)
                          const SizedBox(height: 12),
                      ],
                      if (widget.bottomPanel != null) widget.bottomPanel!,
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

/// Tombol shutter melingkar besar untuk mengambil foto / bukti visual
class _ShutterCaptureButton extends StatelessWidget {
  final VoidCallback onTap;
  const _ShutterCaptureButton({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 72,
            height: 72,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 4),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x66000000),
                  blurRadius: 10,
                  offset: Offset(0, 2),
                ),
              ],
            ),
            child: Container(
              decoration: const BoxDecoration(
                color: Colors.white,
                shape: BoxShape.circle,
              ),
              child: const Center(
                child: Icon(
                  Icons.camera_alt_rounded,
                  size: 26,
                  color: Color(0xff1f2937),
                ),
              ),
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Ambil Foto',
            style: TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.2,
              shadows: [Shadow(color: Colors.black87, blurRadius: 4)],
            ),
          ),
        ],
      ),
    );
  }
}

/// Tombol bulat untuk kontrol senter dan kamera
class _RoundControlButton extends StatelessWidget {
  final IconData icon;
  final bool isActive;
  final String label;
  final VoidCallback onTap;

  const _RoundControlButton({
    required this.icon,
    required this.isActive,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(30),
          child: Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              color:
                  isActive ? Colors.white : Colors.black.withValues(alpha: 0.6),
              shape: BoxShape.circle,
              border: Border.all(
                color: isActive ? Colors.white : Colors.white30,
                width: 1.5,
              ),
            ),
            child: Icon(
              icon,
              color: isActive ? Colors.black : Colors.white,
              size: 24,
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: const TextStyle(
            color: Colors.white70,
            fontSize: 11,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}

/// Painter untuk menggambar area gelap di luar kotak fokus scanner
class _CutoutOverlayPainter extends CustomPainter {
  final double cutoutSize;
  final Color overlayColor;

  _CutoutOverlayPainter({required this.cutoutSize, required this.overlayColor});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = overlayColor;
    final center = Offset(size.width / 2, size.height / 2);
    final rect = Rect.fromCenter(
      center: center,
      width: cutoutSize,
      height: cutoutSize,
    );

    final path =
        Path()
          ..addRect(Rect.fromLTWH(0, 0, size.width, size.height))
          ..addRRect(RRect.fromRectAndRadius(rect, const Radius.circular(16)))
          ..fillType = PathFillType.evenOdd;

    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(covariant _CutoutOverlayPainter oldDelegate) =>
      oldDelegate.cutoutSize != cutoutSize ||
      oldDelegate.overlayColor != overlayColor;
}

/// Painter untuk menggambar sudut-sudut L pada kotak target pemindaian QR
class _QrCornerPainter extends CustomPainter {
  final Color color;
  final double cornerLength;
  final double strokeWidth;

  _QrCornerPainter({
    required this.color,
    required this.cornerLength,
    required this.strokeWidth,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final paint =
        Paint()
          ..color = color
          ..strokeWidth = strokeWidth
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round;

    final w = size.width;
    final h = size.height;
    final r = cornerLength;

    // Kiri Atas
    canvas.drawPath(
      Path()
        ..moveTo(0, r)
        ..lineTo(0, 0)
        ..lineTo(r, 0),
      paint,
    );

    // Kanan Atas
    canvas.drawPath(
      Path()
        ..moveTo(w - r, 0)
        ..lineTo(w, 0)
        ..lineTo(w, r),
      paint,
    );

    // Kanan Bawah
    canvas.drawPath(
      Path()
        ..moveTo(w, h - r)
        ..lineTo(w, h)
        ..lineTo(w - r, h),
      paint,
    );

    // Kiri Bawah
    canvas.drawPath(
      Path()
        ..moveTo(r, h)
        ..lineTo(0, h)
        ..lineTo(0, h - r),
      paint,
    );
  }

  @override
  bool shouldRepaint(covariant _QrCornerPainter oldDelegate) =>
      oldDelegate.color != color ||
      oldDelegate.cornerLength != cornerLength ||
      oldDelegate.strokeWidth != strokeWidth;
}


class _MultiScanBottomPanel extends StatelessWidget {
  final List<String> codes;
  final void Function(int index) onRemoveAt;
  final VoidCallback onDone;

  const _MultiScanBottomPanel({
    required this.codes,
    required this.onRemoveAt,
    required this.onDone,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xff111827).withValues(alpha: 0.92),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.white24),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (codes.isNotEmpty) ...[
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 96),
              child: SingleChildScrollView(
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (int i = 0; i < codes.length; i++)
                      InputChip(
                        label: Text(
                          codes[i],
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                        ),
                        backgroundColor: const Color(0xff25705e),
                        deleteIconColor: Colors.white,
                        onDeleted: () => onRemoveAt(i),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          SizedBox(
            width: double.infinity,
            height: 44,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: codes.isNotEmpty
                    ? const Color(0xff25705e)
                    : const Color(0xff475569),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: codes.isNotEmpty ? onDone : null,
              child: Text(
                codes.isEmpty
                    ? 'Belum ada QR dipindai'
                    : 'Selesai (${codes.length} QR)',
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 13.5,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

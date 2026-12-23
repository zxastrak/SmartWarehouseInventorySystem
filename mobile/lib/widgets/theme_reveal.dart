import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

/// Membungkus seluruh aplikasi agar pergantian tema terang/gelap
/// tampil sebagai sapuan dari atas ke bawah.
///
/// Cara kerja: tampilan lama di-snapshot, tema diganti, lalu snapshot
/// lama memudar mulai dari atas lewat tepi bergradasi yang diburamkan,
/// sehingga tema baru terlihat turun dengan halus.
class ThemeReveal extends StatefulWidget {
  final Widget child;
  const ThemeReveal({super.key, required this.child});

  static Future<void> switchTheme(
    BuildContext context,
    VoidCallback applyTheme,
  ) async {
    final state = context.findAncestorStateOfType<_ThemeRevealState>();
    if (state == null) {
      applyTheme();
      return;
    }
    await state._run(applyTheme);
  }

  @override
  State<ThemeReveal> createState() => _ThemeRevealState();
}

class _ThemeRevealState extends State<ThemeReveal>
    with SingleTickerProviderStateMixin {
  final GlobalKey _boundaryKey = GlobalKey();
  late final AnimationController _ctrl = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );
  late final Animation<double> _progress = CurvedAnimation(
    parent: _ctrl,
    curve: Curves.easeInOutCubic,
  );
  ui.Image? _snapshot;
  bool _busy = false;

  Future<void> _run(VoidCallback applyTheme) async {
    if (_busy) return;
    final reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    final boundary =
        _boundaryKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
    if (reduceMotion || boundary == null) {
      applyTheme();
      return;
    }

    setState(() => _busy = true);
    var applied = false;
    try {
      final dpr = MediaQuery.maybeDevicePixelRatioOf(context) ?? 1.0;
      final image = await boundary.toImage(pixelRatio: dpr);
      if (!mounted) {
        image.dispose();
        return;
      }
      setState(() => _snapshot = image);
      applyTheme();
      applied = true;
      await _ctrl.forward(from: 0);
    } catch (_) {
      // Snapshot gagal: tetap ganti tema tanpa animasi.
    } finally {
      if (!applied) applyTheme();
      final old = _snapshot;
      if (mounted) {
        setState(() {
          _snapshot = null;
          _busy = false;
        });
      } else {
        _busy = false;
      }
      old?.dispose();
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _snapshot?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = _snapshot;
    return Stack(
      fit: StackFit.expand,
      children: [
        AbsorbPointer(
          absorbing: _busy,
          child: RepaintBoundary(key: _boundaryKey, child: widget.child),
        ),
        if (snapshot != null)
          IgnorePointer(
            child: AnimatedBuilder(
              animation: _progress,
              builder: (context, _) => LayoutBuilder(
                builder: (context, box) => _RevealFrame(
                  image: snapshot,
                  progress: _progress.value,
                  size: box.biggest,
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// Satu frame animasi: snapshot lama dengan tepi atas bergradasi,
/// ditambah pita blur bertingkat yang mengikuti tepi tersebut.
class _RevealFrame extends StatelessWidget {
  final ui.Image image;
  final double progress;
  final Size size;

  const _RevealFrame({
    required this.image,
    required this.progress,
    required this.size,
  });

  @override
  Widget build(BuildContext context) {
    final h = size.height;
    // Lebar pita transisi; tepi bergerak dari atas layar hingga lewat bawah.
    final band = h * 0.28;
    final edge = -band / 2 + progress * (h + band);
    final top = edge - band / 2;
    final bottom = edge + band / 2;

    double toAlign(double y) => (y / h) * 2 - 1;

    // Blur menguat di tengah animasi lalu mereda, agar awal & akhir tidak menyentak.
    final intensity = math.sin(progress * math.pi);

    return Stack(
      fit: StackFit.expand,
      children: [
        ShaderMask(
          blendMode: BlendMode.dstIn,
          shaderCallback: (rect) => LinearGradient(
            begin: Alignment(0, toAlign(top)),
            end: Alignment(0, toAlign(bottom)),
            colors: const [Color(0x00000000), Color(0xff000000)],
          ).createShader(rect),
          child: RawImage(image: image, fit: BoxFit.fill),
        ),
        // Tiga pita blur bertingkat: makin ke tengah tepi makin buram,
        // sehingga batas antar-pita tidak terlihat sebagai garis.
        for (final layer in const [(1.0, 3.0), (0.6, 6.0), (0.28, 10.0)])
          if (intensity * layer.$2 > 0.3)
            Positioned(
              left: 0,
              right: 0,
              top: edge - band * layer.$1 / 2,
              height: band * layer.$1,
              child: ClipRect(
                child: BackdropFilter(
                  filter: ui.ImageFilter.blur(
                    sigmaX: intensity * layer.$2,
                    sigmaY: intensity * layer.$2,
                  ),
                  child: const SizedBox.expand(),
                ),
              ),
            ),
      ],
    );
  }
}

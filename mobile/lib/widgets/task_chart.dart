import 'dart:math' as math;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';

// Warna seri bar chart: hijau kontras AA untuk masuk, koral gelap untuk keluar, teal gelap untuk rata-rata.
const _inflowColor = mint;
const _outflowColor = danger;
const _avgColor = Color(0xff0e7490);
const _axisText = muted;

enum ChartFilter { all, inflow, outflow, average }

class TaskChart extends StatefulWidget {
  final bool bars;
  final int inflow, outflow;
  final List<double>? inflowSeries;
  final List<double>? outflowSeries;

  const TaskChart({
    super.key,
    this.bars = true,
    this.inflow = 0,
    this.outflow = 0,
    this.inflowSeries,
    this.outflowSeries,
  });

  @override
  State<TaskChart> createState() => _TaskChartState();
}

class _TaskChartState extends State<TaskChart> {
  ChartFilter _filter = ChartFilter.all;
  bool _showInflow = true;
  bool _showOutflow = true;
  bool _showAvg = true;

  void _applyFilter(ChartFilter f) {
    setState(() {
      _filter = f;
      switch (f) {
        case ChartFilter.all:
          _showInflow = true;
          _showOutflow = true;
          _showAvg = true;
          break;
        case ChartFilter.inflow:
          _showInflow = true;
          _showOutflow = false;
          _showAvg = false;
          break;
        case ChartFilter.outflow:
          _showInflow = false;
          _showOutflow = true;
          _showAvg = false;
          break;
        case ChartFilter.average:
          _showInflow = false;
          _showOutflow = false;
          _showAvg = true;
          break;
      }
    });
  }

  void _syncFilterFromChecks() {
    if (_showInflow && _showOutflow && _showAvg) {
      _filter = ChartFilter.all;
    } else if (_showInflow && !_showOutflow && !_showAvg) {
      _filter = ChartFilter.inflow;
    } else if (!_showInflow && _showOutflow && !_showAvg) {
      _filter = ChartFilter.outflow;
    } else if (!_showInflow && !_showOutflow && _showAvg) {
      _filter = ChartFilter.average;
    } else {
      _filter = ChartFilter.all;
    }
  }

  @override
  Widget build(BuildContext context) {
    final a =
        widget.inflowSeries ??
        List.generate(7, (i) => i == 6 ? widget.inflow.toDouble() : 0.0);
    final b =
        widget.outflowSeries ??
        List.generate(7, (i) => i == 6 ? widget.outflow.toDouble() : 0.0);
    final hasData = a.any((v) => v > 0) || b.any((v) => v > 0);

    if (!hasData) {
      return Container(
        height: 240,
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: const BoxDecoration(
                color: brandSoft,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.query_stats_outlined,
                size: 26,
                color: brand,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              context.t('activity.noTelemetry'),
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w800,
                color: inkColor(context),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              context.t('activity.noTelemetryDesc'),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: mutedColor(context),
                height: 1.4,
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Filter Bar Chart Chips
        Row(
          children: [
            _ChartFilterChip(
              label: context.t('activity.chartAll'),
              isSelected: _filter == ChartFilter.all && _showInflow && _showOutflow && _showAvg,
              activeColor: brand,
              onTap: () => _applyFilter(ChartFilter.all),
            ),
            const SizedBox(width: 6),
            _ChartFilterChip(
              label: context.t('activity.chartInflow'),
              isSelected: _filter == ChartFilter.inflow,
              activeColor: _inflowColor,
              onTap: () => _applyFilter(ChartFilter.inflow),
            ),
            const SizedBox(width: 6),
            _ChartFilterChip(
              label: context.t('activity.chartOutflow'),
              isSelected: _filter == ChartFilter.outflow,
              activeColor: _outflowColor,
              onTap: () => _applyFilter(ChartFilter.outflow),
            ),
            const SizedBox(width: 6),
            _ChartFilterChip(
              label: context.t('activity.chartAvg'),
              isSelected: _filter == ChartFilter.average,
              activeColor: _avgColor,
              onTap: () => _applyFilter(ChartFilter.average),
            ),
          ],
        ),
        const SizedBox(height: 16),
        // Bar Chart Canvas (Murni Bar Chart tanpa Line Chart)
        SizedBox(
          height: 250,
          width: double.infinity,
          child: CustomPaint(
            painter: _BarChartPainter(
              a,
              b,
              _showInflow,
              _showOutflow,
              _showAvg,
              isDarkMode(context),
            ),
          ),
        ),
        const SizedBox(height: 12),
        // Legenda Seri Format Centang (Interaktif)
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 12,
          runSpacing: 6,
          children: _buildLegends(),
        ),
      ],
    );
  }

  List<Widget> _buildLegends() {
    return [
      _legendCheckItem(
        _inflowColor,
        context.t('activity.chartInflow'),
        _showInflow,
        () => setState(() {
          if (_showInflow && !_showOutflow && !_showAvg) return;
          _showInflow = !_showInflow;
          _syncFilterFromChecks();
        }),
      ),
      _legendCheckItem(
        _outflowColor,
        context.t('activity.chartOutflow'),
        _showOutflow,
        () => setState(() {
          if (!_showInflow && _showOutflow && !_showAvg) return;
          _showOutflow = !_showOutflow;
          _syncFilterFromChecks();
        }),
      ),
      _legendCheckItem(
        _avgColor,
        context.t('activity.chartAvg'),
        _showAvg,
        () => setState(() {
          if (!_showInflow && !_showOutflow && _showAvg) return;
          _showAvg = !_showAvg;
          _syncFilterFromChecks();
        }),
      ),
    ];
  }

  Widget _legendCheckItem(
    Color color,
    String label,
    bool checked,
    VoidCallback onTap,
  ) =>
      InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                width: 16,
                height: 16,
                decoration: BoxDecoration(
                  color: checked ? color : Colors.transparent,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(
                    color: checked ? color : controlBorderColor(context),
                    width: 1.5,
                  ),
                ),
                child: checked
                    ? const Icon(Icons.check_rounded, size: 12, color: Colors.white)
                    : null,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: checked ? FontWeight.w700 : FontWeight.w500,
                  color: checked ? inkColor(context) : mutedColor(context),
                ),
              ),
            ],
          ),
        ),
      );
}

class _ChartFilterChip extends StatelessWidget {
  final String label;
  final bool isSelected;
  final Color activeColor;
  final VoidCallback onTap;

  const _ChartFilterChip({
    required this.label,
    required this.isSelected,
    required this.activeColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(vertical: 6),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: isSelected ? activeColor : elevatedColor(context),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isSelected ? activeColor : borderColor(context),
              width: 1,
            ),
          ),
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
              color: isSelected ? Colors.white : slateColor(context),
            ),
          ),
        ),
      ),
    );
  }
}

class _BarChartPainter extends CustomPainter {
  final List<double> a;
  final List<double> b;
  final bool showInflow;
  final bool showOutflow;
  final bool showAvg;
  final bool isDark;

  _BarChartPainter(
    this.a,
    this.b,
    this.showInflow,
    this.showOutflow,
    this.showAvg,
    this.isDark,
  );

  @override
  void paint(Canvas c, Size size) {
    final count = a.length;
    final box = Rect.fromLTRB(32, 16, size.width - 16, size.height - 26);

    // Hitung seri rata-rata
    final avg = List.generate(count, (i) => (a[i] + b[i]) / 2);

    final activeValues = <double>[
      if (showInflow) ...a,
      if (showOutflow) ...b,
      if (showAvg) ...avg,
    ];
    final maxVal = activeValues.fold(0.0, math.max);
    final maximum = math.max(10.0, maxVal * 1.15);

    void drawLabel(String text, Offset pos, {bool center = false, bool rightAlign = false}) {
      final painter = TextPainter(
        text: TextSpan(
          text: text,
          style: const TextStyle(
            fontSize: 10,
            fontWeight: FontWeight.w600,
            color: _axisText,
            fontFamily: appFont,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();

      double dx = pos.dx;
      if (center) {
        dx = pos.dx - painter.width / 2;
      } else if (rightAlign) {
        dx = pos.dx - painter.width;
      }
      painter.paint(c, Offset(dx, pos.dy - painter.height / 2));
    }

    // Gridline horizontal & angka sumbu Y di sisi kiri (5 garis)
    for (int n = 0; n <= 4; n++) {
      final y = box.bottom - box.height * n / 4;
      c.drawLine(
        Offset(box.left, y),
        Offset(box.right, y),
        Paint()
          ..color = isDark ? darkLine : const Color(0xfff1f5f9)
          ..strokeWidth = 1,
      );
      final val = (maximum * n / 4).round();
      drawLabel('$val', Offset(box.left - 6, y), rightAlign: true);
    }

    final step = box.width / count;
    final xs = List.generate(count, (n) => box.left + step * (n + .5));
    final now = DateTime.now();
    const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    final labels = List.generate(count, (n) {
      final d = now.subtract(Duration(days: count - 1 - n));
      return dayNames[d.weekday - 1];
    });

    // Dimensi pilar latar belakang abu-abu
    final bgWidth = step * 0.72;

    for (int n = 0; n < count; n++) {
      // Wadah pilar abu-abu tepat di tengah kolom hari
      c.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(xs[n] - bgWidth / 2, box.top, bgWidth, box.height),
          const Radius.circular(8),
        ),
        Paint()..color = isDark ? darkElevated : const Color(0xfff8fafc),
      );

      // Label teks nama hari
      drawLabel(labels[n], Offset(xs[n], box.bottom + 12), center: true);
    }

    final activeCount = (showInflow ? 1 : 0) + (showOutflow ? 1 : 0) + (showAvg ? 1 : 0);
    if (activeCount == 0) return;
    final barWidth = activeCount == 1 ? step * 0.36 : (activeCount == 2 ? step * 0.24 : step * 0.18);
    final barGap = step * 0.03;
    final totalGroupW = activeCount * barWidth + (activeCount - 1) * barGap;

    for (int i = 0; i < count; i++) {
      double cursorX = xs[i] - totalGroupW / 2;
      if (showInflow) {
        drawBar(a[i], _inflowColor, cursorX, barWidth, maximum, box, c);
        cursorX += barWidth + barGap;
      }
      if (showOutflow) {
        drawBar(b[i], _outflowColor, cursorX, barWidth, maximum, box, c);
        cursorX += barWidth + barGap;
      }
      if (showAvg) {
        drawBar(avg[i], _avgColor, cursorX, barWidth, maximum, box, c);
      }
    }
  }

  void drawBar(
    double val,
    Color color,
    double left,
    double width,
    double maximum,
    Rect box,
    Canvas c,
  ) {
    if (val <= 0) return;
    final height = math.max(3.0, val / maximum * box.height);
    c.drawRRect(
      RRect.fromRectAndCorners(
        Rect.fromLTWH(left, box.bottom - height, width, height),
        topLeft: const Radius.circular(4),
        topRight: const Radius.circular(4),
      ),
      Paint()..color = color,
    );
  }

  @override
  bool shouldRepaint(covariant _BarChartPainter old) =>
      old.showInflow != showInflow ||
      old.showOutflow != showOutflow ||
      old.showAvg != showAvg ||
      old.isDark != isDark ||
      !listEquals(old.a, a) ||
      !listEquals(old.b, b);
}

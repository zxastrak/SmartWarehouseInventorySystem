import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';
import '../models/models.dart';

class Panel extends StatelessWidget {
  final Widget child;
  final Color? tint;
  final EdgeInsets padding;
  final Color border;
  final VoidCallback? onTap;
  const Panel({
    super.key,
    required this.child,
    this.tint,
    this.padding = const EdgeInsets.all(14),
    this.border = Colors.transparent,
    this.onTap,
  });
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 12),
    decoration: BoxDecoration(
      color: tint ?? surfaceColor(context),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(
        color: border == Colors.transparent && isDarkMode(context)
            ? darkLine
            : border,
      ),
      boxShadow: brandCardShadow,
    ),
    child: Material(
      color: Colors.transparent,
      borderRadius: BorderRadius.circular(20),
      child: onTap != null
          ? InkWell(
              borderRadius: BorderRadius.circular(20),
              focusColor: Colors.transparent,
              hoverColor: Colors.transparent,
              highlightColor: Colors.transparent,
              splashColor: brand.withAlpha(20),
              onTap: () {
                FocusScope.of(context).unfocus();
                onTap!();
              },
              child: Padding(padding: padding, child: child),
            )
          : Padding(padding: padding, child: child),
    ),
  );
}

class PageTitle extends StatelessWidget {
  final String title, subtitle;
  final Widget? trailing;
  final IconData? icon;
  const PageTitle(
    this.title,
    this.subtitle, {
    super.key,
    this.trailing,
    this.icon,
  });
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (icon != null) ...[
          Icon(icon, size: 23, color: brandTextColor(context)),
          const SizedBox(width: 7),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.3,
                  color: inkColor(context),
                  height: 1.2,
                ),
              ),
              if (subtitle.isNotEmpty) ...[
                const SizedBox(height: 3),
                Text(
                  subtitle,
                  style: TextStyle(fontSize: 12, color: mutedColor(context)),
                ),
              ],
            ],
          ),
        ),
        if (trailing != null) trailing!,
      ],
    ),
  );
}

class Tag extends StatelessWidget {
  final String text;
  final Color color;
  final bool solid;
  const Tag(this.text, {super.key, this.color = olive, this.solid = false});
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(
      color: solid ? color : color.withAlpha(24),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(
      text,
      style: TextStyle(
        fontSize: 11,
        color: solid ? Colors.white : color,
        fontWeight: FontWeight.w800,
      ),
    ),
  );
}

class Metric extends StatelessWidget {
  final String title, value, foot;
  final Color color;
  final IconData? icon;
  const Metric(
    this.title,
    this.value,
    this.foot, {
    super.key,
    this.color = olive,
    this.icon,
  });
  @override
  Widget build(BuildContext context) {
    final isDefault = color == olive;
    final accent = isDefault ? brand : color;
    final dark = isDarkMode(context);
    return Panel(
      tint: color == Colors.red
          ? (dark ? const Color(0xff33161b) : const Color(0xffffedf0))
          : surfaceColor(context),
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: accent.withAlpha(24),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 18, color: accent),
            ),
            const SizedBox(height: 10),
          ],
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              maxLines: 1,
              style: TextStyle(
                fontWeight: FontWeight.w900,
                fontSize: 26,
                letterSpacing: -0.4,
                color: isDefault ? inkColor(context) : color,
              ),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            title,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: slateColor(context),
              height: 1.25,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            foot,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: isDefault ? mutedColor(context) : color,
            ),
          ),
        ],
      ),
    );
  }
}

class StockSummaryTable extends StatelessWidget {
  final StockItem item;
  const StockSummaryTable(this.item, {super.key});
  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: elevatedColor(context),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor(context)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          for (final pair in [
            (context.t('stock.stockCol'), '${formatNumber(item.quantity)} ${item.unit}', true),
            (context.t('stock.minSafeCol'), '${formatNumber(item.minimum)} ${item.unit}', false),
            (
              context.t('stock.daysLeftCol'),
              context.t('stock.daysUnit', {'days': item.daysLeft.toStringAsFixed(1)}),
              false,
            ),
          ])
            Expanded(
              child: Column(
                children: [
                  Text(
                    pair.$1,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: mutedColor(context),
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    pair.$2,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 13,
                      color: pair.$3
                          ? statusColor(item.status, dark: dark)
                          : inkColor(context),
                      fontWeight: FontWeight.w800,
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

class StockCard extends StatelessWidget {
  final StockItem item;
  final Widget? actions;
  final bool compact;
  final VoidCallback? onTap;
  const StockCard(
    this.item, {
    super.key,
    this.actions,
    this.compact = false,
    this.onTap,
  });
  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    final color = statusColor(item.status, dark: false);
    final label = switch (item.status) {
      StockStatus.critical => context.t('stock.criticalLabel'),
      StockStatus.anomaly => context.t('stock.anomalyLabel'),
      StockStatus.discrepancy => context.t('stock.discrepancyLabel'),
      StockStatus.safe => context.t('stock.safeLabel'),
    };
    return Panel(
      onTap: onTap,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Tag(label, color: color, solid: true),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  item.sku,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: inkColor(context),
                  ),
                ),
              ),
              if (onTap != null)
                Icon(
                  Icons.arrow_forward_ios_rounded,
                  size: 13,
                  color: mutedColor(context),
                )
              else if (!compact && item.status == StockStatus.critical)
                Icon(
                  Icons.flag,
                  size: 16,
                  color: dark ? darkMuted : const Color(0xff64748b),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            item.name,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.2,
              color: inkColor(context),
            ),
          ),
          const SizedBox(height: 12),
          if (compact)
            StockSummaryTable(item)
          else
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: elevatedColor(context),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderColor(context)),
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context.t('stock.currentStock'),
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: mutedColor(context),
                              letterSpacing: .4,
                            ),
                          ),
                          const SizedBox(height: 5),
                          RichText(
                            text: TextSpan(
                              style: TextStyle(
                                color: statusColor(item.status, dark: dark),
                                fontFamily: appFont,
                              ),
                              children: [
                                TextSpan(
                                  text: formatNumber(item.quantity),
                                  style: const TextStyle(
                                    fontSize: 28,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                                TextSpan(
                                  text: ' ${item.unit}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: mutedColor(context),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            context.t('shiftHub.minLimit'),
                            textAlign: TextAlign.right,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: mutedColor(context),
                              letterSpacing: .4,
                            ),
                          ),
                          const SizedBox(height: 5),
                          Text(
                            '${formatNumber(item.minimum)} ${item.unit}',
                            textAlign: TextAlign.right,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: inkColor(context),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(
                      minHeight: 8,
                      value:
                          (item.quantity / item.minimum)
                              .clamp(0.0, 1.0)
                              .toDouble(),
                      color: statusColor(item.status, dark: dark),
                      backgroundColor: borderColor(context),
                    ),
                  ),
                ],
              ),
            ),
          if (item.verifiedAt != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: brandSoftColor(context),
                  border: Border.all(color: brandSoftBorderColor(context)),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Text(
                  '◎ ${context.t('stock.verifiedAt', {'time': clock(item.verifiedAt!)})}',
                  style: TextStyle(
                    fontSize: 12,
                    color: brandTextColor(context),
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          if (actions != null) ...[const SizedBox(height: 12), actions!],
        ],
      ),
    );
  }
}

class CountControl extends StatelessWidget {
  final int value;
  final ValueChanged<int> onChanged;
  final int? system;
  const CountControl({
    super.key,
    required this.value,
    required this.onChanged,
    this.system,
  });

  // Dialog untuk mengetik jumlah langsung. Dibatasi 6 digit supaya angka
  // tetap muat di layar.
  Future<void> _type(BuildContext context) async {
    final field = TextEditingController(text: '$value');
    field.selection = TextSelection(
      baseOffset: 0,
      extentOffset: field.text.length,
    );
    final result = await showDialog<int>(
      context: context,
      builder:
          (c) => AlertDialog(
            title: Text(context.tr('stock.enterQty')),
            content: TextField(
              controller: field,
              autofocus: true,
              keyboardType: TextInputType.number,
              inputFormatters: [
                FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(6),
              ],
              decoration: InputDecoration(hintText: context.tr('common.units')),
              onSubmitted: (v) => Navigator.pop(c, int.tryParse(v)),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(c),
                child: Text(context.tr('common.cancel')),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(c, int.tryParse(field.text)),
                child: Text(context.tr('stock.setBtn')),
              ),
            ],
          ),
    );
    // Menunggu animasi tutup dialog selesai sebelum controller dibuang.
    await Future<void>.delayed(const Duration(milliseconds: 250));
    field.dispose();
    if (result != null) {
      onChanged(result);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Text(
        context.t('stock.verifiedPhysicalCount'),
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: mutedColor(context),
          letterSpacing: 1,
        ),
      ),
      Row(
        children: [
          IconButton(
            onPressed: value > 0 ? () => onChanged(value - 1) : null,
            icon: Icon(
              Icons.remove_circle_outline,
              size: 28,
              color: mutedColor(context),
            ),
          ),
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () => _type(context),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        '$value',
                        style: TextStyle(
                          fontSize: 42,
                          fontWeight: FontWeight.w800,
                          color: inkColor(context),
                        ),
                      ),
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          context.t('common.units').toUpperCase(),
                          style: TextStyle(fontSize: 11, color: mutedColor(context)),
                        ),
                        const SizedBox(width: 4),
                        Icon(Icons.edit_outlined, size: 12, color: mutedColor(context)),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
          IconButton(
            onPressed: () => onChanged(value + 1),
            icon: Icon(Icons.add_circle, size: 28, color: brandTextColor(context)),
          ),
        ],
      ),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        children:
            [1, 5, 10]
                .map(
                  (n) => OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(54, 42),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                    ),
                    onPressed: () => onChanged(value + n),
                    child: Text(
                      '+$n',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                )
                .toList(),
      ),
      if (system != null) ...[
        const SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44)),
          onPressed: () => onChanged(system!),
          child: Text(
            context.t('stock.matchSystem', {'qty': system!}),
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ],
  );
}

void message(BuildContext context, String value) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));

class CubeIcon extends StatelessWidget {
  final Color color;
  final double size;
  const CubeIcon({super.key, this.color = ink, this.size = 23});
  @override
  Widget build(BuildContext context) => SizedBox(
    width: size,
    height: size,
    child: CustomPaint(painter: _CubePainter(color)),
  );
}

class _CubePainter extends CustomPainter {
  final Color color;
  _CubePainter(this.color);
  @override
  void paint(Canvas canvas, Size s) {
    final p =
        Paint()
          ..color = color
          ..strokeWidth = 1.5
          ..style = PaintingStyle.stroke
          ..strokeJoin = StrokeJoin.round;
    Offset o(double x, double y) => Offset(x * s.width, y * s.height);
    final path =
        Path()
          ..moveTo(s.width * .5, s.height * .05)
          ..lineTo(s.width * .94, s.height * .3)
          ..lineTo(s.width * .94, s.height * .73)
          ..lineTo(s.width * .5, s.height * .98)
          ..lineTo(s.width * .06, s.height * .73)
          ..lineTo(s.width * .06, s.height * .3)
          ..close();
    canvas.drawPath(path, p);
    canvas.drawLine(o(.06, .3), o(.5, .55), p);
    canvas.drawLine(o(.94, .3), o(.5, .55), p);
    canvas.drawLine(o(.5, .55), o(.5, .98), p);
  }

  @override
  bool shouldRepaint(covariant _CubePainter old) => color != old.color;
}

class StockCountBox extends StatelessWidget {
  final StockItem item;
  const StockCountBox(this.item, {super.key});
  @override
  Widget build(BuildContext context) {
    final dark = isDarkMode(context);
    final color = statusColor(item.status, dark: dark);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: elevatedColor(context),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor(context)),
      ),
      child: Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.t('stock.currentStock'),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: mutedColor(context),
                      letterSpacing: .4,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    '${formatNumber(item.quantity)} ${item.unit}',
                    style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w900,
                      color: color,
                    ),
                  ),
                ],
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    context.t('shiftHub.minLimit'),
                    textAlign: TextAlign.right,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: mutedColor(context),
                      letterSpacing: .4,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    '${formatNumber(item.minimum)} ${item.unit}',
                    textAlign: TextAlign.right,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: inkColor(context),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              minHeight: 8,
              value: (item.quantity / item.minimum).clamp(0.0, 1.0).toDouble(),
              color: color,
              backgroundColor: borderColor(context),
            ),
          ),
        ],
      ),
    );
  }
}

/// Slider geser horizontal untuk konfirmasi aksi penting (Check-in / Check-out).
class SlideActionButton extends StatefulWidget {
  const SlideActionButton({
    super.key,
    required this.label,
    required this.onSlideComplete,
    this.trailLabel,
    this.icon = Icons.arrow_forward_rounded,
    this.trackColor = const Color(0xffd1fae5),
    this.trailColor = const Color(0xff286b5c),
    this.thumbColor = const Color(0xff286b5c),
    this.thumbIconColor = Colors.white,
    this.textColor = const Color(0xff064e3b),
    this.enabled = true,
    this.height = 50,
  });

  final String label;
  final String? trailLabel;
  final Future<void> Function() onSlideComplete;
  final IconData icon;
  final Color trackColor;
  final Color trailColor;
  final Color thumbColor;
  final Color thumbIconColor;
  final Color textColor;
  final bool enabled;
  final double height;

  @override
  State<SlideActionButton> createState() => _SlideActionButtonState();
}

class _SlideActionButtonState extends State<SlideActionButton> {
  double _dragPx = 0.0;
  bool _dragging = false;
  bool _loading = false;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final effectiveTrack =
        widget.enabled
            ? widget.trackColor
            : (isDark ? const Color(0xff1e2923) : const Color(0xffcbd5e1));
    final effectiveTrail =
        widget.enabled ? widget.trailColor : effectiveTrack;
    final effectiveThumb =
        widget.enabled
            ? widget.thumbColor
            : (isDark ? const Color(0xff475569) : const Color(0xff94a3b8));
    final effectiveThumbIcon =
        widget.enabled ? widget.thumbIconColor : Colors.white;
    final effectiveText =
        widget.enabled
            ? widget.textColor
            : (isDark ? const Color(0xff94a3b8) : const Color(0xff475569));

    const pad = 4.0;
    final thumbSize = widget.height - pad * 2;

    return LayoutBuilder(
      builder: (context, constraints) {
        final maxDrag =
            (constraints.maxWidth - thumbSize - pad * 2).clamp(1.0, 2000.0);
        final progress = (_dragPx / maxDrag).clamp(0.0, 1.0);
        final trailWidth =
            _dragPx > 0.5
                ? (pad * 2 + _dragPx + thumbSize).clamp(0.0, constraints.maxWidth)
                : 0.0;

        return ClipRRect(
          borderRadius: BorderRadius.circular(widget.height / 2),
          child: Container(
            height: widget.height,
            color: effectiveTrack,
            child: Stack(
              alignment: Alignment.centerLeft,
              children: [
                // Progress bar menyatu bulat dengan lingkaran thumb di depan
                AnimatedPositioned(
                  duration: Duration(milliseconds: _dragging ? 0 : 180),
                  curve: Curves.easeOut,
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: trailWidth,
                  child: Container(
                    decoration: BoxDecoration(
                      color: effectiveTrail,
                      borderRadius: BorderRadius.circular(widget.height / 2),
                    ),
                    clipBehavior: Clip.hardEdge,
                    child:
                        widget.trailLabel != null && widget.trailLabel!.isNotEmpty
                            ? Center(
                              child: Padding(
                                padding: EdgeInsets.only(
                                  left: 16,
                                  right: thumbSize + pad * 2,
                                ),
                                child: Opacity(
                                  opacity: ((progress - 0.18) * 1.8).clamp(0.0, 1.0),
                                  child: Text(
                                    widget.trailLabel!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w800,
                                      color: Colors.white,
                                    ),
                                  ),
                                ),
                              ),
                            )
                            : null,
                  ),
                ),
                // Label tengah yang memudar saat digeser
                Center(
                  child: Padding(
                    padding: EdgeInsets.symmetric(horizontal: thumbSize + 12),
                    child: Opacity(
                      opacity: (1.0 - progress * 1.4).clamp(0.0, 1.0),
                      child: Text(
                        widget.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                          color: effectiveText,
                        ),
                      ),
                    ),
                  ),
                ),
                // Thumb yang dapat digeser
                AnimatedPositioned(
                  duration: Duration(milliseconds: _dragging ? 0 : 180),
                  curve: Curves.easeOut,
                  left: pad + _dragPx,
                  top: pad,
                  child: GestureDetector(
                    onHorizontalDragStart:
                        widget.enabled && !_loading
                            ? (_) => setState(() => _dragging = true)
                            : null,
                    onHorizontalDragUpdate:
                        widget.enabled && !_loading
                            ? (details) {
                              setState(() {
                                _dragPx = (_dragPx + details.delta.dx).clamp(
                                  0.0,
                                  maxDrag,
                                );
                              });
                            }
                            : null,
                    onHorizontalDragEnd:
                        widget.enabled && !_loading
                            ? (_) async {
                              final triggered = _dragPx >= maxDrag * 0.78;
                              setState(() {
                                _dragging = false;
                                if (triggered) {
                                  _dragPx = maxDrag;
                                  _loading = true;
                                } else {
                                  _dragPx = 0.0;
                                }
                              });
                              if (!triggered) return;
                              try {
                                await widget.onSlideComplete();
                              } finally {
                                if (mounted) {
                                  setState(() {
                                    _loading = false;
                                    _dragPx = 0.0;
                                  });
                                }
                              }
                            }
                            : null,
                    child: Container(
                      width: thumbSize,
                      height: thumbSize,
                      decoration: BoxDecoration(
                        color: effectiveThumb,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.2),
                            blurRadius: 6,
                            offset: const Offset(0, 2),
                          ),
                        ],
                      ),
                      child:
                          _loading
                              ? Padding(
                                padding: const EdgeInsets.all(11),
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.2,
                                  color: effectiveThumbIcon,
                                ),
                              )
                              : Icon(
                                widget.icon,
                                size: 20,
                                color: effectiveThumbIcon,
                              ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Slider geser horizontal 48px untuk konfirmasi langkah alur kerja Inbound/Outbound.
class SlideToSubmitButton extends StatefulWidget {
  final String label;
  final bool submitting;
  final VoidCallback onSlideComplete;
  final Color? color;

  const SlideToSubmitButton({
    super.key,
    required this.label,
    required this.submitting,
    required this.onSlideComplete,
    this.color,
  });

  @override
  State<SlideToSubmitButton> createState() => _SlideToSubmitButtonState();
}

class _SlideToSubmitButtonState extends State<SlideToSubmitButton> {
  double _dragX = 0;

  @override
  void didUpdateWidget(covariant SlideToSubmitButton oldWidget) {
    super.didUpdateWidget(oldWidget);
    if ((oldWidget.submitting && !widget.submitting) || oldWidget.label != widget.label) {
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
            color: widget.color ?? brand,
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

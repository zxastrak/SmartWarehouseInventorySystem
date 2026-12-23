import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../state/warehouse_state.dart';
import '../models/models.dart';
import '../widgets/ui.dart';
import '../widgets/task_chart.dart';
import '../i18n/app_i18n.dart';
import '../core/app_theme.dart';

enum ActivityFilter {
  all('Semua', Icons.all_inclusive),
  inbound('Inspeksi Dok', Icons.fact_check_outlined),
  movement('Mutasi Stok', Icons.swap_horiz),
  rack('Rak & Opname', Icons.inventory_2_outlined),
  attendance('Absensi', Icons.badge_outlined);

  final String label;
  final IconData icon;
  const ActivityFilter(this.label, this.icon);
}

class ActivityScreen extends StatefulWidget {
  final bool audit;
  const ActivityScreen({super.key, this.audit = false});

  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  ActivityFilter _filter = ActivityFilter.all;

  @override
  void initState() {
    super.initState();
    if (widget.audit) {
      _filter = ActivityFilter.all;
    }
  }

  Future<void> _refreshData() async {
    await context.read<WarehouseState>().loadFromApi();
  }

  bool _matchesFilter(Activity a, ActivityFilter filter) {
    final t = a.title.toLowerCase();
    final d = a.detail.toLowerCase();

    switch (filter) {
      case ActivityFilter.all:
        return true;
      case ActivityFilter.inbound:
        return t.contains('inbound') ||
            t.contains('inspeksi') ||
            t.contains('dok') ||
            d.contains('inb-') ||
            a.barcodes.isNotEmpty;
      case ActivityFilter.movement:
        return a.kind == MovementKind.stockIn ||
            a.kind == MovementKind.stockOut ||
            t.contains('stok masuk') ||
            t.contains('stok keluar') ||
            t.contains('mutasi');
      case ActivityFilter.rack:
        return a.kind == MovementKind.putaway ||
            a.kind == MovementKind.rackCount ||
            t.contains('putaway') ||
            t.contains('rak') ||
            t.contains('opname') ||
            t.contains('discrepancy') ||
            t.contains('selisih') ||
            d.contains('rack-');
      case ActivityFilter.attendance:
        return t.contains('check-in') ||
            t.contains('check-out') ||
            t.contains('absensi') ||
            t.contains('profil');
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final allActivities = s.activities;

    final inboundCount =
        allActivities
            .where((a) => _matchesFilter(a, ActivityFilter.inbound))
            .length;
    final movementCount =
        allActivities
            .where((a) => _matchesFilter(a, ActivityFilter.movement))
            .length;
    final rackCount =
        allActivities
            .where((a) => _matchesFilter(a, ActivityFilter.rack))
            .length;
    final attendanceCount =
        allActivities
            .where((a) => _matchesFilter(a, ActivityFilter.attendance))
            .length;

    final filtered =
        allActivities.where((a) => _matchesFilter(a, _filter)).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Kartu Metrik Ringkasan Hari Ini
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Metric(
                context.t('activity.inboundToday'),
                '${s.inflow} ${context.t('common.units')}',
                context.t('activity.inboundTx', {'count': s.inboundTxCount}),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Metric(
                context.t('activity.outboundToday'),
                '${s.outflow} ${context.t('common.units')}',
                context.t('activity.outboundTx', {'count': s.outboundTxCount}),
              ),
            ),
          ],
        ),

        // Grafik Tren Aktivitas Gudang
        Panel(
          padding: const EdgeInsets.all(16),
          child: TaskChart(
            bars: true,
            inflow: s.inflow,
            outflow: s.outflow,
            inflowSeries: s.weeklyInflow,
            outflowSeries: s.weeklyOutflow,
          ),
        ),

        // Panel Utama Feed Aktivitas
        Panel(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header Bagian
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.t('activity.title'),
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.2,
                      color: inkColor(context),
                    ),
                  ),
                  Text(
                    context.t('activity.subtitle'),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: mutedColor(context),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Filter Chips
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                physics: const BouncingScrollPhysics(),
                child: Row(
                  children: [
                    _FilterChip(
                      label: context.t('common.all'),
                      count: allActivities.length,
                      icon: Icons.all_inclusive,
                      selected: _filter == ActivityFilter.all,
                      onTap: () => setState(() => _filter = ActivityFilter.all),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: context.t('activity.filterInbound'),
                      count: inboundCount,
                      icon: Icons.fact_check_outlined,
                      selected: _filter == ActivityFilter.inbound,
                      onTap:
                          () =>
                              setState(() => _filter = ActivityFilter.inbound),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: context.t('activity.filterMovement'),
                      count: movementCount,
                      icon: Icons.swap_horiz,
                      selected: _filter == ActivityFilter.movement,
                      onTap:
                          () =>
                              setState(() => _filter = ActivityFilter.movement),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: context.t('activity.filterRack'),
                      count: rackCount,
                      icon: Icons.inventory_2_outlined,
                      selected: _filter == ActivityFilter.rack,
                      onTap:
                          () => setState(() => _filter = ActivityFilter.rack),
                    ),
                    const SizedBox(width: 6),
                    _FilterChip(
                      label: context.t('activity.filterAttendance'),
                      count: attendanceCount,
                      icon: Icons.badge_outlined,
                      selected: _filter == ActivityFilter.attendance,
                      onTap:
                          () => setState(
                            () => _filter = ActivityFilter.attendance,
                          ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Konten Daftar Aktivitas
              if (filtered.isEmpty)
                _EmptyActivities(filter: _filter, onRefresh: _refreshData)
              else
                RepaintBoundary(
                  child: Column(
                    children: [
                      for (int i = 0; i < filtered.length; i++)
                        _ActivityCard(
                          activity: filtered[i],
                          isLast: i == filtered.length - 1,
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _FilterChip extends StatelessWidget {
  final String label;
  final int count;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  const _FilterChip({
    required this.label,
    required this.count,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        constraints: const BoxConstraints(minHeight: 40),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? (isDarkMode(context) ? darkBrand : brand) : surfaceColor(context),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: selected ? (isDarkMode(context) ? darkBrand : brand) : borderColor(context),
            width: selected ? 1.4 : 1.0,
          ),
          boxShadow:
              selected
                  ? [
                    BoxShadow(
                      color: brand.withValues(alpha: 0.25),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ]
                  : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 14, color: selected ? Colors.white : slateColor(context)),
            const SizedBox(width: 5),
            Text(
              label,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: selected ? Colors.white : inkColor(context),
              ),
            ),
            const SizedBox(width: 5),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
              decoration: BoxDecoration(
                color:
                    selected
                        ? Colors.white.withValues(alpha: 0.25)
                        : elevatedColor(context),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                '$count',
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w800,
                  color: selected ? Colors.white : slateColor(context),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _EmptyActivities extends StatelessWidget {
  final ActivityFilter filter;
  final VoidCallback onRefresh;

  const _EmptyActivities({required this.filter, required this.onRefresh});

  @override
  Widget build(BuildContext context) {
    final catName = switch (filter) {
      ActivityFilter.all => 'aktivitas',
      ActivityFilter.inbound => 'inspeksi dok',
      ActivityFilter.movement => 'mutasi stok',
      ActivityFilter.rack => 'penataan rak & opname',
      ActivityFilter.attendance => 'absensi staf',
    };

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 28),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: brandSoftColor(context),
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.history_toggle_off,
                size: 28,
                color: brandTextColor(context),
              ),
            ),
            const SizedBox(height: 12),
            Text(
              context.t('activity.emptyCategory', {'category': catName}),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: inkColor(context),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              context.t('activity.emptyAutoDesc'),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w500,
                color: mutedColor(context),
              ),
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: brandTextColor(context),
                side: BorderSide(color: brandSoftBorderColor(context)),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed: onRefresh,
              icon: const Icon(Icons.refresh, size: 14),
              label: Text(
                context.t('common.reload'),
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ActivityMeta {
  final String categoryTag;
  final IconData icon;
  final Color primaryColor;
  final Color bgColor;
  final Color borderColor;

  const _ActivityMeta({
    required this.categoryTag,
    required this.icon,
    required this.primaryColor,
    required this.bgColor,
    required this.borderColor,
  });
}

_ActivityMeta _getActivityMeta(Activity a) {
  final t = a.title.toLowerCase();
  final d = a.detail.toLowerCase();
  if (t.contains('outbound') ||
      t.contains('picking') ||
      d.contains('out-')) {
    return const _ActivityMeta(
      categoryTag: 'OUTBOUND',
      icon: Icons.upload_rounded,
      primaryColor: Color(0xffb45309),
      bgColor: Color(0xfffffbeb),
      borderColor: Color(0xfffde68a),
    );
  }
  if (t.contains('inspeksi') ||
      t.contains('inbound') ||
      d.contains('inb-') ||
      a.barcodes.isNotEmpty) {
    return const _ActivityMeta(
      categoryTag: 'INBOUND',
      icon: Icons.download_rounded,
      primaryColor: forest,
      bgColor: Color(0xfff0fdf4),
      borderColor: Color(0xffbbf7d0),
    );
  }
  if (a.kind == MovementKind.stockIn || t.contains('stok masuk')) {
    return const _ActivityMeta(
      categoryTag: 'STOK MASUK',
      icon: Icons.arrow_downward,
      primaryColor: Color(0xff16a34a),
      bgColor: Color(0xfff0fdf4),
      borderColor: Color(0xffbbf7d0),
    );
  }
  if (a.kind == MovementKind.stockOut || t.contains('stok keluar')) {
    return const _ActivityMeta(
      categoryTag: 'STOK KELUAR',
      icon: Icons.arrow_upward,
      primaryColor: Color(0xffdc2626),
      bgColor: Color(0xfffff1f2),
      borderColor: Color(0xfffecdd3),
    );
  }
  if (a.kind == MovementKind.putaway || t.contains('putaway')) {
    return const _ActivityMeta(
      categoryTag: 'PUTAWAY RAK',
      icon: Icons.move_to_inbox_outlined,
      primaryColor: brand,
      bgColor: brandSoft,
      borderColor: brandSoftBorder,
    );
  }
  if (a.kind == MovementKind.rackCount ||
      t.contains('opname') ||
      t.contains('verifikasi')) {
    return const _ActivityMeta(
      categoryTag: 'OPNAME RAK',
      icon: Icons.inventory_2_outlined,
      primaryColor: Color(0xff0284c7),
      bgColor: Color(0xfff0f9ff),
      borderColor: Color(0xffbae6fd),
    );
  }
  if (t.contains('discrepancy') || t.contains('selisih')) {
    return const _ActivityMeta(
      categoryTag: 'SELISIH STOK',
      icon: Icons.warning_amber_rounded,
      primaryColor: Color(0xffd97706),
      bgColor: Color(0xfffffbeb),
      borderColor: Color(0xfffde68a),
    );
  }
  if (t.contains('check-in') ||
      t.contains('check-out') ||
      t.contains('absensi')) {
    return const _ActivityMeta(
      categoryTag: 'ABSENSI STAF',
      icon: Icons.access_time_rounded,
      primaryColor: Color(0xff4f46e5),
      bgColor: Color(0xffeef2ff),
      borderColor: Color(0xffc7d2fe),
    );
  }
  return const _ActivityMeta(
    categoryTag: 'AKTIVITAS',
    icon: Icons.history,
    primaryColor: brandSlate,
    bgColor: Color(0xfff8fafc),
    borderColor: line,
  );
}

class _ActivityCard extends StatelessWidget {
  final Activity activity;
  final bool isLast;

  const _ActivityCard({required this.activity, required this.isLast});

  String _formatTimestamp(DateTime dt) {
    final now = DateTime.now();
    final isToday =
        dt.year == now.year && dt.month == now.month && dt.day == now.day;
    final yesterday = now.subtract(const Duration(days: 1));
    final isYesterday =
        dt.year == yesterday.year &&
        dt.month == yesterday.month &&
        dt.day == yesterday.day;

    final timeStr = clock(dt);
    if (isToday) return timeStr;
    if (isYesterday) return 'Kemarin • $timeStr';
    return '${dt.day}/${dt.month} • $timeStr';
  }

  Widget _buildStatusBadge(Activity a) {
    final t = a.title.toLowerCase();
    if (t.contains('inspeksi')) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: amber,
          borderRadius: BorderRadius.circular(12),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.schedule, size: 12, color: Colors.white),
            SizedBox(width: 4),
            Text(
              'Menunggu Review & ACC Manager',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w800,
                color: Colors.white,
              ),
            ),
          ],
        ),
      );
    }
    if (t.contains('discrepancy') || t.contains('selisih')) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: const Color(0xfffff1f2),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xfffecdd3)),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.error_outline, size: 12, color: Color(0xffdc2626)),
            SizedBox(width: 4),
            Text(
              'Menunggu Tindak Lanjut Manager',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w800,
                color: Color(0xffdc2626),
              ),
            ),
          ],
        ),
      );
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: brand,
        borderRadius: BorderRadius.circular(12),
      ),
      child: const Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.check_circle_outline, size: 12, color: Colors.white),
          SizedBox(width: 4),
          Text(
            'Tercatat di Database',
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: Colors.white,
            ),
          ),
        ],
      ),
    );
  }

  String _extractHighlightTitle(Activity a) {
    final codeMatch = RegExp(
      r'\b(?:INB|OUT|PO|ADJ|MOV|RACK)-[A-Z0-9-]+\b',
      caseSensitive: false,
    ).firstMatch('${a.detail} ${a.title}');
    if (codeMatch != null) return codeMatch.group(0)!.toUpperCase();
    return a.title;
  }

  String _formatDuration(DateTime start, DateTime end) {
    final diff = end.difference(start);
    if (diff.inSeconds < 60) return '${diff.inSeconds} detik';
    final mins = diff.inMinutes;
    final secs = diff.inSeconds % 60;
    if (mins < 60) return secs > 0 ? '${mins}m ${secs}d' : '$mins menit';
    final hrs = diff.inHours;
    final remMins = mins % 60;
    return '${hrs}j ${remMins}m';
  }

  void _showActivityDetailSheet(
    BuildContext context,
    Activity a,
    _ActivityMeta meta,
  ) {
    final highlight = _extractHighlightTitle(a);
    final finishedAt = a.completedAt ?? a.time;
    final displayRacks = List<String>.from(a.racks);
    if (displayRacks.isEmpty) {
      final ws = context.read<WarehouseState>();
      for (final sh in ws.inboundShipments) {
        if (sh.inboundNumber.toUpperCase() == highlight.toUpperCase()) {
          for (final it in sh.items) {
            final m = RegExp(r'Putaway:\s*(.+)$').firstMatch(it.notes);
            if (m != null) {
              for (final part in m.group(1)!.split(',')) {
                final cleaned = part.trim();
                if (cleaned.isNotEmpty && !displayRacks.contains(cleaned)) {
                  displayRacks.add(cleaned);
                }
              }
            }
          }
        }
      }
      for (final sh in ws.outboundShipments) {
        if (sh.outboundNumber.toUpperCase() == highlight.toUpperCase()) {
          final m = RegExp(r'Picking:\s*(.+)$').firstMatch(sh.notes ?? '');
          if (m != null) {
            for (final part in m.group(1)!.split(',')) {
              final cleaned = part.trim();
              if (cleaned.isNotEmpty && !displayRacks.contains(cleaned)) {
                displayRacks.add(cleaned);
              }
            }
          }
        }
      }
    }
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: surfaceColor(context),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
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
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: meta.primaryColor,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(meta.icon, size: 12, color: Colors.white),
                        const SizedBox(width: 4),
                        Text(
                          meta.categoryTag,
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Spacer(),
                  Text(
                    _formatTimestamp(a.time),
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: mutedColor(ctx),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                highlight,
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                  color: inkColor(ctx),
                ),
              ),
              if (highlight != a.title) ...[
                const SizedBox(height: 2),
                Text(
                  a.title,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: slateColor(ctx),
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: elevatedColor(ctx),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: borderColor(ctx)),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'MULAI KERJA',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: mutedColor(ctx),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          a.startedAt != null ? clock(a.startedAt!) : '-',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: inkColor(ctx),
                          ),
                        ),
                      ],
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'SELESAI',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: mutedColor(ctx),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          clock(finishedAt),
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: inkColor(ctx),
                          ),
                        ),
                      ],
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          'DURASI',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: mutedColor(ctx),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          a.startedAt != null
                              ? _formatDuration(a.startedAt!, finishedAt)
                              : '-',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: brandTextColor(ctx),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (a.barcodes.isNotEmpty) ...[
                const SizedBox(height: 14),
                Text(
                  context.t('activity.scannedBarcodesCount', {
                    'count': a.barcodes.length,
                  }),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: inkColor(ctx),
                  ),
                ),
                const SizedBox(height: 8),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 160),
                  child: SingleChildScrollView(
                    child: Column(
                      children: a.barcodes
                          .map(
                            (bc) => Container(
                              width: double.infinity,
                              margin: const EdgeInsets.only(bottom: 6),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: brandFillColor(ctx),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                '║▌║ $bc',
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                  fontFamily: 'monospace',
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          )
                          .toList(),
                    ),
                  ),
                ),
              ],
              if (displayRacks.isNotEmpty) ...[
                const SizedBox(height: 14),
                Text(
                  'Rak yang Diisi / Diambil (${displayRacks.length})',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: inkColor(ctx),
                  ),
                ),
                const SizedBox(height: 8),
                Column(
                  children: displayRacks.map((r) {
                    final parts = r.split('=');
                    final rackCode = parts[0].trim();
                    final qtyText =
                        parts.length > 1 ? '${parts[1].trim()} unit' : null;
                    return Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: elevatedColor(ctx),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: borderColor(ctx)),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.shelves,
                            size: 16,
                            color: brandTextColor(ctx),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              rackCode,
                              style: TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: inkColor(ctx),
                              ),
                            ),
                          ),
                          if (qtyText != null)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: brandFillColor(ctx),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                qtyText,
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: 14),
              _buildStatusBadge(a),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final a = activity;
    final meta = _getActivityMeta(a);
    final highlightTitle = _extractHighlightTitle(a);

    return Container(
      margin: EdgeInsets.only(bottom: isLast ? 0 : 12),
      decoration: BoxDecoration(
        color: elevatedColor(context),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor(context)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => _showActivityDetailSheet(context, a, meta),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Header Bar: Tag Kategori + Waktu
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: meta.primaryColor,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(meta.icon, size: 12, color: Colors.white),
                          const SizedBox(width: 4),
                          Text(
                            meta.categoryTag,
                            style: const TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: Colors.white,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Spacer(),
                    Text(
                      _formatTimestamp(a.time),
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: Color(0xff94a3b8),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                // Highlight Kode Dokumen / Judul
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Expanded(
                      child: Text(
                        highlightTitle,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: inkColor(context),
                          letterSpacing: -0.2,
                        ),
                      ),
                    ),
                    if (a.quantity > 0) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: a.kind == MovementKind.stockOut ? danger : brand,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '${a.kind == MovementKind.stockOut ? "-" : "+"}${formatNumber(a.quantity)} Unit',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 10),

                // Status Badge Footer
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Flexible(child: _buildStatusBadge(a)),
                    Icon(
                      Icons.chevron_right_rounded,
                      size: 18,
                      color: mutedColor(context),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ==========================================
// LEGACY COMPATIBILITY HELPERS
// (Preserved for compatibility with existing tests/references)
// ==========================================

class SectionHeading extends StatelessWidget {
  final String title, subtitle;
  final IconData? icon;
  final Widget? trailing;
  const SectionHeading(
    this.title,
    this.subtitle,
    this.icon, {
    super.key,
    this.trailing,
  });
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Row(
      children: [
        if (icon != null) ...[
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: brandSoft,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: brandSoftBorder),
            ),
            child: Icon(icon!, size: 20, color: brand),
          ),
          const SizedBox(width: 10),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.2,
                  color: brandInk,
                ),
              ),
              if (subtitle.isNotEmpty)
                Text(
                  subtitle,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                ),
            ],
          ),
        ),
        if (trailing != null) trailing!,
      ],
    ),
  );
}

class AuditEntries extends StatelessWidget {
  final List<Activity> entries;
  const AuditEntries(this.entries, {super.key});
  @override
  Widget build(BuildContext context) {
    if (entries.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 24),
        child: Center(
          child: Text(
            'Belum ada riwayat aktivitas stok untuk akun ini.',
            style: TextStyle(fontSize: 12, color: muted),
          ),
        ),
      );
    }
    return Column(
      children: [
        for (var i = 0; i < entries.length; i++)
          _ActivityCard(activity: entries[i], isLast: i == entries.length - 1),
      ],
    );
  }
}

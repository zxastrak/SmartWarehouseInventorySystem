import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../state/warehouse_state.dart';
import '../models/models.dart';
import '../widgets/ui.dart';
import '../i18n/app_i18n.dart';
import '../core/app_theme.dart';
import 'stock_flows.dart';

class StockScreen extends StatefulWidget {
  const StockScreen({super.key});
  @override
  State<StockScreen> createState() => _StockScreenState();
}

class _StockScreenState extends State<StockScreen> {
  late TextEditingController search;
  int _subTab = 0; // 0 = Stok, 1 = Rak
  String? _expandedRackCode;
  String? _expandedCompartmentKey;

  @override
  void initState() {
    super.initState();
    search = TextEditingController(text: context.read<WarehouseState>().search);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        final state = context.read<WarehouseState>();
        state.loadFromApi();
      }
    });
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final items = s.filteredItems;
    final hasFilter = s.filter.active;
    final isFilteringOrSearching = s.search.trim().isNotEmpty || hasFilter;
    final topPadding = MediaQuery.paddingOf(context).top + 72;
    return RefreshIndicator(
      onRefresh: () => s.loadFromApi(),
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
        SliverPadding(
          padding: EdgeInsets.fromLTRB(16, topPadding, 16, 8),
          sliver: SliverToBoxAdapter(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 8, bottom: 16),
                  child: Text(
                    context.t('stock.title'),
                    style: TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.3,
                      color: inkColor(context),
                    ),
                  ),
                ),

                // Ringkasan stok hari ini
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: _StockMetric(
                        context.t('stock.safeStock'),
                        '${s.safePercent.toStringAsFixed(1)}%',
                        mint,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _StockMetric(
                        context.t('stock.putaway'),
                        '${s.inflow}',
                        mint,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _StockMetric(
                        context.t('stock.dispatching'),
                        '${s.outflow}',
                        danger,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),

                // Search + filter + scan
                Row(
                  children: [
                    Expanded(
                      child: SizedBox(
                        height: 48,
                        child: TextField(
                          controller: search,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                            color: inkColor(context),
                          ),
                          onChanged: s.setSearch,
                          decoration: InputDecoration(
                            fillColor: surfaceColor(context),
                            hintText: context.t('stock.searchPlaceholder'),
                            contentPadding: const EdgeInsets.symmetric(
                              vertical: 12,
                              horizontal: 16,
                            ),
                            prefixIcon: Icon(
                              Icons.search,
                              size: 20,
                              color: mutedColor(context),
                            ),
                            suffixIcon:
                                search.text.isEmpty
                                    ? null
                                    : IconButton(
                                      icon: const Icon(Icons.close, size: 18),
                                      onPressed: () {
                                        search.clear();
                                        s.setSearch('');
                                      },
                                    ),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(28),
                              borderSide: BorderSide(color: controlBorderColor(context)),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(28),
                              borderSide: BorderSide(color: controlBorderColor(context)),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(28),
                              borderSide: BorderSide(
                                color: brandTextColor(context),
                                width: 1.8,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    // Tombol filter: lingkaran adaptif tema
                    SizedBox(
                      width: 48,
                      height: 48,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          padding: EdgeInsets.zero,
                          minimumSize: Size.zero,
                          backgroundColor: surfaceColor(context),
                          foregroundColor: brandTextColor(context),
                          side: BorderSide(
                            color: controlBorderColor(context),
                            width: 1,
                          ),
                          shape: const CircleBorder(),
                        ),
                        onPressed: () => flowSheet(context, const FilterFlow()),
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: [
                            const Icon(Icons.filter_alt_outlined, size: 22),
                            if (hasFilter)
                              Positioned(
                                top: -3,
                                right: -3,
                                child: Container(
                                  width: 9,
                                  height: 9,
                                  decoration: const BoxDecoration(
                                    color: danger,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // Sub-page Switcher: Stok | Rak
                Container(
                  height: 44,
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: elevatedColor(context),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: borderColor(context)),
                  ),
                  child: Row(
                    children: [
                      for (int idx = 0; idx < 2; idx++)
                        Expanded(
                          child: InkWell(
                            borderRadius: BorderRadius.circular(9),
                            onTap: () => setState(() => _subTab = idx),
                            child: Container(
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: _subTab == idx
                                    ? brandFillColor(context)
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(9),
                              ),
                              child: Text(
                                idx == 0
                                    ? context.t('stock.tabStock')
                                    : '${context.t('stock.tabRack')} (${_buildRackSummaries(s).length})',
                                style: TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                  color: _subTab == idx
                                      ? Colors.white
                                      : slateColor(context),
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                if (_subTab == 0 && hasFilter)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '${formatNumber(items.length)} matching products',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: muted,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () => s.applyFilter(const StockFilter()),
                          child: const Text('Hapus Filter'),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
        if (_subTab == 1) ..._buildRackSlivers(context, s)
        else if (items.isEmpty)
          if (isFilteringOrSearching)
            const SliverPadding(
              padding: EdgeInsets.fromLTRB(16, 0, 16, 100),
              sliver: SliverToBoxAdapter(
                child: Panel(
                  child: Text(
                    'Maaf, tidak ada yang sesuai dengan filter atau pencarianmu',
                    style: TextStyle(
                      color: muted,
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ),
            )
          else
            const SliverToBoxAdapter(
              child: SizedBox(height: 100),
            )
        else
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 100),
            sliver: SliverList.builder(
              itemCount: items.length,
              itemBuilder: (context, index) {
                final i = items[index];
                return StockCard(
                  i,
                  onTap: () => flowSheet(context, _StockDetail(sku: i.sku)),
                );
              },
            ),
          ),
      ],
    ),
  );
}

  List<_RackSummary> _buildRackSummaries(WarehouseState s) {
    final map = <String, _RackSummary>{};
    final layoutRacks =
        (s.activeWarehouseLayout?['racks'] as List?)?.cast<Map<String, dynamic>>() ??
        const [];
    for (final r in layoutRacks) {
      if (r['retired_at'] != null) continue;
      final code = (r['rack_code'] ?? '').toString().trim().toUpperCase();
      if (code.isEmpty) continue;
      final zone = (r['zone_name'] ?? r['zone_code'] ?? 'Utama').toString();
      map[code] = _RackSummary(code: code, zone: zone);
    }

    for (final item in s.items) {
      for (final rc in item.rackCounts.entries) {
        final rawCode = rc.key.trim().toUpperCase();
        if (rawCode.isEmpty || rc.value <= 0) continue;
        // Cocokkan ke kode rak induk jika berupa kode slot (misal R-01-B01-L01-P01 -> R-01)
        String targetKey = rawCode;
        if (!map.containsKey(targetKey)) {
          for (final k in map.keys) {
            if (rawCode.startsWith('$k-')) {
              targetKey = k;
              break;
            }
          }
        }
        final entry = map.putIfAbsent(
          targetKey,
          () => _RackSummary(code: targetKey, zone: 'Gudang'),
        );
        entry.totalUnits += rc.value;
        entry.items.add(_RackItemQty(item: item, qty: rc.value, slotCode: rawCode));
      }
    }

    final list = map.values.toList()
      ..sort((a, b) => a.code.compareTo(b.code));
    final q = s.search.trim().toLowerCase();
    if (q.isEmpty) return list;
    return list.where((r) {
      if (r.code.toLowerCase().contains(q) || r.zone.toLowerCase().contains(q)) {
        return true;
      }
      return r.items.any((it) =>
          it.item.name.toLowerCase().contains(q) ||
          it.item.sku.toLowerCase().contains(q) ||
          it.slotCode.toLowerCase().contains(q));
    }).toList();
  }

  List<Widget> _buildRackSlivers(BuildContext context, WarehouseState s) {
    final racks = _buildRackSummaries(s);
    if (racks.isEmpty) {
      return [
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 100),
          sliver: SliverToBoxAdapter(
            child: Panel(
              child: Text(
                s.search.trim().isNotEmpty
                    ? context.t('stock.noMatch')
                    : context.t('stock.rackEmpty'),
                style: TextStyle(
                  color: mutedColor(context),
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ),
        ),
      ];
    }

    return [
      SliverPadding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 100),
        sliver: SliverList.builder(
          itemCount: racks.length,
          itemBuilder: (context, index) {
            final r = racks[index];
            final isExpanded = _expandedRackCode == r.code;
            final isOccupied = r.totalUnits > 0;
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(
                color: surfaceColor(context),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: isExpanded ? brandTextColor(context) : borderColor(context),
                  width: isExpanded ? 1.5 : 1.0,
                ),
              ),
              child: Column(
                children: [
                  InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => setState(() {
                      _expandedRackCode = isExpanded ? null : r.code;
                    }),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          Container(
                            width: 40,
                            height: 40,
                            decoration: BoxDecoration(
                              color: isOccupied
                                  ? brandSoftColor(context)
                                  : elevatedColor(context),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(
                              Icons.shelves,
                              size: 20,
                              color: isOccupied
                                  ? brandTextColor(context)
                                  : mutedColor(context),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  r.code,
                                  style: TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w800,
                                    color: inkColor(context),
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '${r.zone} • ${isOccupied ? '${r.totalUnits} unit (${r.items.length} item)' : 'Kosong'}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: isOccupied
                                        ? brandTextColor(context)
                                        : mutedColor(context),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Icon(
                            isExpanded
                                ? Icons.keyboard_arrow_up_rounded
                                : Icons.keyboard_arrow_down_rounded,
                            color: mutedColor(context),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (isExpanded)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Divider(height: 1, color: borderColor(context)),
                          const SizedBox(height: 10),
                          if (r.items.isEmpty)
                            Text(
                              'Belum ada barang tersimpan di rak ini.',
                              style: TextStyle(
                                fontSize: 12,
                                color: mutedColor(context),
                              ),
                            )
                          else ...[
                            for (final entry in _groupByCompartment(r.code, r.items)) ...[
                              Builder(
                                builder: (context) {
                                  final compKey = '${r.code}::${entry.label}';
                                  final isCompExpanded =
                                      _expandedCompartmentKey == compKey;
                                  return Container(
                                    margin: const EdgeInsets.only(bottom: 8),
                                    decoration: BoxDecoration(
                                      color: elevatedColor(context),
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(
                                        color: isCompExpanded
                                            ? brandTextColor(context)
                                            : borderColor(context),
                                      ),
                                    ),
                                    child: Column(
                                      children: [
                                        InkWell(
                                          borderRadius:
                                              BorderRadius.circular(10),
                                          onTap: () => setState(() {
                                            _expandedCompartmentKey =
                                                isCompExpanded ? null : compKey;
                                          }),
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 10,
                                              vertical: 9,
                                            ),
                                            child: Row(
                                              children: [
                                                Icon(
                                                  Icons.grid_view_rounded,
                                                  size: 15,
                                                  color:
                                                      brandTextColor(context),
                                                ),
                                                const SizedBox(width: 8),
                                                Expanded(
                                                  child: Text(
                                                    entry.label,
                                                    style: TextStyle(
                                                      fontSize: 12.5,
                                                      fontWeight:
                                                          FontWeight.w800,
                                                      color: inkColor(context),
                                                    ),
                                                  ),
                                                ),
                                                Text(
                                                  '${entry.totalUnits} unit • ${entry.items.length} item',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.w700,
                                                    color:
                                                        brandTextColor(context),
                                                  ),
                                                ),
                                                const SizedBox(width: 4),
                                                Icon(
                                                  isCompExpanded
                                                      ? Icons
                                                          .keyboard_arrow_up_rounded
                                                      : Icons
                                                          .keyboard_arrow_down_rounded,
                                                  size: 18,
                                                  color: mutedColor(context),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                        if (isCompExpanded)
                                          Padding(
                                            padding: const EdgeInsets.fromLTRB(
                                              10,
                                              0,
                                              10,
                                              10,
                                            ),
                                            child: Column(
                                              children: [
                                                Divider(
                                                  height: 1,
                                                  color: borderColor(context),
                                                ),
                                                const SizedBox(height: 8),
                                                for (final it in entry.items)
                                                  Padding(
                                                    padding:
                                                        const EdgeInsets.only(
                                                      bottom: 6,
                                                    ),
                                                    child: Row(
                                                      children: [
                                                        Expanded(
                                                          child: Column(
                                                            crossAxisAlignment:
                                                                CrossAxisAlignment
                                                                    .start,
                                                            children: [
                                                              Text(
                                                                it.item.name,
                                                                style:
                                                                    TextStyle(
                                                                  fontSize:
                                                                      12.5,
                                                                  fontWeight:
                                                                      FontWeight
                                                                          .w700,
                                                                  color:
                                                                      inkColor(
                                                                    context,
                                                                  ),
                                                                ),
                                                              ),
                                                              Text(
                                                                '${it.item.sku} • ${it.slotCode}',
                                                                style:
                                                                    TextStyle(
                                                                  fontSize: 11,
                                                                  color:
                                                                      mutedColor(
                                                                    context,
                                                                  ),
                                                                ),
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                        Text(
                                                          '${it.qty} ${it.item.unit}',
                                                          style: TextStyle(
                                                            fontSize: 12.5,
                                                            fontWeight:
                                                                FontWeight.w800,
                                                            color:
                                                                brandTextColor(
                                                              context,
                                                            ),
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
                                },
                              ),
                            ],
                          ],
                        ],
                      ),
                    ),
                ],
              ),
            );
          },
        ),
      ),
    ];
  }
  List<_CompartmentGroup> _groupByCompartment(
    String rackCode,
    List<_RackItemQty> items,
  ) {
    final groups = <String, _CompartmentGroup>{};
    for (final it in items) {
      final label = _extractCompartmentLabel(rackCode, it.slotCode);
      final g = groups.putIfAbsent(label, () => _CompartmentGroup(label: label));
      g.totalUnits += it.qty;
      g.items.add(it);
    }
    return groups.values.toList()..sort((a, b) => a.label.compareTo(b.label));
  }

  String _extractCompartmentLabel(String rackCode, String slotCode) {
    final normalizedSlot = slotCode.trim().toUpperCase();
    final prefix = '${rackCode.trim().toUpperCase()}-';
    final remainder = normalizedSlot.startsWith(prefix)
        ? normalizedSlot.substring(prefix.length)
        : normalizedSlot;
    if (remainder.isEmpty || normalizedSlot == rackCode.trim().toUpperCase()) {
      return 'Umum';
    }
    final parts = remainder.split('-').where((p) => p.isNotEmpty).toList();
    if (parts.length >= 4) {
      return 'Kompartemen ${parts[1]}';
    }
    if (parts.isNotEmpty) {
      return 'Kompartemen ${parts.first}';
    }
    return 'Umum';
  }
}

class _CompartmentGroup {
  final String label;
  int totalUnits = 0;
  final List<_RackItemQty> items = [];

  _CompartmentGroup({required this.label});
}

class _RackSummary {
  final String code;
  final String zone;
  int totalUnits = 0;
  final List<_RackItemQty> items = [];

  _RackSummary({required this.code, required this.zone});
}

class _RackItemQty {
  final StockItem item;
  final int qty;
  final String slotCode;

  const _RackItemQty({
    required this.item,
    required this.qty,
    required this.slotCode,
  });
}

class _StockMetric extends StatelessWidget {
  final String label, value;
  final Color color;
  const _StockMetric(this.label, this.value, this.color);

  @override
  Widget build(BuildContext context) => Panel(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(
            value,
            maxLines: 1,
            style: TextStyle(
              fontSize: 26,
              letterSpacing: -0.5,
              color: isDarkMode(context)
                  ? (color == danger ? dangerTextColor(context) : brandTextColor(context))
                  : color,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
        const SizedBox(height: 4),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(
            label,
            maxLines: 1,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: slateColor(context),
            ),
          ),
        ),
      ],
    ),
  );
}

class _StockDetail extends StatelessWidget {
  final String sku;
  const _StockDetail({required this.sku});
  @override
  Widget build(BuildContext context) => StockDetailsFlow(sku: sku);
}

class FilterFlow extends StatefulWidget {
  const FilterFlow({super.key});

  @override
  State<FilterFlow> createState() => _FilterFlowState();
}

class _FilterFlowState extends State<FilterFlow> {
  late Set<StockStatus> statuses;
  late String zone, sort;

  @override
  void initState() {
    super.initState();
    final f = context.read<WarehouseState>().filter;
    statuses = {...f.statuses};
    zone = f.zone;
    sort = f.sort;
  }

  @override
  Widget build(BuildContext context) => FlowBody(
    title: 'Filter Stok Barang',
    subtitle: 'Saring stok berdasarkan status dan lokasi rak',
    children: [
      const _FilterLabel(
        'STATUS KESEHATAN STOK',
        Icons.health_and_safety_outlined,
      ),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          StockStatus.critical,
          StockStatus.discrepancy,
          StockStatus.safe,
        ].map((status) {
          final selected = statuses.contains(status);
          final label = switch (status) {
            StockStatus.critical => 'Kritis / Menipis',
            StockStatus.discrepancy => 'Selisih Stok',
            StockStatus.safe => 'Stok Aman',
            _ => '',
          };
          return SizedBox(
            width: 157,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, 42),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                backgroundColor:
                    selected ? statusColor(status) : Colors.white,
                side: BorderSide(
                  color: selected ? statusColor(status) : line,
                  width: 1.4,
                ),
              ),
              onPressed: () => setState(() {
                if (selected) {
                  statuses.remove(status);
                } else {
                  statuses.add(status);
                }
              }),
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: selected ? Colors.white : ink,
                ),
              ),
            ),
          );
        }).toList(),
      ),
      const SizedBox(height: 20),
      const _FilterLabel(
        'ZONA / LOKASI RAK',
        Icons.location_on_outlined,
      ),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children:
            ['All Zones', 'Zone A', 'Zone B', 'Zone C', 'Zone D']
                .map(
                  (z) => SizedBox(
                    width: 157,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 42),
                        backgroundColor: zone == z ? brand : Colors.white,
                        side: BorderSide(
                          color: zone == z ? brand : line,
                          width: 1.4,
                        ),
                      ),
                      onPressed: () => setState(() => zone = z),
                      child: Text(
                        z,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: zone == z ? Colors.white : ink,
                        ),
                      ),
                    ),
                  ),
                )
                .toList(),
      ),
      const SizedBox(height: 20),
      const _FilterLabel('URUTKAN BERDASARKAN', Icons.sort),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          ('Urgency', 'Paling Kritis'),
          ('SKU', 'Nama (A - Z)'),
        ]
            .map(
              (v) => SizedBox(
                width: 157,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, 42),
                    backgroundColor: sort == v.$1 ? brand : Colors.white,
                    side: BorderSide(
                      color: sort == v.$1 ? brand : line,
                      width: 1.4,
                    ),
                  ),
                  onPressed: () => setState(() => sort = v.$1),
                  child: Text(
                    v.$2,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: sort == v.$1 ? Colors.white : ink,
                    ),
                  ),
                ),
              ),
            )
            .toList(),
      ),
      const SizedBox(height: 14),
      Row(
        children: [
          Expanded(
            flex: 1,
            child: SizedBox(
              height: 48,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: danger,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(24),
                  ),
                ),
                onPressed: () => setState(() {
                  statuses.clear();
                  zone = 'All Zones';
                  sort = 'Urgency';
                }),
                child: const Text(
                  'Reset',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            flex: 2,
            child: SizedBox(
              height: 48,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: brand,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(24),
                  ),
                ),
                onPressed: () {
                  context.read<WarehouseState>().applyFilter(
                    StockFilter(
                      statuses: {...statuses},
                      zone: zone,
                      sort: sort,
                    ),
                  );
                  Navigator.pop(context);
                },
                child: const Text(
                  'Terapkan Filter',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    ],
  );
}

class _FilterLabel extends StatelessWidget {
  final String label;
  final IconData icon;
  const _FilterLabel(this.label, this.icon);
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Row(
      children: [
        Icon(icon, color: brand, size: 18),
        const SizedBox(width: 6),
        Text(
          label,
          style: const TextStyle(
            fontSize: 11,
            letterSpacing: .6,
            color: brandSlate,
            fontWeight: FontWeight.w800,
          ),
        ),
      ],
    ),
  );
}
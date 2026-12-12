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
                if (hasFilter)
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
        if (items.isEmpty)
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
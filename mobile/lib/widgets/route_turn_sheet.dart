import 'package:flutter/material.dart';
import '../core/app_theme.dart';
import '../state/warehouse_state.dart';
import '../utils/warehouse_pathfinder.dart';

class _TurnStep {
  final IconData icon;
  final String title;
  final String subtitle;

  const _TurnStep({
    required this.icon,
    required this.title,
    required this.subtitle,
  });
}

List<_TurnStep> _buildTurnStepsFromDirections(List<String> directions) {
  if (directions.isEmpty) {
    return const [
      _TurnStep(
        icon: Icons.info_outline_rounded,
        title: 'Rute tidak tersedia',
        subtitle: 'Pastikan titik asal dan tujuan berada di dalam denah gudang.',
      ),
    ];
  }

  return [
    for (int i = 0; i < directions.length; i++)
      _TurnStep(
        icon: i == 0
            ? Icons.trip_origin_rounded
            : (i == directions.length - 1
                ? Icons.flag_rounded
                : (directions[i].contains('Belok Kiri')
                    ? Icons.turn_left_rounded
                    : (directions[i].contains('Belok Kanan')
                        ? Icons.turn_right_rounded
                        : Icons.arrow_upward_rounded))),
        title: directions[i],
        subtitle: i == 0
            ? 'Titik awal'
            : (i == directions.length - 1
                ? 'Lokasi tujuan tercapai'
                : 'Langkah ${i + 1}'),
      ),
  ];
}

Future<void> showWarehouseTurnByTurnSheet(
  BuildContext context, {
  required WarehouseState state,
  required String? fromCode,
  required String? toCode,
}) async {
  if (fromCode == null ||
      fromCode.trim().isEmpty ||
      toCode == null ||
      toCode.trim().isEmpty) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Pilih titik Start dan Finish terlebih dahulu untuk melihat detail belokan.',
        ),
      ),
    );
    return;
  }

  final pathResult = WarehousePathfinder.findPath(
    layout: state.activeWarehouseLayout,
    fromCode: fromCode.trim().toUpperCase(),
    toCode: toCode.trim().toUpperCase(),
    storageLocations: state.warehouseStorageLocations,
  );

  final double? distMeters = pathResult.found ? pathResult.distanceMeters : null;
  final steps = _buildTurnStepsFromDirections(pathResult.directions);

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: surfaceColor(context),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
    ),
    builder: (ctx) {
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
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
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Detail Belokan Rute',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: inkColor(ctx),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${fromCode.toUpperCase()} → ${toCode.toUpperCase()}${distMeters != null ? ' • ${distMeters.toStringAsFixed(1)} m' : ''}',
                          style: TextStyle(
                            fontSize: 12,
                            color: mutedColor(ctx),
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(ctx),
                    icon: Icon(Icons.close_rounded, color: inkColor(ctx)),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(ctx).height * 0.45,
                ),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: steps.length,
                  separatorBuilder: (_, __) => Divider(
                    height: 1,
                    color: borderColor(ctx),
                  ),
                  itemBuilder: (_, idx) {
                    final st = steps[idx];
                    return ListTile(
                      dense: true,
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 2,
                      ),
                      leading: CircleAvatar(
                        radius: 16,
                        backgroundColor: brandSoftColor(ctx),
                        child: Icon(
                          st.icon,
                          size: 17,
                          color: brandTextColor(ctx),
                        ),
                      ),
                      title: Text(
                        st.title,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: inkColor(ctx),
                        ),
                      ),
                      subtitle: Text(
                        st.subtitle,
                        style: TextStyle(
                          fontSize: 11.5,
                          color: mutedColor(ctx),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}

import 'package:flutter_test/flutter_test.dart';
import 'package:susuno_mobile/utils/warehouse_pathfinder.dart';

void main() {
  final sampleLayout = <String, dynamic>{
    'warehouse': {
      'id': 1,
      'code': 'WH-MAIN',
      'name': 'Main Warehouse',
      'width_mm': 50000,
      'length_mm': 80000,
    },
    'aisles': [
      {
        'id': 1,
        'aisle_code': 'L-UTAMA',
        'name': 'Lorong Utama',
        'x_mm': 2000,
        'y_mm': 4000,
        'width_mm': 20000,
        'length_mm': 3500,
      },
      {
        'id': 2,
        'aisle_code': 'L-RAK-A',
        'name': 'Lorong Rak A',
        'x_mm': 11500,
        'y_mm': 4000,
        'width_mm': 5000,
        'length_mm': 6000,
      },
      {
        'id': 3,
        'aisle_code': 'L-SEMPIT',
        'name': 'Lorong Sempit',
        'x_mm': 20000,
        'y_mm': 4000,
        'width_mm': 1500,
        'length_mm': 10000,
      },
    ],
    'racks': [
      {
        'id': 10,
        'rack_code': 'R-01',
        'x_mm': 12000,
        'y_mm': 10000,
        'length_mm': 4000,
        'depth_mm': 1000,
        'rotation': 0,
        'bay_count': 4,
        'access_side': 'top',
      },
      {
        'id': 11,
        'rack_code': 'R-NARROW',
        'x_mm': 20000,
        'y_mm': 14000,
        'length_mm': 2000,
        'depth_mm': 1000,
        'rotation': 0,
        'bay_count': 2,
        'access_side': 'top',
      },
    ],
    'layout_objects': [
      {
        'id': 1,
        'object_type': 'dock',
        'name': 'Dok 1',
        'x_mm': 2000,
        'y_mm': 1000,
        'width_mm': 3000,
        'length_mm': 3000,
      },
    ],
  };

  test('WarehouseMatrix uses full 50cm grid without 120-cell clamp', () {
    final matrix = WarehouseMatrix.fromLayout(sampleLayout);
    expect(matrix.cols, 100);
    expect(matrix.rows, 160);
    // Sel di dalam lorong utama bernilai 1
    expect(matrix.isWalkable(matrix.toCol(5000), matrix.toRow(5500)), isTrue);
    // Sel di dalam rak bernilai 0
    expect(matrix.isWalkable(matrix.toCol(13000), matrix.toRow(10500)), isFalse);
  });

  test('WarehousePathfinder resolves dock and slot codes accurately', () {
    final dock = WarehousePathfinder.resolveLocation('DOK-01', sampleLayout);
    expect(dock, isNotNull);
    expect(dock!.nodeId, 'DOK-1');

    final slot = WarehousePathfinder.resolveLocation('R-01-B02-L01-P01', sampleLayout);
    expect(slot, isNotNull);
    expect(slot!.nodeId, 'R-01');
    expect(slot.bay, 2);
    expect(slot.level, 1);
    expect(slot.slot, 1);
  });

  test('WarehousePathfinder finds A* path only on walkable cells (1)', () {
    final result = WarehousePathfinder.findPath(
      layout: sampleLayout,
      fromCode: 'DOK-01',
      toCode: 'R-01-B02-L01-P01',
    );
    expect(result.found, isTrue);
    expect(result.waypointsMm.length, greaterThanOrEqualTo(2));
    expect(result.distanceMeters, greaterThan(0));
    expect(result.directions.first, contains('Dok 1'));
    expect(result.directions.last, contains('Rak R-01'));
  });

  test('Forklift mode rejects narrow aisles (< 3m)', () {
    final result = WarehousePathfinder.findPath(
      layout: sampleLayout,
      fromCode: 'DOK-01',
      toCode: 'R-NARROW',
      isForklift: true,
    );
    expect(result.found, isFalse);
    expect(result.errorMessage, isNotNull);
  });

  test('Same-aisle straight path has 0 turns and no 0.5m detour', () {
    final result = WarehousePathfinder.findPath(
      layout: sampleLayout,
      fromCode: 'R-01-B01-L01-P01',
      toCode: 'R-01-B04-L01-P01',
    );
    expect(result.found, isTrue);
    expect(result.turns, 0);
    expect(result.waypointsMm.length, 2);
  });

  test('PG layout multi-stop DOK-1 -> B -> C -> D', () {
    final pgLayout = <String, dynamic>{
      'warehouse': {
        'id': 1,
        'code': 'PG',
        'name': 'Pokoknya Gudang',
        'width_mm': 80000,
        'length_mm': 50000,
      },
      'aisles': [
        {'id': 1, 'name': 'Jalur Forklift', 'x_mm': 1000, 'y_mm': 31200, 'width_mm': 79000, 'length_mm': 3000},
        {'id': 2, 'name': 'Jalur Forklift', 'x_mm': 1000, 'y_mm': 15600, 'width_mm': 79000, 'length_mm': 3000},
        {'id': 3, 'name': 'Jalur Forklift', 'x_mm': 1000, 'y_mm': 0, 'width_mm': 3000, 'length_mm': 50000},
      ],
      'racks': [
        {'id': 1, 'rack_code': 'A', 'x_mm': 0, 'y_mm': 800, 'length_mm': 49200, 'depth_mm': 1000, 'rotation': 90},
        {'id': 2, 'rack_code': 'B', 'x_mm': 4800, 'y_mm': 0, 'length_mm': 15000, 'depth_mm': 2400, 'rotation': 90},
        {'id': 3, 'rack_code': 'C', 'x_mm': 4800, 'y_mm': 19000, 'length_mm': 11000, 'depth_mm': 2400, 'rotation': 90},
        {'id': 4, 'rack_code': 'D', 'x_mm': 4800, 'y_mm': 35000, 'length_mm': 15000, 'depth_mm': 2400, 'rotation': 90},
      ],
      'layout_objects': [
        {'id': 1, 'object_type': 'dock', 'name': 'Area Dok Bongkar Muat', 'x_mm': 70000, 'y_mm': 0, 'width_mm': 10000, 'length_mm': 15600},
        {'id': 2, 'object_type': 'dock', 'name': 'Area Dok Bongkar Muat', 'x_mm': 70000, 'y_mm': 34400, 'width_mm': 10000, 'length_mm': 15600},
      ],
    };
    final r1 = WarehousePathfinder.findPath(layout: pgLayout, fromCode: 'DOK-1', toCode: 'B');
    final r2 = WarehousePathfinder.findPath(layout: pgLayout, fromCode: 'B', toCode: 'C');
    final r3 = WarehousePathfinder.findPath(layout: pgLayout, fromCode: 'C', toCode: 'D');
    expect(r1.found, isTrue, reason: r1.errorMessage ?? '');
    expect(r2.found, isTrue, reason: r2.errorMessage ?? '');
    expect(r3.found, isTrue, reason: r3.errorMessage ?? '');
  });
}

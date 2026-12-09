import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:susuno_mobile/models/models.dart';
import 'package:susuno_mobile/screens/inbound_work_screen.dart';
import 'package:susuno_mobile/screens/warehouse_map_screen.dart';
import 'package:susuno_mobile/state/warehouse_state.dart';

void main() {
  testWidgets(
    'WarehouseMapScreen centers map in safe area and allows panning without snapping to top',
    (tester) async {
      tester.view.physicalSize = const Size(412, 860);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final state = WarehouseState();

      await tester.pumpWidget(
        ChangeNotifierProvider<WarehouseState>.value(
          value: state,
          child: const MaterialApp(
            home: WarehouseMapScreen(
              isTaskMode: true,
              taskBottomInset: 140,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final viewer = tester.widget<InteractiveViewer>(
        find.byType(InteractiveViewer),
      );
      final ctrl = viewer.transformationController!;
      final initialTy = ctrl.value.getTranslation().y;

      // Peta harus berada di bawah area kontrol atas (tidak menempel di y = 0)
      expect(initialTy, greaterThan(50.0));

      // Pan ke bawah lalu pastikan peta benar-benar bergeser dan tidak snap ke 0
      await tester.drag(find.byType(InteractiveViewer), const Offset(0, 80));
      await tester.pumpAndSettle();
      final pannedDownTy = ctrl.value.getTranslation().y;
      expect(pannedDownTy, greaterThan(initialTy));

      // Pan ke atas sedikit lalu pastikan tetap bisa digeser tanpa mengunci ke 0
      await tester.drag(find.byType(InteractiveViewer), const Offset(0, -40));
      await tester.pumpAndSettle();
      final pannedUpTy = ctrl.value.getTranslation().y;
      expect(pannedUpTy, lessThan(pannedDownTy));
      expect(pannedUpTy, greaterThan(20.0));

      // Zoom out lalu pastikan posisi peta tidak menempel di paling atas
      await tester.tap(find.byTooltip('Perkecil'));
      await tester.pumpAndSettle();
      final zoomedOutTy = ctrl.value.getTranslation().y;
      expect(zoomedOutTy, greaterThan(50.0));

      // Kontrol floating zoom harus berada di atas taskBottomInset (140)
      final zoomOutRect = tester.getRect(find.byTooltip('Perkecil'));
      expect(zoomOutRect.bottom, lessThanOrEqualTo(860 - 140));

      // Drag ekstrem ke kanan-bawah lalu kiri-atas: peta tidak boleh keluar jauh dari layar
      await tester.drag(find.byType(InteractiveViewer), const Offset(1000, 1000));
      await tester.pumpAndSettle();
      expect(ctrl.value.getTranslation().x, lessThan(412.0));
      expect(ctrl.value.getTranslation().y, lessThan(860.0 - 140.0));

      await tester.drag(find.byType(InteractiveViewer), const Offset(-1000, -1000));
      await tester.pumpAndSettle();
      expect(ctrl.value.getTranslation().x, greaterThan(-400.0));
      expect(ctrl.value.getTranslation().y, greaterThanOrEqualTo(50.0));

      await tester.pumpWidget(const SizedBox.shrink());
      state.dispose();
      await tester.pump();
    },
  );

  testWidgets(
    'InboundWorkScreen information sheet can be minimized by dragging handle or tapping',
    (tester) async {
      tester.view.physicalSize = const Size(412, 860);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final state = WarehouseState();
      final shipment = InboundShipmentModel(
        id: 1,
        inboundNumber: 'INB-TEST-001',
        supplierName: 'PT Test',
        scheduledDate: '2026-12-09',
        scheduledTime: '08:00',
        dock: 'D-01',
        status: 'Arrived',
        assignedStaff: 'Staf',
        units: 10,
        items: const [],
      );

      await tester.pumpWidget(
        ChangeNotifierProvider<WarehouseState>.value(
          value: state,
          child: MaterialApp(
            home: InboundWorkScreen(shipment: shipment),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final handleFinder = find.byKey(const ValueKey('inbound-sheet-handle'));
      final initialTop = tester.getTopLeft(handleFinder).dy;

      // Drag handle ke bawah untuk mengecilkan panel informasi
      await tester.drag(handleFinder, const Offset(0, 520));
      await tester.pumpAndSettle();
      final minimizedTop = tester.getTopLeft(handleFinder).dy;
      expect(minimizedTop, greaterThan(initialTop + 200.0));
      expect(minimizedTop, greaterThan(700.0));

      // Tap handle untuk membuka kembali panel
      await tester.tap(handleFinder);
      await tester.pumpAndSettle();
      final restoredTop = tester.getTopLeft(handleFinder).dy;
      expect(restoredTop, lessThan(minimizedTop - 150.0));

      await tester.pumpWidget(const SizedBox.shrink());
      state.dispose();
      await tester.pump();
    },
  );
}

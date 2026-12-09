import 'package:flutter/widgets.dart';

/// Observer rute global agar widget kamera langsung berhenti saat tertutupi halaman atau modal lain.
final RouteObserver<ModalRoute<dynamic>> appRouteObserver =
    RouteObserver<ModalRoute<dynamic>>();

/// Key navigator global untuk membuka modal/sheet dari overlay di atas MaterialApp.
final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

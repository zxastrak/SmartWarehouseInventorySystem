import 'package:flutter/widgets.dart';

/// Observer rute global agar widget kamera langsung berhenti saat tertutupi halaman atau modal lain.
final RouteObserver<ModalRoute<dynamic>> appRouteObserver =
    RouteObserver<ModalRoute<dynamic>>();

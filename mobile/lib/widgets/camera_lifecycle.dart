import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../core/app_route_observer.dart';
import 'web_camera_helper.dart';

/// Mengelola siklus hidup [MobileScannerController] agar kamera hanya menyala saat
/// rute aktif di layar, ticker hidup, aplikasi foreground, dan pemindaian tidak dijeda.
class CameraLifecycleGuard {
  final MobileScannerController controller;
  final RouteAware routeAware;

  bool _routeCurrent = true;
  bool _tickerEnabled = true;
  bool _paused = false;
  bool _deactivated = false;
  bool _disposed = false;
  bool _countedActive = false;
  bool _isRunning = false;
  bool _startScheduled = false;
  ModalRoute<dynamic>? _subscribedRoute;
  Future<void> _opQueue = Future<void>.value();

  CameraLifecycleGuard({
    required this.controller,
    required this.routeAware,
  });

  bool get isDisposed => _disposed;

  bool get _isAppResumed {
    final state = WidgetsBinding.instance.lifecycleState;
    return state == null || state == AppLifecycleState.resumed;
  }

  bool get shouldRun =>
      !_disposed &&
      !_deactivated &&
      !_paused &&
      _routeCurrent &&
      _tickerEnabled &&
      _isAppResumed;

  void attachContext(BuildContext context) {
    if (_disposed) return;
    _deactivated = false;
    final route = ModalRoute.of(context);
    if (route != _subscribedRoute) {
      if (_subscribedRoute != null) {
        appRouteObserver.unsubscribe(routeAware);
      }
      _subscribedRoute = route;
      if (route != null) {
        appRouteObserver.subscribe(routeAware, route);
      }
    }
    _routeCurrent = ModalRoute.isCurrentOf(context) ?? (route?.isCurrent ?? true);
    _tickerEnabled = TickerMode.valuesOf(context).enabled;
    sync();
  }

  void setPaused(bool value) {
    if (_paused == value) return;
    _paused = value;
    sync();
  }

  void onRouteCovered() {
    _routeCurrent = false;
    sync();
  }

  void onRouteUncovered() {
    _routeCurrent = true;
    sync();
  }

  void onAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      sync();
    } else if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      _enqueueStop();
    }
  }

  void onDeactivate() {
    _deactivated = true;
    _enqueueStop();
  }

  void retryStart() {
    if (!shouldRun) return;
    _enqueueStart(force: true);
  }

  void sync() {
    if (!shouldRun) {
      _enqueueStop();
      return;
    }
    if (_startScheduled) return;
    _startScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _startScheduled = false;
      if (!shouldRun) {
        _enqueueStop();
        return;
      }
      _enqueueStart();
    });
  }

  Future<void> stopNow() {
    _paused = true;
    return _enqueueStop();
  }

  void _acquireSlot() {
    if (!_countedActive) {
      _countedActive = true;
      acquireWebCameraSlot();
    }
  }

  void _releaseSlot() {
    if (_countedActive) {
      _countedActive = false;
      releaseWebCameraSlot();
    } else {
      stopWebMediaTracksIfIdle();
    }
  }

  void _enqueueStart({bool force = false}) {
    if (!shouldRun) return;
    _acquireSlot();
    _opQueue = _opQueue
        .then((_) async {
          if (!shouldRun) {
            await _stopController();
            return;
          }
          if (!_isRunning || force) {
            try {
              await controller.start();
              _isRunning = true;
            } catch (_) {}
          }
          if (!shouldRun) {
            await _stopController();
          }
        })
        .catchError((_) {});
  }

  Future<void> _enqueueStop() {
    _releaseSlot();
    final future = _opQueue
        .then((_) => _stopController())
        .catchError((_) {});
    _opQueue = future;
    return future;
  }

  Future<void> _stopController() async {
    try {
      await controller.stop();
    } catch (_) {}
    _isRunning = false;
    _releaseSlot();
  }

  void dispose() {
    _disposed = true;
    _subscribedRoute = null;
    appRouteObserver.unsubscribe(routeAware);
    _releaseSlot();
    unawaited(
      _opQueue
          .then((_) async {
            await _stopController();
            try {
              await controller.dispose();
            } catch (_) {}
            stopWebMediaTracksIfIdle();
          })
          .catchError((_) {}),
    );
  }
}

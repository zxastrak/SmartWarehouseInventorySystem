import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' show ThemeMode;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../models/models.dart';
import '../services/api_service.dart';
import '../services/notification_service.dart';
import '../services/background_notification_service.dart';
import '../services/connectivity_helper.dart';
import '../core/api_config.dart';

int _parseInt(dynamic val) {
  if (val == null) return 0;
  if (val is num) return val.toInt();
  return int.tryParse(val.toString()) ?? 0;
}

double _parseDouble(dynamic val) {
  if (val == null) return 0.0;
  if (val is num) return val.toDouble();
  return double.tryParse(val.toString()) ?? 0.0;
}

class WarehouseState extends ChangeNotifier {
  final staff = Staff();
  final ApiService api;
  WarehouseState({ApiService? apiService}) : api = apiService ?? ApiService() {
    _loadSavedTheme();
    checkConnectivity();
    _startConnectivityMonitoring();
  }

  Future<void> _loadSavedTheme() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString('susuno_theme');
      bool changed = false;
      if (saved == 'light' || saved == 'dark' || saved == 'system') {
        staff.themePreference = saved!;
        changed = true;
      }
      final savedContrast = prefs.getBool('susuno_high_contrast');
      if (savedContrast != null) {
        staff.highContrast = savedContrast;
        changed = true;
      }
      if (changed) notifyListeners();
    } catch (_) {}
  }

  ThemeMode get themeMode => switch (staff.themePreference) {
    'dark' => ThemeMode.dark,
    'system' => ThemeMode.system,
    _ => ThemeMode.light,
  };

  Future<void> setThemePreference(String pref) async {
    final normalized = (pref == 'dark' || pref == 'system') ? pref : 'light';
    staff.themePreference = normalized;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('susuno_theme', normalized);
    } catch (_) {}
  }

  bool loggedIn = false;
  bool isLoading = false;
  bool isBackendConnected = true;
  bool hasInternetConnection = true;
  ConnectionStatus connectionStatus = ConnectionStatus.online;
  bool get isOnline => isBackendConnected;
  String? token;
  String currentShift = 'Belum ada jadwal shift';
  DateTime? activeShiftStartAt;
  DateTime? activeShiftEndAt;
  DateTime? nextShiftStartAt;

  bool get canCheckInNow {
    if (currentShift.isEmpty || currentShift == 'Belum ada jadwal shift') {
      return false;
    }
    if (activeShiftStartAt == null) return true;
    final now = DateTime.now();
    final openAt = activeShiftStartAt!.subtract(const Duration(minutes: 5));
    if (now.isBefore(openAt)) return false;
    if (activeShiftEndAt != null && !now.isBefore(activeShiftEndAt!)) {
      return false;
    }
    return true;
  }

  bool get canCheckOutNow {
    if (!isCheckedIn) return false;
    if (activeShiftEndAt == null) return true;
    final now = DateTime.now();
    final openAt = activeShiftEndAt!.subtract(const Duration(hours: 1));
    if (now.isBefore(openAt)) return false;
    if (nextShiftStartAt != null && !now.isBefore(nextShiftStartAt!)) {
      return false;
    }
    return true;
  }

  String get checkInWindowLabel {
    if (activeShiftStartAt == null) return 'Geser untuk Check-in';
    final openAt = activeShiftStartAt!.subtract(const Duration(minutes: 5));
    final now = DateTime.now();
    if (now.isBefore(openAt)) return 'Check-in dibuka ${clock(openAt)}';
    if (activeShiftEndAt != null && !now.isBefore(activeShiftEndAt!)) {
      return 'Jam shift sudah berakhir';
    }
    return 'Geser untuk Check-in';
  }

  String get checkOutWindowLabel {
    if (activeShiftEndAt == null) return 'Geser untuk Check-out';
    final openAt = activeShiftEndAt!.subtract(const Duration(hours: 1));
    final now = DateTime.now();
    if (now.isBefore(openAt)) {
      return 'Check-out dibuka ${clock(openAt)}';
    }
    if (nextShiftStartAt != null && !now.isBefore(nextShiftStartAt!)) {
      return 'Batas check-out lewat';
    }
    return 'Geser untuk Check-out';
  }
  List<Map<String, dynamic>> tasks = [];
  List<Map<String, dynamic>> get pendingTasks =>
      tasks.where((t) {
        final st = (t['status'] ?? 'pending').toString().toLowerCase();
        return st != 'done' && st != 'completed' && st != 'cancelled';
      }).toList();
  List<Map<String, dynamic>> notifications = [];
  final Set<int> readNotificationIds = {};
  Timer? _notificationTimer;
  Timer? _connectivityTimer;
  StreamSubscription<bool>? _connectivitySub;
  bool _isFetchingApi = false;
  DateTime? _lastApiFetch;

  int get unreadNotificationCount {
    return notifications.where((n) {
      final id = _parseInt(n['id']);
      final st = (n['status'] ?? 'pending').toString().toLowerCase();
      final isInactive = st == 'done' || st == 'completed' || st == 'cancelled';
      return !isInactive && !readNotificationIds.contains(id);
    }).length;
  }

  void markNotificationsRead() {
    for (final n in notifications) {
      final id = _parseInt(n['id']);
      if (id > 0) readNotificationIds.add(id);
    }
    notifyListeners();
  }

  void markNotificationRead(int id) {
    readNotificationIds.add(id);
    notifyListeners();
  }

  void _startConnectivityMonitoring() {
    // 1. Pantau event online/offline asli dari browser (detik itu juga berubah)
    _connectivitySub?.cancel();
    _connectivitySub = browserConnectivityStream.listen((_) {
      checkConnectivity();
    });

    // 2. Heartbeat berkala setiap 12 detik untuk memantau server SUSUNO & internet
    _connectivityTimer?.cancel();
    _connectivityTimer = Timer.periodic(const Duration(seconds: 12), (_) {
      checkConnectivity();
    });
  }

  Future<ConnectionStatus> checkConnectivity({bool forceNotify = false}) async {
    bool internetOk = false;
    bool backendOk = false;

    final bool browserReportsOnline = !kIsWeb || checkBrowserOnline();

    if (browserReportsOnline) {
      final int buster = DateTime.now().millisecondsSinceEpoch;
      final results = await Future.wait([
        // Cek backend lokal SUSUNO
        http
            .get(Uri.parse('${ApiConfig.baseUrl}/app/latest?_t=$buster'))
            .timeout(const Duration(milliseconds: 2000))
            .then((res) => res.statusCode < 500)
            .catchError((_) => false),
        // Cek internet publik
        http
            .get(Uri.parse('https://dns.google/resolve?name=example.com&_t=$buster'))
            .timeout(const Duration(milliseconds: 2000))
            .then((res) => res.statusCode >= 200 && res.statusCode < 400)
            .catchError((_) => false),
      ]);

      backendOk = results[0];
      internetOk = results[1];
    }

    final ConnectionStatus newStatus;
    if (backendOk && internetOk) {
      newStatus = ConnectionStatus.online;
    } else if (internetOk && !backendOk) {
      newStatus = ConnectionStatus.serverOffline;
    } else if (!internetOk && backendOk) {
      newStatus = ConnectionStatus.localOnly;
    } else {
      newStatus = ConnectionStatus.offline;
    }

    final bool stateChanged = hasInternetConnection != internetOk ||
        isBackendConnected != backendOk ||
        connectionStatus != newStatus;

    hasInternetConnection = internetOk;
    isBackendConnected = backendOk;
    connectionStatus = newStatus;

    if (stateChanged || forceNotify) {
      notifyListeners();
    }

    if (backendOk && loggedIn && token != null && stateChanged) {
      unawaited(loadFromApi());
    }

    return newStatus;
  }

  final Set<int> _notifiedTaskIds = <int>{};

  Future<void> loadNotifications({bool silent = false}) async {
    if (token == null) return;
    try {
      final list = await api.getTaskNotifications(token!);
      if (list != null) {
        notifications = list;
        if (!isBackendConnected) {
          isBackendConnected = true;
        }

        // Tembakkan notifikasi asli Android ke Status Bar jika ada tugas baru
        for (final n in list) {
          final taskId = _parseInt(n['id']);
          final status = (n['status'] ?? '').toString().toUpperCase();
          if (taskId > 0 && status != 'DONE' && status != 'COMPLETED' && status != 'CANCELLED') {
            if (!_notifiedTaskIds.contains(taskId)) {
              _notifiedTaskIds.add(taskId);
              unawaited(BackgroundNotificationService.markTaskNotified(taskId));
              final title = (n['title'] ?? 'Tugas Baru dari Manajer').toString();
              final desc = (n['description'] ?? 'Tugas baru telah ditugaskan ke Anda.').toString();
              unawaited(
                NotificationService().showTaskNotification(
                  id: taskId,
                  title: 'SUSUNO: $title',
                  body: desc,
                  payload: taskId.toString(),
                ),
              );
            }
          }
        }

        if (!silent) {
          notifyListeners();
        }
      }
    } catch (e) {
      debugPrint('loadNotifications error: $e');
    }
  }

  void _startNotificationTimer() {
    _notificationTimer?.cancel();
    _notificationTimer = Timer.periodic(const Duration(seconds: 15), (_) async {
      await checkConnectivity();
      if (loggedIn && token != null && isBackendConnected) {
        loadNotifications();
      }
    });
  }

  int page = 0;
  bool openMapFromExternal = false;
  String? scanSku;
  ScanMode scanMode = ScanMode.single;
  MovementKind scanKind = MovementKind.stockIn;
  int? scanTaskId;
  dynamic scanInboundShipmentId;
  dynamic scanOutboundShipmentId;
  String? scanRack;
  int? scanQuantity;

  void openScanner(
    String sku, {
    ScanMode mode = ScanMode.single,
    MovementKind kind = MovementKind.stockIn,
    String? taskTitle,
    int? taskId,
    dynamic inboundShipmentId,
    dynamic outboundShipmentId,
    String? rack,
    int? quantity,
  }) {
    scanSku = sku;
    scanMode = mode;
    scanKind = kind;
    scanTaskId = taskId;
    scanInboundShipmentId = inboundShipmentId;
    scanOutboundShipmentId = outboundShipmentId;
    scanRack = rack;
    scanQuantity = quantity;
    page = 2;
    notifyListeners();
  }

  /// Beralih seketika ke mode Single Scan dan membersihkan konteks alur tugas/rak
  void switchToSingleScan() {
    scanSku = null;
    scanRack = null;
    scanQuantity = null;
    scanTaskId = null;
    scanInboundShipmentId = null;
    scanOutboundShipmentId = null;
    scanMode = ScanMode.single;
    page = 2;
    notifyListeners();
  }

  /// Memilih lokasi rak langsung dari denah peta gudang untuk dilihat di scanner
  void selectRackFromMap(String rackCode) {
    scanSku = null;
    scanRack = normalizeRackCode(rackCode);
    scanQuantity = null;
    scanTaskId = null;
    scanInboundShipmentId = null;
    scanOutboundShipmentId = null;
    scanMode = ScanMode.single;
    openMapFromExternal = true;
    page = 2;
    notifyListeners();
  }

  /// Membuka scanner dengan alur Putaway atau Dispatching sesuai tugas aktif yang perlu dikerjakan
  void launchActiveTaskScanner() {
    final myStaffName = staff.name.trim().toLowerCase();
    final myStaffId = staff.id;

    bool isStaffMe(String? assignedStaff, dynamic assignedId) {
      if (assignedId != null && assignedId == myStaffId) return true;
      if (assignedStaff != null && assignedStaff.trim().isNotEmpty) {
        final a = assignedStaff.trim().toLowerCase();
        if (myStaffName.isNotEmpty &&
            a == myStaffName) {
          return true;
        }
      }
      return false;
    }

    // 1. Cek tugas Inbound (Putaway) staf ini
    final myInbound = arrivedShipments.firstWhere(
      (sh) => isStaffMe(sh.assignedStaff, null),
      orElse:
          () => InboundShipmentModel(
            id: null,
            inboundNumber: '',
            supplierName: '',
            scheduledDate: '',
            scheduledTime: '',
            dock: '',
            status: '',
            assignedStaff: '',
            units: 0,
            items: [],
          ),
    );
    if (myInbound.id != null) {
      final firstSku =
          myInbound.items.isNotEmpty ? myInbound.items.first.sku : '';
      final firstQty =
          myInbound.items.isNotEmpty ? myInbound.items.first.orderedQty : 1;
      openScanner(
        firstSku,
        mode: ScanMode.putaway,
        taskTitle: 'Putaway Inbound ${myInbound.inboundNumber}',
        inboundShipmentId: myInbound.id,
        rack: 'Dok ${myInbound.dock}',
        quantity: firstQty > 0 ? firstQty : 1,
      );
      return;
    }

    // 2. Cek tugas Outbound (Dispatching) staf ini
    final myOutbound = arrivedOutbounds.firstWhere(
      (sh) => isStaffMe(sh.assignedStaff, null),
      orElse:
          () => OutboundShipmentModel(
            id: null,
            outboundNumber: '',
            destination: '',
            scheduledDate: '',
            scheduledTime: '',
            dock: '',
            status: '',
            assignedStaff: '',
            units: 0,
            items: [],
          ),
    );
    if (myOutbound.id != null) {
      final firstSku =
          myOutbound.items.isNotEmpty ? myOutbound.items.first.sku : '';
      final firstRack =
          myOutbound.items.isNotEmpty ? myOutbound.items.first.rack : 'A-01';
      final firstQty =
          myOutbound.items.isNotEmpty ? myOutbound.items.first.orderedQty : 1;
      openScanner(
        firstSku,
        mode: ScanMode.dispatch,
        taskTitle: 'Picking Dok ${myOutbound.outboundNumber}',
        outboundShipmentId: myOutbound.id,
        rack: firstRack,
        quantity: firstQty > 0 ? firstQty : 1,
      );
      return;
    }

    // 3. Cek tugas DB staf ini (Putaway atau Dispatching)
    final myDbTask = pendingTasks.firstWhere(
      (t) => isStaffMe(t['assignee_name'], t['current_assignee_id']),
      orElse: () => {},
    );
    if (myDbTask.isNotEmpty) {
      final title = (myDbTask['title'] ?? '').toString();
      final desc = (myDbTask['description'] ?? '').toString();
      final sku = (myDbTask['sku'] ?? '').toString();
      final location = (myDbTask['location_code'] ?? '').toString();
      final taskId = _parseInt(myDbTask['id']);
      final combined = '${title.toLowerCase()} ${desc.toLowerCase()}';
      final mode =
          (combined.contains('dispatch') ||
                  combined.contains('outbound') ||
                  combined.contains('pick') ||
                  combined.contains('kirim') ||
                  combined.contains('pengeluaran'))
              ? ScanMode.dispatch
              : ScanMode.putaway;

      openScanner(
        sku,
        mode: mode,
        taskTitle: title,
        taskId: taskId > 0 ? taskId : null,
        rack: location.isNotEmpty ? location : null,
      );
      return;
    }

    // 4. Fallback ke tugas menanti umum jika ada
    if (arrivedShipments.isNotEmpty) {
      final sh = arrivedShipments.first;
      final firstSku = sh.items.isNotEmpty ? sh.items.first.sku : '';
      final firstQty = sh.items.isNotEmpty ? sh.items.first.orderedQty : 1;
      openScanner(
        firstSku,
        mode: ScanMode.putaway,
        taskTitle: 'Putaway Inbound ${sh.inboundNumber}',
        inboundShipmentId: sh.id,
        rack: 'Dok ${sh.dock}',
        quantity: firstQty > 0 ? firstQty : 1,
      );
      return;
    }

    if (arrivedOutbounds.isNotEmpty) {
      final sh = arrivedOutbounds.first;
      final firstSku = sh.items.isNotEmpty ? sh.items.first.sku : '';
      final firstRack = sh.items.isNotEmpty ? sh.items.first.rack : 'A-01';
      final firstQty = sh.items.isNotEmpty ? sh.items.first.orderedQty : 1;
      openScanner(
        firstSku,
        mode: ScanMode.dispatch,
        taskTitle: 'Picking Dok ${sh.outboundNumber}',
        outboundShipmentId: sh.id,
        rack: firstRack,
        quantity: firstQty > 0 ? firstQty : 1,
      );
      return;
    }

    // 5. Default buka scanner standar
    navigate(2);
  }

  /// Mencatat riwayat tindakan staf secara langsung agar muncul seketika di menu Aktivitas
  void recordStaffActivity(
    String title,
    String description, {
    MovementKind? kind,
    int? quantity,
    List<String> barcodes = const [],
  }) {
    _activities.insert(
      0,
      Activity(
        title,
        description,
        kind: kind,
        quantity: quantity ?? 0,
        barcodes: barcodes,
        time: DateTime.now(),
      ),
    );
    notifyListeners();
  }

  StockFilter filter = const StockFilter();
  String search = '';
  final List<StockItem> _items = [];

  // Master data and attendance lists from backend
  List<Map<String, dynamic>> locations = [];
  List<Map<String, dynamic>> warehouseStorageLocations = [];
  Map<String, dynamic>? activeWarehouseLayout;
  bool isLoadingLayout = false;
  List<Map<String, dynamic>> categories = [];
  List<Map<String, dynamic>> suppliers = [];
  List<Map<String, dynamic>> attendances = [];
  bool isCheckedIn = false;
  DateTime? lastAttendanceTime;

  List<InboundShipmentModel> inboundShipments = [];
  List<InboundShipmentModel> get arrivedShipments =>
      inboundShipments
          .where(
            (s) =>
                s.status.toLowerCase() == 'arrived' ||
                s.status.toLowerCase() == 'inspect' ||
                s.status.toLowerCase() == 'inspecting',
          )
          .toList();

  List<Map<String, dynamic>> shiftPackages = [];
  List<OutboundShipmentModel> outboundShipments = [];
  List<OutboundShipmentModel> get arrivedOutbounds =>
      outboundShipments
          .where(
            (s) =>
                s.status.toLowerCase() == 'scheduled' ||
                s.status.toLowerCase() == 'arrived' ||
                s.status.toLowerCase() == 'inspect' ||
                s.status.toLowerCase() == 'inspecting' ||
                s.status.toLowerCase() == 'picking',
          )
          .toList();

  final List<Activity> _activities = [];
  final List<WarehouseAlert> alerts = [];
  List<StockItem> get items => List.unmodifiable(_items);
  List<Activity> get activities => List.unmodifiable(
    _activities.where((a) {
      final t = a.title.toLowerCase();
      final d = a.detail.toLowerCase();
      // Filter ketat: hanya catat aktivitas Inbound, Outbound, dan Login/Logout
      if (t.contains('laporan selisih / tugas') ||
          t.contains('tugas diambil alih') ||
          t.contains('pengalihan pic') ||
          d.contains('ditugaskan oleh manager') ||
          t.contains('armada inbound tiba')) {
        return false;
      }
      final isInbound = a.kind == MovementKind.stockIn ||
          a.kind == MovementKind.putaway ||
          t.contains('inbound') ||
          t.contains('stok masuk') ||
          t.contains('inspeksi dok') ||
          t.contains('putaway');
      final isOutbound = a.kind == MovementKind.stockOut ||
          t.contains('outbound') ||
          t.contains('stok keluar') ||
          t.contains('picking') ||
          t.contains('dispatch');
      final isAuthOrAttendance = t.contains('login') ||
          t.contains('logout') ||
          t.contains('check-in') ||
          t.contains('check-out') ||
          t.contains('absensi');
      return isInbound || isOutbound || isAuthOrAttendance;
    }),
  );
  List<Activity> get movements =>
      _activities
          .where(
            (a) =>
                a.kind == MovementKind.stockIn ||
                a.kind == MovementKind.stockOut,
          )
          .toList();
  StockItem bySku(String sku) {
    final normalized = sku.trim().toUpperCase();
    return _items.firstWhere(
      (i) => i.sku.toUpperCase() == normalized,
      orElse:
          () =>
              _items.isNotEmpty
                  ? _items.first
                  : StockItem(
                    sku: sku,
                    name: 'Unknown Item',
                    rack: 'RACK-A1-01-A',
                    zone: 'Zone A',
                    quantity: 0,
                    minimum: 50,
                    dailyUsage: 0,
                  ),
    );
  }

  @visibleForTesting
  void addTestItem(StockItem item) => _items.add(item);

  String cleanBarcodePayload(String raw) => _cleanBarcodePayload(raw);

  String _cleanBarcodePayload(String raw) {
    var s = raw.trim();
    if (s.isEmpty) return s;

    // 1. Ekstrak dari JSON jika payload QR berbentuk format JSON
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        final decoded = jsonDecode(s);
        if (decoded is Map) {
          final lowerMap = <String, dynamic>{
            for (final entry in decoded.entries)
              entry.key.toString().toLowerCase(): entry.value,
          };
          final val =
              lowerMap['sku'] ??
              lowerMap['code'] ??
              lowerMap['barcode'] ??
              lowerMap['item_sku'] ??
              lowerMap['product_sku'] ??
              lowerMap['item'] ??
              lowerMap['rack'] ??
              lowerMap['rack_code'] ??
              lowerMap['location'] ??
              lowerMap['location_code'];
          if (val != null) {
            s = val.toString().trim();
          }
        }
      } catch (_) {}
    }

    // 2. Bersihkan prefix umum seperti "SKU:", "BARCODE:", "ITEM:", "RACK:", "LOC:"
    final prefixes = [
      'SKU:',
      'SKU :',
      'BARCODE:',
      'BARCODE :',
      'ITEM:',
      'ITEM :',
      'RACK:',
      'RACK :',
      'LOC:',
      'LOC :',
      'LOCATION:',
      'LOCATION :',
      '║▌║',
    ];
    for (final prefix in prefixes) {
      if (s.toUpperCase().startsWith(prefix.toUpperCase())) {
        s = s.substring(prefix.length).trim();
      }
    }

    // 3. Bersihkan dekorasi teks barcode
    s = s.replaceAll('║▌║', '').replaceAll('║', '').replaceAll('▌', '').trim();
    return s;
  }

  String normalizeRackCode(String rack) {
    return _cleanBarcodePayload(rack).toUpperCase();
  }

  StockItem? resolve(String code) {
    if (code.trim().isEmpty) return null;
    final clean = _cleanBarcodePayload(code);
    final normalized = clean.toUpperCase();

    // 1. Cocokkan langsung ke SKU (case-insensitive)
    for (final i in _items) {
      if (i.sku.toUpperCase() == normalized) return i;
    }

    // 2. Cocokkan ke Barcode fisik produk (EAN/UPC/Code128)
    for (final i in _items) {
      if (i.barcode != null && i.barcode!.trim().toUpperCase() == normalized) {
        return i;
      }
    }

    // 3. Cocokkan jika barcode adalah serial unit atau batch dari Web
    //    Format Web: SKU-YYMMDDINB (Master) atau SKU-YYMMDDINB-001 (Sequential)
    final sortedItems = [..._items]
      ..sort((a, b) => b.sku.length.compareTo(a.sku.length));
    for (final i in sortedItems) {
      final skuUpper = i.sku.toUpperCase();
      if (normalized.startsWith('$skuUpper-') ||
          normalized.startsWith('${skuUpper}_')) {
        return i;
      }
    }

    // 4. Cocokkan dari riwayat item Inbound/Outbound shipments jika ada barcodes terdaftar
    for (final shipment in inboundShipments) {
      for (final it in shipment.items) {
        if (it.barcodes.any((b) => b.trim().toUpperCase() == normalized)) {
          final matched = _items.where(
            (i) => i.sku.toUpperCase() == it.sku.toUpperCase(),
          );
          if (matched.isNotEmpty) return matched.first;
        }
      }
    }
    for (final shipment in outboundShipments) {
      for (final it in shipment.items) {
        if (it.barcodes.any((b) => b.trim().toUpperCase() == normalized)) {
          final matched = _items.where(
            (i) => i.sku.toUpperCase() == it.sku.toUpperCase(),
          );
          if (matched.isNotEmpty) return matched.first;
        }
      }
    }

    // 5. Fallback token pertama jika string dipisahkan oleh strip/garis bawah/spasi
    //    Contoh "CYCGRG-26111601-001" -> token pertama "CYCGRG"
    final tokens =
        normalized.split(RegExp(r'[-_/ ]')).where((t) => t.isNotEmpty).toList();
    if (tokens.isNotEmpty) {
      final firstToken = tokens.first;
      for (final i in _items) {
        if (i.sku.toUpperCase() == firstToken) return i;
      }
    }

    return null;
  }

  bool validRack(String rack) {
    if (rack.trim().isEmpty) return false;
    final normalized = normalizeRackCode(rack);

    // 1. Terdaftar di master locations
    if (locations.any(
      (l) => (l['location_code'] ?? '').toString().trim().toUpperCase() == normalized,
    )) {
      return true;
    }
    // 1b. Terdaftar di activeWarehouseLayout (racks, occupied_slots, layout_objects)
    final layoutRacks = (activeWarehouseLayout?['racks'] as List?) ?? const [];
    if (layoutRacks.any(
      (r) => (r['rack_code'] ?? '').toString().trim().toUpperCase() == normalized,
    )) {
      return true;
    }
    final occupiedSlots = (activeWarehouseLayout?['occupied_slots'] as List?) ?? const [];
    if (occupiedSlots.any(
      (slot) => (slot['location_code'] ?? '').toString().trim().toUpperCase() == normalized,
    )) {
      return true;
    }
    if (warehouseStorageLocations.any(
      (slot) => (slot['location_code'] ?? '').toString().trim().toUpperCase() == normalized,
    )) {
      return true;
    }
    final layoutObjects = (activeWarehouseLayout?['layout_objects'] as List?) ?? const [];
    if (layoutObjects.any(
      (obj) => (obj['code'] ?? obj['object_code'] ?? '').toString().trim().toUpperCase() == normalized,
    )) {
      return true;
    }
    // 1c. Format slot standar Warehouse Layout (e.g. R-01-B01-L01-P01 / A-R-01-B01-L01-P01)
    if (RegExp(r'^.+-B\d+-L\d+-P\d+$').hasMatch(normalized)) {
      return true;
    }
    if (RegExp(r'^RACK-[A-D][0-9]+-[0-9]+-[A-Z]$').hasMatch(normalized)) {
      return true;
    }

    // 2. Terdaftar di rak barang atau rackCounts barang yang ada
    if (_items.any(
      (i) =>
          i.rack.toUpperCase() == normalized ||
          i.rackCounts.keys.any((k) => k.toUpperCase() == normalized),
    )) {
      return true;
    }

    // 3. Format awalan RACK, DOCK, atau DOK
    if (normalized.startsWith('RACK-') ||
        normalized.startsWith('DOCK') ||
        normalized.startsWith('DOK')) {
      return true;
    }

    // 4. Format rak standar gudang SUSUNO:
    //    - RACK-A1-01-A atau RACK-A-01
    //    - A-01, B-02, C-10, A1-01, D-03-B
    if (RegExp(
      r'^(RACK-)?[A-D][0-9]*(-[0-9]+)*(-[A-Z0-9]+)*$',
    ).hasMatch(normalized)) {
      return true;
    }
    if (RegExp(r'^[A-Z]-[0-9]{1,3}$').hasMatch(normalized)) {
      return true;
    }

    return false;
  }

  List<StockItem> get activeInventoryItems =>
      _items.where((i) {
        if (!i.isInInventory) return false;
        if (i.quantity == 0 &&
            i.pendingInbound &&
            (i.rack.contains('Dock') ||
                i.rack.contains('Unassigned') ||
                i.rack.isEmpty)) {
          return false;
        }
        return true;
      }).toList();

  double get safePercent {
    final active = activeInventoryItems;
    return active.isEmpty
        ? 0.0
        : (active.where((i) => i.status == StockStatus.safe).length /
            active.length *
            100);
  }

  int get criticalCount =>
      activeInventoryItems.where((i) => i.quantity < i.minimum).length;
  int get pendingCount =>
      activeInventoryItems.where((i) => i.pendingVerification).length;
  int get inflow => _todayTotal(MovementKind.stockIn);
  int get outflow => _todayTotal(MovementKind.stockOut);

  List<double> get weeklyInflow {
    final now = DateTime.now();
    return List.generate(7, (index) {
      final targetDate = DateTime(
        now.year,
        now.month,
        now.day,
      ).subtract(Duration(days: 6 - index));
      return _activities
          .where(
            (a) =>
                a.kind == MovementKind.stockIn &&
                a.time.year == targetDate.year &&
                a.time.month == targetDate.month &&
                a.time.day == targetDate.day,
          )
          .fold<double>(0.0, (sum, a) => sum + a.quantity);
    });
  }

  List<double> get weeklyOutflow {
    final now = DateTime.now();
    return List.generate(7, (index) {
      final targetDate = DateTime(
        now.year,
        now.month,
        now.day,
      ).subtract(Duration(days: 6 - index));
      return _activities
          .where(
            (a) =>
                a.kind == MovementKind.stockOut &&
                a.time.year == targetDate.year &&
                a.time.month == targetDate.month &&
                a.time.day == targetDate.day,
          )
          .fold<double>(0.0, (sum, a) => sum + a.quantity);
    });
  }

  int _todayTotal(MovementKind kind) {
    final now = DateTime.now();
    return _activities
        .where(
          (a) =>
              a.kind == kind &&
              a.time.year == now.year &&
              a.time.month == now.month &&
              a.time.day == now.day,
        )
        .fold(0, (sum, a) => sum + a.quantity);
  }

  int _todayCount(MovementKind kind) {
    final now = DateTime.now();
    return _activities
        .where(
          (a) =>
              a.kind == kind &&
              a.time.year == now.year &&
              a.time.month == now.month &&
              a.time.day == now.day,
        )
        .length;
  }

  int get totalStockUnits =>
      activeInventoryItems.fold<int>(0, (sum, i) => sum + i.quantity);
  int get inboundTotal => inflow;
  int get outboundTotal => outflow;
  int get inboundTxCount => _todayCount(MovementKind.stockIn);
  int get outboundTxCount => _todayCount(MovementKind.stockOut);
  List<StockItem> get filteredItems {
    final q = search.trim().toLowerCase();
    final list =
        activeInventoryItems
            .where(
              (i) =>
                  (q.isEmpty ||
                      '${i.name} ${i.sku} ${i.rackCounts.keys.join(' ')} ${i.zone}'
                          .toLowerCase()
                          .contains(q)) &&
                  (filter.statuses.isEmpty ||
                      filter.statuses.contains(i.status)) &&
                  (filter.zone == 'All Zones' ||
                      i.rackCounts.entries.any(
                        (e) =>
                            e.value > 0 &&
                            'Zone ${e.key.substring(5, 6)}' == filter.zone,
                      )) &&
                  (!filter.pendingOnly || i.pendingVerification),
            )
            .toList();
    if (filter.sort == 'SKU') {
      list.sort((a, b) => a.sku.compareTo(b.sku));
    } else if (filter.sort == 'Days Left') {
      list.sort((a, b) => a.daysLeft.compareTo(b.daysLeft));
    } else {
      int priority(StockItem i) => switch (i.status) {
        StockStatus.critical => 0,
        StockStatus.anomaly => 1,
        StockStatus.discrepancy => 2,
        StockStatus.safe => 3,
      };
      list.sort((a, b) => priority(a).compareTo(priority(b)));
    }
    return list;
  }

  Future<String?> login(String email, String password) async {
    isLoading = true;
    notifyListeners();

    try {
      final res = await api.login(email: email, password: password);

      if (res['success'] == true) {
        token = res['token'];
        isBackendConnected = true;
        final user = res['user'];
        if (user != null) {
          staff.id = _parseInt(user['id']);
          staff.name = user['name'] ?? staff.name;
          staff.email = user['email'] ?? email;
          staff.role = (user['role'] ?? 'staf').toString();
          staff.roleTitle = (user['role_title'] ?? user['role'] ?? 'Staf').toString();
          staff.roleDescription = (user['role_description'] ?? '').toString();
          staff.team = (user['team'] ?? '').toString();
          staff.teamDescription = (user['team_description'] ?? '').toString();
          staff.warehouse = (user['warehouse'] ?? 'Main Warehouse').toString();
          staff.photo = user['photo']?.toString();
          final userIdNum = staff.id ?? 1;
          staff.staffId = 'STF-${userIdNum.toString().padLeft(3, '0')}';
          staff.badge = '';
        }
        loggedIn = true;
        page = 0;
        isLoading = false;
        if (token != null) {
          unawaited(
            BackgroundNotificationService.saveSession(
              token: token!,
              baseUrl: ApiConfig.baseUrl,
            ),
          );
        }
        _activities.insert(
          0,
          Activity(
            'Login Staf • ${staff.name}',
            'Masuk ke aplikasi mobile (${staff.email})',
            category: ActivityCategory.attendance,
          ),
        );
        notifyListeners();
        unawaited(loadFromApi(force: true));
        _startNotificationTimer();
        return null;
      }

      // If backend was unreachable / network issue
      if (res['isNetworkError'] == true) {
        isLoading = false;
        isBackendConnected = false;
        notifyListeners();
        return res['message'] ?? 'Gagal terhubung ke backend server.';
      }

      // Credential or active check failure returned by backend
      isLoading = false;
      notifyListeners();
      return res['message'] ?? 'Email atau password salah.';
    } catch (e) {
      isLoading = false;
      notifyListeners();
      return 'Terjadi kesalahan: $e';
    }
  }

  Future<void> loadFromApi({bool force = false}) async {
    if (token == null) return;
    if (_isFetchingApi) return;
    if (!force &&
        _lastApiFetch != null &&
        DateTime.now().difference(_lastApiFetch!) < const Duration(seconds: 5)) {
      return;
    }

    _isFetchingApi = true;
    try {
      final results = await Future.wait([
        api.getLocations(token!),
        api.getWarehouseLayoutSnapshot(token!, preferredWarehouseName: 'Main Warehouse'),
        api.getCategories(token!),
        api.getSuppliers(token!),
        api.getProducts(token!),
        api.getStockTransactions(token!),
        api.getMyShifts(token!),
        api.getTasks(token!),
        api.getTaskNotifications(token!),
        api.getAttendancesMe(token!),
        api.getInboundShipments(token!),
        api.getOutboundShipments(token!),
        api.getAuditLogsMe(token!),
        api.getShiftPackages(token!),
      ]);

      final locs = results[0] as List<Map<String, dynamic>>?;
      if (locs != null) locations = locs;

      final layoutSnap = results[1] as Map<String, dynamic>?;
      if (layoutSnap != null) {
        activeWarehouseLayout = layoutSnap;
        final whId = (layoutSnap['warehouse'] is Map)
            ? (layoutSnap['warehouse']['id'] as num?)?.toInt()
            : null;
        if (whId != null) {
          warehouseStorageLocations = await api.getWarehouseStorageLocations(
            token!,
            warehouseId: whId,
          );
        }
      }

      final cats = results[2] as List<Map<String, dynamic>>?;
      if (cats != null) categories = cats;

      final sups = results[3] as List<Map<String, dynamic>>?;
      if (sups != null) suppliers = sups;

      final catMap = {
        for (final c in categories) _parseInt(c['id']): c['name']?.toString(),
      };
      final supMap = {
        for (final s in suppliers) _parseInt(s['id']): s['name']?.toString(),
      };

      final products = results[4] as List<Map<String, dynamic>>?;
      if (products != null) {
        _items.clear();
        for (final p in products) {
          final loc = (p['zone_location'] as String?)?.trim();
          final rackCode =
              loc != null && loc.isNotEmpty
                  ? loc
                  : 'Unassigned';
          final zoneCode =
              loc != null && loc.isNotEmpty
                  ? (loc.startsWith('Zone ') ? loc : 'Zone ${loc.substring(0, 1).toUpperCase()}')
                  : 'Pending Placement';
          final qty = _parseInt(p['stock_quantity']);
          final prc = _parseDouble(p['price']);
          final id = _parseInt(p['id']);
          final catId =
              p['category_id'] == null ? null : _parseInt(p['category_id']);
          final supId =
              p['supplier_id'] == null ? null : _parseInt(p['supplier_id']);
          final catName = catId != null ? catMap[catId] : null;
          final supName = supId != null ? supMap[supId] : null;

          final hasStock = qty > 0;
          final hasStockInTx = _parseInt(p['total_stock_in']) > 0;
          final isPendingInbound = _parseInt(p['pending_inbound_count']) > 0;
          final rawInInv = p['is_in_inventory'];
          final inInventory =
              (isPendingInbound && !hasStock && !hasStockInTx)
                  ? false
                  : (rawInInv != null
                      ? (rawInInv == 1 || rawInInv == true || rawInInv == '1')
                      : (hasStock || hasStockInTx));
          final pendingInbound =
              isPendingInbound || (!inInventory && !hasStock);

          final rawRackCounts = p['rack_counts'];
          final parsedRackCounts = <String, int>{};
          if (rawRackCounts is Map) {
            rawRackCounts.forEach((k, v) {
              final key = k.toString().trim();
              final val = _parseInt(v);
              if (key.isNotEmpty && val > 0) {
                parsedRackCounts[key] = val;
              }
            });
          }

          _items.add(
            StockItem(
              id: id,
              sku: (p['sku'] ?? 'SKU-$id').toString(),
              name: (p['name'] ?? 'Product').toString(),
              rack: rackCode,
              rackCounts: parsedRackCounts,
              zone: zoneCode,
              quantity: qty,
              minimum:
                  _parseInt(p['reorder_level'] ?? p['reorder']) > 0
                      ? _parseInt(p['reorder_level'] ?? p['reorder'])
                      : 15,
              dailyUsage: 0.0,
              price: prc,
              unit: (p['unit'] ?? 'pcs').toString(),
              category: catName,
              supplier: supName,
              barcode: p['barcode']?.toString(),
              imageUrl: p['image_url']?.toString(),
              description: p['description']?.toString(),
              weight: p['weight'] != null ? _parseDouble(p['weight']) : null,
              weightUnit: p['weight_unit']?.toString(),
              isInInventory: inInventory,
              pendingInbound: pendingInbound,
            ),
          );
        }
      }

      final txs = results[5] as List<Map<String, dynamic>>?;
      if (txs != null) {
        for (final t in txs) {
          final kind =
              t['type'] == 'in' ? MovementKind.stockIn : MovementKind.stockOut;
          final pName =
              (t['product_name'] ?? 'Product #${t['product_id']}').toString();
          final pSku = (t['sku'] ?? '').toString();
          final qty = _parseInt(t['quantity']);
          DateTime? dt;
          if (t['created_at'] != null) {
            dt = DateTime.tryParse(t['created_at'].toString())?.toLocal();
          }
          final time = dt ?? DateTime.now();
          final title =
              '${kind == MovementKind.stockIn ? "Stok Masuk" : "Stok Keluar"} • $pName';

          final exists = _activities.any(
            (a) =>
                a.title == title && a.time.difference(time).inMinutes.abs() < 2,
          );
          if (!exists) {
            _activities.add(
              Activity(
                title,
                '$pSku • ${t['notes'] ?? ""}',
                kind: kind,
                quantity: qty,
                time: time,
              ),
            );
          }
        }
      }

      final remotePkgs = results[13] as List<Map<String, dynamic>>?;
      if (remotePkgs != null) {
        shiftPackages = remotePkgs;
      }

      final shifts = results[6] as List<Map<String, dynamic>>?;
      if (shifts != null && shifts.isNotEmpty) {
        final now = DateTime.now();
        final todayStr =
            '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
        final yesterday = now.subtract(const Duration(days: 1));
        final yesterdayStr =
            '${yesterday.year}-${yesterday.month.toString().padLeft(2, '0')}-${yesterday.day.toString().padLeft(2, '0')}';
        final curTotal = now.hour * 60 + now.minute;

        int toMin(String hhmm) {
          final parts = hhmm.split(':');
          if (parts.length < 2) return -1;
          final h = int.tryParse(parts[0]) ?? -1;
          final m = int.tryParse(parts[1]) ?? -1;
          return (h >= 0 && m >= 0) ? h * 60 + m : -1;
        }

        Map<String, dynamic>? activeShift;
        for (final sh in shifts) {
          final sDate = (sh['shift_date'] ?? '').toString();
          final startRaw = (sh['start_time'] ?? '').toString();
          final endRaw = (sh['end_time'] ?? '').toString();
          final sTime = startRaw.length >= 5 ? startRaw.substring(0, 5) : startRaw;
          final eTime = endRaw.length >= 5 ? endRaw.substring(0, 5) : endRaw;
          final startMin = toMin(sTime);
          final endMin = toMin(eTime);
          if (startMin >= 0 && endMin >= 0 && endMin < startMin) {
            if (sDate.startsWith(todayStr) && curTotal >= startMin) {
              activeShift = sh;
              break;
            }
            if (sDate.startsWith(yesterdayStr) && curTotal < endMin) {
              activeShift = sh;
              break;
            }
          } else if (sDate.startsWith(todayStr)) {
            if (startMin >= 0 && endMin >= 0 && curTotal >= startMin && curTotal < endMin) {
              activeShift = sh;
              break;
            }
            activeShift ??= sh;
          }
        }

        if (activeShift != null) {
          final start = (activeShift['start_time'] ?? '').toString();
          final end = (activeShift['end_time'] ?? '').toString();
          final sTime = start.length >= 5 ? start.substring(0, 5) : start;
          final eTime = end.length >= 5 ? end.substring(0, 5) : end;

          final dStr = (activeShift['shift_date'] ?? '').toString().trim();
          final dParts = dStr.length >= 10 ? dStr.substring(0, 10).split('-') : <String>[];
          final sParts = sTime.split(':');
          final eParts = eTime.split(':');
          if (dParts.length == 3 && sParts.length >= 2 && eParts.length >= 2) {
            final yr = int.tryParse(dParts[0]) ?? now.year;
            final mo = int.tryParse(dParts[1]) ?? now.month;
            final dy = int.tryParse(dParts[2]) ?? now.day;
            final sh = int.tryParse(sParts[0]) ?? 0;
            final sm = int.tryParse(sParts[1]) ?? 0;
            final eh = int.tryParse(eParts[0]) ?? 0;
            final em = int.tryParse(eParts[1]) ?? 0;
            final sAt = DateTime(yr, mo, dy, sh, sm);
            var eAt = DateTime(yr, mo, dy, eh, em);
            if (!eAt.isAfter(sAt)) eAt = eAt.add(const Duration(days: 1));
            activeShiftStartAt = sAt;
            activeShiftEndAt = eAt;
            DateTime? nextStart;
            for (final sh in shifts) {
              final ndStr = (sh['shift_date'] ?? '').toString().trim();
              final nStartRaw = (sh['start_time'] ?? '').toString();
              final nTime = nStartRaw.length >= 5 ? nStartRaw.substring(0, 5) : nStartRaw;
              final ndParts = ndStr.length >= 10 ? ndStr.substring(0, 10).split('-') : <String>[];
              final nsParts = nTime.split(':');
              if (ndParts.length == 3 && nsParts.length >= 2) {
                final cand = DateTime(
                  int.tryParse(ndParts[0]) ?? now.year,
                  int.tryParse(ndParts[1]) ?? now.month,
                  int.tryParse(ndParts[2]) ?? now.day,
                  int.tryParse(nsParts[0]) ?? 0,
                  int.tryParse(nsParts[1]) ?? 0,
                );
                if (!cand.isBefore(eAt) && (nextStart == null || cand.isBefore(nextStart))) {
                  nextStart = cand;
                }
              }
            }
            nextShiftStartAt = nextStart;
          } else {
            activeShiftStartAt = null;
            activeShiftEndAt = null;
            nextShiftStartAt = null;
          }

          Map<String, dynamic>? matchedPkg;
          for (final pkg in shiftPackages) {
            final pStart = (pkg['startTime'] ?? '').toString();
            final pEnd = (pkg['endTime'] ?? '').toString();
            if (pStart == sTime && pEnd == eTime) {
              matchedPkg = pkg;
              break;
            }
          }

          if (matchedPkg != null) {
            final iconNum = (matchedPkg['icon'] ?? '').toString();
            final pkgName = (matchedPkg['name'] ?? 'Shift').toString();
            final prefix = iconNum.isNotEmpty ? 'Shift #$iconNum ($pkgName)' : pkgName;
            currentShift = '$prefix • $sTime–$eTime';
          } else if (sTime == '07:00' && eTime == '15:00') {
            currentShift = 'Shift #1 (Pagi) • 07:00–15:00';
          } else if (sTime == '15:00' && eTime == '23:00') {
            currentShift = 'Shift #2 (Siang) • 15:00–23:00';
          } else if (sTime == '23:00' && eTime == '07:00') {
            currentShift = 'Shift #3 (Malam) • 23:00–07:00';
          } else if (sTime == '08:00' && eTime == '17:00') {
            currentShift = 'Shift #4 (Office) • 08:00–17:00';
          } else {
            currentShift = 'Shift • $sTime–$eTime';
          }
        } else {
          currentShift = 'Belum ada jadwal shift';
          activeShiftStartAt = null;
          activeShiftEndAt = null;
          nextShiftStartAt = null;
        }
      } else {
        currentShift = 'Belum ada jadwal shift';
        activeShiftStartAt = null;
        activeShiftEndAt = null;
        nextShiftStartAt = null;
      }

      final taskList = results[7] as List<Map<String, dynamic>>?;
      if (taskList != null) {
        tasks = taskList;
        alerts.clear();
        for (final t in taskList) {
          final isMine = _parseInt(t['current_assignee_id']) == staff.id;
          final status = (t['status'] ?? 'pending').toString().toUpperCase();
          if (isMine &&
              status != 'DONE' &&
              status != 'COMPLETED' &&
              status != 'CANCELLED') {
            alerts.add(
              WarehouseAlert(
                id: 'T-${t['id']}',
                title: (t['title'] ?? 'Tugas Lapangan').toString(),
                message:
                    '${t['description'] ?? 'Tugas gudang'} (Status: $status)',
                badge: 'TUGAS ANDA',
                sku:
                    (t['sku'] ??
                            (_items.isNotEmpty ? _items.first.sku : 'SKU-001'))
                        .toString(),
                action: 'task',
              ),
            );
          }
        }
      }

      final rawNotifications = results[8] as List<Map<String, dynamic>>?;
      if (rawNotifications != null) {
        notifications = rawNotifications;
        for (final n in rawNotifications) {
          final taskId = _parseInt(n['id']);
          final status = (n['status'] ?? '').toString().toUpperCase();
          if (taskId > 0 && status != 'DONE' && status != 'COMPLETED' && status != 'CANCELLED') {
            if (!_notifiedTaskIds.contains(taskId)) {
              _notifiedTaskIds.add(taskId);
              unawaited(BackgroundNotificationService.markTaskNotified(taskId));
              final title = (n['title'] ?? 'Tugas Baru dari Manajer').toString();
              final desc = (n['description'] ?? 'Tugas baru telah ditugaskan ke Anda.').toString();
              unawaited(
                NotificationService().showTaskNotification(
                  id: taskId,
                  title: 'SUSUNO: $title',
                  body: desc,
                  payload: taskId.toString(),
                ),
              );
            }
          }
        }
      }

      final attendLogs = results[9] as List<Map<String, dynamic>>?;
      _applyAttendanceLogs(attendLogs);

      final rawInbound = results[10] as List<Map<String, dynamic>>?;
      if (rawInbound != null) {
        inboundShipments =
            rawInbound.map((json) => InboundShipmentModel.fromJson(json)).toList();
      }

      final rawOutbound = results[11] as List<Map<String, dynamic>>?;
      if (rawOutbound != null) {
        outboundShipments =
            rawOutbound.map((json) => OutboundShipmentModel.fromJson(json)).toList();
      }

      final rawAudit = results[12] as List<Map<String, dynamic>>?;
      if (rawAudit != null && rawAudit.isNotEmpty) {
        for (final log in rawAudit) {
          final action = (log['action'] ?? '').toString();
          final actionUpper = action.toUpperCase();

          const ignoredManagerActions = {
            'TASK_CREATED',
            'TASK_REASSIGNED',
            'INBOUND_ARRIVED',
          };
          if (ignoredManagerActions.contains(actionUpper)) {
            continue;
          }

          final tableAff = (log['table_affected'] ?? '').toString();
          if (tableAff == 'tasks' || tableAff == 'attendance_logs') {
            continue;
          }

          final actionTitle = _formatAuditAction(action);
          final recordId = log['record_id'];
          final createdAt =
              log['created_at'] != null
                  ? DateTime.tryParse(
                        log['created_at'].toString(),
                      )?.toLocal() ??
                      DateTime.now()
                  : DateTime.now();

          List<String> parsedBarcodes = [];
          if (log['scanned_barcodes'] != null) {
            final rawBc = log['scanned_barcodes'];
            if (rawBc is List) {
              parsedBarcodes = List<String>.from(
                rawBc.map((e) => e.toString()),
              );
            } else if (rawBc is String && rawBc.isNotEmpty) {
              try {
                final dec = jsonDecode(rawBc);
                if (dec is List) {
                  parsedBarcodes = List<String>.from(
                    dec.map((e) => e.toString()),
                  );
                }
              } catch (_) {
                parsedBarcodes =
                    rawBc
                        .split(',')
                        .map((s) => s.trim())
                        .where((s) => s.isNotEmpty)
                        .toList();
              }
            }
          }

          final inbNumber =
              log['inbound_number'] ??
              (recordId != null ? 'INB-#$recordId' : 'Dok');
          final barcodeInfo =
              parsedBarcodes.isNotEmpty
                  ? ' • ${parsedBarcodes.length} unit barcode fisik discan'
                  : '';
          String desc;
          if (tableAff == 'inbound_shipments') {
            desc =
                '$inbNumber$barcodeInfo • Oleh ${log['user_name'] ?? staff.name}';
          } else if (tableAff == 'products') {
            final pSku = log['product_sku'] ?? '';
            final pName = log['product_name'] ?? 'Produk #$recordId';
            desc = '$pName ($pSku) • Oleh ${log['user_name'] ?? staff.name}';
          } else if (tableAff == 'attendance_logs') {
            desc =
                'Absensi ${log['user_name'] ?? staff.name} tercatat di sistem';
          } else {
            desc =
                'Tabel ${log['table_affected'] ?? 'Sistem'} #${recordId ?? '-'} • Oleh ${log['user_name'] ?? staff.name}';
          }

          final exists = _activities.any(
            (a) =>
                a.title == actionTitle &&
                a.time.difference(createdAt).inMinutes.abs() < 2,
          );
          if (!exists) {
            _activities.add(
              Activity(
                actionTitle,
                desc,
                time: createdAt,
                barcodes: parsedBarcodes,
                kind:
                    action.contains('INBOUND')
                        ? MovementKind.stockIn
                        : (action.contains('PUTAWAY')
                            ? MovementKind.putaway
                            : (action.contains('ADJUST') ||
                                    action.contains('VERIFIED')
                                ? MovementKind.rackCount
                                : null)),
              ),
            );
          }
        }
        _activities.sort((a, b) => b.time.compareTo(a.time));
      }

      _lastApiFetch = DateTime.now();
    } catch (e, st) {
      debugPrint('loadFromApi error: $e\n$st');
    } finally {
      _isFetchingApi = false;
      notifyListeners();
    }
  }

  Future<void> refreshWarehouseLayout({int? warehouseId}) async {
    if (token == null) return;
    try {
      isLoadingLayout = true;
      notifyListeners();
      final snap = await api.getWarehouseLayoutSnapshot(
        token!,
        warehouseId: warehouseId,
        preferredWarehouseName: 'Main Warehouse',
      );
      if (snap != null) {
        activeWarehouseLayout = snap;
        final whId = (snap['warehouse'] is Map)
            ? (snap['warehouse']['id'] as num?)?.toInt()
            : null;
        if (whId != null) {
          warehouseStorageLocations = await api.getWarehouseStorageLocations(
            token!,
            warehouseId: whId,
          );
        }
      }
    } catch (e) {
      debugPrint('refreshWarehouseLayout error: $e');
    } finally {
      isLoadingLayout = false;
      notifyListeners();
    }
  }

  Future<void> loadInboundShipments({bool silent = false}) async {
    if (token == null) return;
    try {
      final raw = await api.getInboundShipments(token!);
      if (raw != null) {
        inboundShipments =
            raw.map((json) => InboundShipmentModel.fromJson(json)).toList();
        if (!silent) {
          notifyListeners();
        }
      }
    } catch (e) {
      debugPrint('loadInboundShipments error: $e');
    }
  }

  Future<Map<String, dynamic>> submitInboundInspection({
    required dynamic shipmentId,
    required List<InboundShipmentItemModel> items,
    String? status,
    String? notes,
    String? evidenceUrl,
    DateTime? startedAt,
    DateTime? completedAt,
  }) async {
    if (token == null) {
      return {'success': false, 'message': 'Sesi login tidak valid.'};
    }
    try {
      final payload = {
        'inspector': staff.name.isNotEmpty ? staff.name : 'Staf Lapangan',
        'status': status ?? 'Inspected',
        'notes': notes ?? '',
        if (evidenceUrl != null && evidenceUrl.isNotEmpty)
          'evidence_url': evidenceUrl,
        if (startedAt != null) 'started_at': startedAt.toUtc().toIso8601String(),
        'completed_at': (completedAt ?? DateTime.now()).toUtc().toIso8601String(),
        'items': items.map((it) => it.toJson()).toList(),
      };
      final res = await api.inspectInboundShipment(token!, shipmentId, payload);
      if (res != null && res['success'] == true) {
        final totalAccepted = items.fold<int>(
          0,
          (sum, it) => sum + it.acceptedQty,
        );
        final totalDamaged = items.fold<int>(
          0,
          (sum, it) => sum + it.damagedQty,
        );
        final allBarcodes = items.expand((it) => it.barcodes).toList();
        final allRacks = <String>[];
        for (final it in items) {
          final m = RegExp(r'Putaway:\s*(.+)$').firstMatch(it.notes);
          if (m != null) {
            for (final part in m.group(1)!.split(',')) {
              final cleaned = part.trim();
              if (cleaned.isNotEmpty) allRacks.add(cleaned);
            }
          }
        }
        final inbNum =
            inboundShipments
                .firstWhere(
                  (s) => s.id == shipmentId,
                  orElse:
                      () => InboundShipmentModel(
                        id: shipmentId,
                        inboundNumber: 'INB-$shipmentId',
                        supplierName: '',
                        scheduledDate: '',
                        scheduledTime: '',
                        dock: '',
                        status: '',
                        assignedStaff: '',
                        units: 0,
                        items: [],
                      ),
                )
                .inboundNumber;

        final isDraftSave = (status ?? '').toLowerCase() == 'inspect';
        _activities.insert(
          0,
          Activity(
            isDraftSave ? 'Progres Docking Disimpan' : 'Inspeksi Inbound Selesai',
            '$inbNum • $totalAccepted diterima, $totalDamaged rusak • ${allBarcodes.length} barcode fisik discan',
            quantity: totalAccepted,
            barcodes: allBarcodes,
            racks: allRacks,
            startedAt: startedAt,
            completedAt: completedAt ?? DateTime.now(),
          ),
        );

        await loadFromApi(force: true);
        notifyListeners();
        return {
          'success': true,
          'message':
              res['message'] ??
              'Inspeksi dok berhasil dikirim ke Manager untuk Review & ACC',
        };
      }
      return {
        'success': false,
        'message': res?['message'] ?? 'Gagal mengirim inspeksi',
      };
    } catch (e) {
      return {'success': false, 'message': 'Terjadi kesalahan: $e'};
    }
  }

  Future<void> loadOutboundShipments({bool silent = false}) async {
    if (token == null) return;
    try {
      final raw = await api.getOutboundShipments(token!);
      if (raw != null) {
        outboundShipments =
            raw.map((json) => OutboundShipmentModel.fromJson(json)).toList();
        if (!silent) {
          notifyListeners();
        }
      }
    } catch (e) {
      debugPrint('loadOutboundShipments error: $e');
    }
  }

  Future<Map<String, dynamic>> submitOutboundInspection({
    required dynamic shipmentId,
    required List<OutboundShipmentItemModel> items,
    String? notes,
    String? evidenceUrl,
    DateTime? startedAt,
    DateTime? completedAt,
  }) async {
    if (token == null) {
      return {'success': false, 'message': 'Sesi login tidak valid.'};
    }
    try {
      final payload = {
        'inspector': staff.name.isNotEmpty ? staff.name : 'Staf Lapangan',
        'status': 'Inspected',
        'notes': notes ?? '',
        if (evidenceUrl != null && evidenceUrl.isNotEmpty)
          'evidence_url': evidenceUrl,
        if (startedAt != null) 'started_at': startedAt.toUtc().toIso8601String(),
        'completed_at': (completedAt ?? DateTime.now()).toUtc().toIso8601String(),
        'items': items.map((it) => it.toJson()).toList(),
      };
      final res = await api.inspectOutboundShipment(
        token!,
        shipmentId,
        payload,
      );
      if (res != null && res['success'] == true) {
        final totalFulfilled = items.fold<int>(
          0,
          (sum, it) => sum + it.fulfilledQty,
        );
        final totalDamaged = items.fold<int>(
          0,
          (sum, it) => sum + it.damagedQty,
        );
        final allBarcodes = items.expand((it) => it.barcodes).toList();
        final allRacks = <String>[];
        if (notes != null) {
          final m = RegExp(r'Picking:\s*(.+)$').firstMatch(notes);
          if (m != null) {
            for (final part in m.group(1)!.split(',')) {
              final cleaned = part.trim();
              if (cleaned.isNotEmpty) allRacks.add(cleaned);
            }
          }
        }
        final outNum =
            outboundShipments
                .firstWhere(
                  (s) => s.id == shipmentId,
                  orElse:
                      () => OutboundShipmentModel(
                        id: shipmentId,
                        outboundNumber: 'OUT-$shipmentId',
                        destination: '',
                        scheduledDate: '',
                        scheduledTime: '',
                        dock: '1',
                        status: '',
                        assignedStaff: '',
                        units: 0,
                        items: [],
                      ),
                )
                .outboundNumber;

        _activities.insert(
          0,
          Activity(
            'Picking Outbound Selesai',
            '$outNum • $totalFulfilled disiapkan, $totalDamaged kendala • ${allBarcodes.length} barcode fisik discan',
            quantity: totalFulfilled,
            barcodes: allBarcodes,
            racks: allRacks,
            startedAt: startedAt,
            completedAt: completedAt ?? DateTime.now(),
          ),
        );

        await loadFromApi(force: true);
        notifyListeners();
        return {
          'success': true,
          'message':
              res['message'] ??
              'Laporan picking dok berhasil dikirim ke Manager untuk Review & ACC',
        };
      }
      return {
        'success': false,
        'message': res?['message'] ?? 'Gagal mengirim laporan outbound',
      };
    } catch (e) {
      return {'success': false, 'message': 'Terjadi kesalahan: $e'};
    }
  }

  /// Menyelesaikan tugas inspeksi armada inbound setelah proses Putaway di scanner terkonfirmasi
  Future<void> completeInboundShipment(
    dynamic shipmentId, {
    required String sku,
    required int quantity,
    required String rack,
    List<String> barcodes = const [],
    int damagedQty = 0,
    String? damageNotes,
    String? photoEvidence,
  }) async {
    final index = inboundShipments.indexWhere(
      (s) => s.id == shipmentId || s.inboundNumber == shipmentId,
    );
    if (index != -1) {
      final shipment = inboundShipments[index];
      final updatedItems =
          shipment.items.map((it) {
            if (it.sku.toUpperCase() == sku.toUpperCase() ||
                shipment.items.length == 1) {
              it.acceptedQty = quantity;
              it.damagedQty = damagedQty;
              if (damageNotes != null && damageNotes.isNotEmpty) {
                it.notes = damageNotes;
              }
              for (final b in barcodes) {
                if (!it.barcodes.contains(b)) {
                  it.barcodes.add(b);
                }
              }
              if (it.barcodes.isEmpty && !it.barcodes.contains(sku)) {
                it.barcodes.add(sku);
              }
            }
            // Item lain TIDAK diubah secara otomatis agar penugasan tetap mandiri per item
            return it;
          }).toList();

      final allItemsDone =
          updatedItems.isNotEmpty &&
          updatedItems.every(
            (it) =>
                (it.acceptedQty + it.damagedQty) >= it.orderedQty ||
                it.acceptedQty > 0 ||
                it.barcodes.isNotEmpty,
          );
      final newStatus = allItemsDone ? 'Inspected' : 'Inspecting';

      // Optimistic update status pengiriman
      inboundShipments[index] = InboundShipmentModel(
        id: shipment.id,
        inboundNumber: shipment.inboundNumber,
        poNumber: shipment.poNumber,
        supplierName: shipment.supplierName,
        scheduledDate: shipment.scheduledDate,
        scheduledTime: shipment.scheduledTime,
        dock: shipment.dock,
        status: newStatus,
        assignedStaff: shipment.assignedStaff,
        carrier: shipment.carrier,
        reference: shipment.reference,
        units: shipment.units,
        notes: damageNotes ?? shipment.notes,
        items: updatedItems,
      );

      // Bersihkan context tugas scanner dan catat riwayat aktivitas staf seketika
      scanTaskId = null;
      scanInboundShipmentId = null;
      scanOutboundShipmentId = null;
      scanSku = null;
      scanRack = null;
      scanQuantity = null;

      final damageText = damagedQty > 0 ? ', $damagedQty rusak dilaporkan' : '';
      final photoText =
          photoEvidence != null ? ' (Bukti Foto: $photoEvidence)' : '';

      recordStaffActivity(
        allItemsDone
            ? 'Inspeksi Dok Selesai • ${shipment.inboundNumber}'
            : 'Inspeksi Dok Sebagian • ${shipment.inboundNumber}',
        allItemsDone
            ? 'Hasil hitungan fisik ($sku dll) dicatat di Dok $rack ($quantity diterima$damageText)$photoText. Laporan dikirim ke Manager untuk ACC.'
            : 'Hasil hitungan fisik $sku ($quantity unit diterima$damageText)$photoText di Dok $rack dicatat. Menunggu penyelesaian item lainnya.',
        kind: null,
        quantity: quantity,
        barcodes: barcodes.isNotEmpty ? barcodes : [sku],
      );

      notifyListeners();

      if (token != null) {
        await submitInboundInspection(
          shipmentId: shipment.id,
          items: updatedItems,
          status: newStatus,
          notes:
              damageNotes != null && damageNotes.isNotEmpty
                  ? 'Putaway Dok $rack oleh ${staff.name}. Catatan: $damageNotes${photoEvidence != null ? ' [Foto: $photoEvidence]' : ''}'
                  : 'Putaway selesai ke rak $rack oleh ${staff.name}',
          evidenceUrl: photoEvidence,
        );
      }
    }
  }

  /// Menyelesaikan tugas inspeksi picking outbound setelah proses Dispatching di scanner terkonfirmasi
  Future<void> completeOutboundShipment(
    dynamic shipmentId, {
    required String sku,
    required int quantity,
    required String rack,
    List<String> barcodes = const [],
    int damagedQty = 0,
    String? damageNotes,
    String? photoEvidence,
  }) async {
    final index = outboundShipments.indexWhere(
      (s) => s.id == shipmentId || s.outboundNumber == shipmentId,
    );
    if (index != -1) {
      final shipment = outboundShipments[index];
      final updatedItems =
          shipment.items.map((it) {
            if (it.sku.toUpperCase() == sku.toUpperCase() ||
                shipment.items.length == 1) {
              it.fulfilledQty = quantity;
              it.damagedQty = damagedQty;
              if (damageNotes != null && damageNotes.isNotEmpty) {
                it.notes = damageNotes;
              }
              for (final b in barcodes) {
                if (!it.barcodes.contains(b)) {
                  it.barcodes.add(b);
                }
              }
              if (it.barcodes.isEmpty && !it.barcodes.contains(sku)) {
                it.barcodes.add(sku);
              }
            }
            return it;
          }).toList();

      final allItemsDone =
          updatedItems.isNotEmpty &&
          updatedItems.every(
            (it) =>
                (it.fulfilledQty + it.damagedQty) >= it.orderedQty ||
                it.fulfilledQty > 0 ||
                it.barcodes.isNotEmpty,
          );
      final newStatus = allItemsDone ? 'Inspected' : 'Inspecting';

      outboundShipments[index] = OutboundShipmentModel(
        id: shipment.id,
        outboundNumber: shipment.outboundNumber,
        destination: shipment.destination,
        scheduledDate: shipment.scheduledDate,
        scheduledTime: shipment.scheduledTime,
        dock: shipment.dock,
        status: newStatus,
        assignedStaff: shipment.assignedStaff,
        carrier: shipment.carrier,
        units: shipment.units,
        notes: damageNotes ?? shipment.notes,
        items: updatedItems,
      );

      scanTaskId = null;
      scanInboundShipmentId = null;
      scanOutboundShipmentId = null;
      scanSku = null;
      scanRack = null;
      scanQuantity = null;

      final damageText =
          damagedQty > 0 ? ', $damagedQty kendala dilaporkan' : '';
      final photoText =
          photoEvidence != null ? ' (Bukti Foto: $photoEvidence)' : '';

      recordStaffActivity(
        allItemsDone
            ? 'Picking Outbound Selesai • ${shipment.outboundNumber}'
            : 'Picking Outbound Sebagian • ${shipment.outboundNumber}',
        allItemsDone
            ? 'Picking fisik ($sku dll) selesai dari Rak $rack ($quantity disiapkan$damageText)$photoText. Laporan dikirim ke Manager.'
            : 'Picking fisik $sku ($quantity unit disiapkan$damageText)$photoText dari Rak $rack dicatat.',
        quantity: quantity,
        barcodes: barcodes.isNotEmpty ? barcodes : [sku],
      );

      notifyListeners();

      if (token != null) {
        await submitOutboundInspection(
          shipmentId: shipment.id,
          items: updatedItems,
          notes:
              damageNotes != null && damageNotes.isNotEmpty
                  ? 'Picking Dok ${shipment.dock} oleh ${staff.name}. Catatan: $damageNotes${photoEvidence != null ? ' [Foto: $photoEvidence]' : ''}'
                  : 'Picking selesai dari rak $rack oleh ${staff.name}',
        );
      }
    }
  }

  void setScanMode(ScanMode mode) {
    if (scanMode != mode) {
      scanMode = mode;
      notifyListeners();
    }
  }

  void clearScanContext() {
    scanSku = null;
    scanRack = null;
    scanQuantity = null;
    scanTaskId = null;
    scanInboundShipmentId = null;
    scanOutboundShipmentId = null;
    scanMode = ScanMode.single;
    notifyListeners();
  }

  Future<void> loadAuditLogs({bool silent = false}) async {
    if (token == null) return;
    try {
      final raw = await api.getAuditLogsMe(token!);
      if (raw != null && raw.isNotEmpty) {
        for (final log in raw) {
          final action = (log['action'] ?? '').toString();
          final actionUpper = action.toUpperCase();

          // Hanya masukkan tindakan yang dilakukan langsung oleh staf di lapangan.
          // Penugasan atau instruksi dari manager cukup disalurkan lewat notifikasi.
          const ignoredManagerActions = {
            'TASK_CREATED',
            'TASK_REASSIGNED',
            'INBOUND_ARRIVED',
          };
          if (ignoredManagerActions.contains(actionUpper)) {
            continue;
          }

          final tableAff = (log['table_affected'] ?? '').toString();
          if (tableAff == 'tasks' || tableAff == 'attendance_logs') {
            continue;
          }

          final actionTitle = _formatAuditAction(action);
          final recordId = log['record_id'];
          final createdAt =
              log['created_at'] != null
                  ? DateTime.tryParse(
                        log['created_at'].toString(),
                      )?.toLocal() ??
                      DateTime.now()
                  : DateTime.now();

          List<String> parsedBarcodes = [];
          if (log['scanned_barcodes'] != null) {
            final rawBc = log['scanned_barcodes'];
            if (rawBc is List) {
              parsedBarcodes = List<String>.from(
                rawBc.map((e) => e.toString()),
              );
            } else if (rawBc is String && rawBc.isNotEmpty) {
              try {
                final dec = jsonDecode(rawBc);
                if (dec is List) {
                  parsedBarcodes = List<String>.from(
                    dec.map((e) => e.toString()),
                  );
                }
              } catch (_) {
                parsedBarcodes =
                    rawBc
                        .split(',')
                        .map((s) => s.trim())
                        .where((s) => s.isNotEmpty)
                        .toList();
              }
            }
          }

          final inbNumber =
              log['inbound_number'] ??
              (recordId != null ? 'INB-#$recordId' : 'Dok');
          final barcodeInfo =
              parsedBarcodes.isNotEmpty
                  ? ' • ${parsedBarcodes.length} unit barcode fisik discan'
                  : '';
          String desc;
          if (tableAff == 'inbound_shipments') {
            desc =
                '$inbNumber$barcodeInfo • Oleh ${log['user_name'] ?? staff.name}';
          } else if (tableAff == 'products') {
            final pSku = log['product_sku'] ?? '';
            final pName = log['product_name'] ?? 'Produk #$recordId';
            desc = '$pName ($pSku) • Oleh ${log['user_name'] ?? staff.name}';
          } else if (tableAff == 'attendance_logs') {
            desc =
                'Absensi ${log['user_name'] ?? staff.name} tercatat di sistem';
          } else {
            desc =
                'Tabel ${log['table_affected'] ?? 'Sistem'} #${recordId ?? '-'} • Oleh ${log['user_name'] ?? staff.name}';
          }

          final exists = _activities.any(
            (a) =>
                a.title == actionTitle &&
                a.time.difference(createdAt).inMinutes.abs() < 2,
          );
          if (!exists) {
            _activities.add(
              Activity(
                actionTitle,
                desc,
                time: createdAt,
                barcodes: parsedBarcodes,
                kind:
                    action.contains('INBOUND')
                        ? MovementKind.stockIn
                        : (action.contains('PUTAWAY')
                            ? MovementKind.putaway
                            : (action.contains('ADJUST') ||
                                    action.contains('VERIFIED')
                                ? MovementKind.rackCount
                                : null)),
              ),
            );
          }
        }
        _activities.sort((a, b) => b.time.compareTo(a.time));
        if (!silent) {
          notifyListeners();
        }
      }
    } catch (e) {
      debugPrint('loadAuditLogs error: $e');
    }
  }

  String _formatAuditAction(String action) {
    switch (action.toUpperCase()) {
      case 'INBOUND_ORDER':
        return 'Inbound Dibuat (Order)';
      case 'INBOUND_INSPECT':
      case 'INBOUND_INSPECTED':
        return 'Inspeksi Dok Inbound';
      case 'INBOUND_REVIEW':
        return 'Inspeksi Selesai (Siap Review)';
      case 'INBOUND_ARRIVED':
        return 'Armada Inbound Tiba';
      case 'INBOUND_COMPLETE':
      case 'INBOUND_RECEIVED':
        return 'Penerimaan Inbound (Selesai)';
      case 'STOCK_IN':
        return 'Stok Masuk';
      case 'STOCK_OUT':
        return 'Stok Keluar';
      case 'PUTAWAY_RELOCATION':
      case 'PRODUCT_LOCATION_UPDATED':
        return 'Putaway Relokasi Rak';
      case 'RACK_STOCK_VERIFIED':
      case 'STOCK_ADJUSTED':
        return 'Verifikasi Opname Rak';
      case 'TASK_CREATED':
        return 'Laporan Selisih / Tugas Dibuat';
      case 'TASK_STATUS_UPDATED':
        return 'Status Tugas Diperbarui';
      case 'TASK_REASSIGNED':
        return 'Pengalihan PIC Tugas';
      case 'ATTENDANCE_CHECK_IN':
        return 'Absensi Masuk (Check-in)';
      case 'ATTENDANCE_CHECK_OUT':
        return 'Absensi Pulang (Check-out)';
      case 'USER_PROFILE_UPDATED':
        return 'Pembaruan Profil Staf';
      case 'OUTBOUND_CREATED':
        return 'Outbound Dijadwalkan';
      case 'OUTBOUND_INSPECT':
      case 'OUTBOUND_INSPECTED':
        return 'Picking & Inspeksi Outbound';
      case 'OUTBOUND_SHIPPED':
        return 'Outbound Dikirim (ACC)';
      case 'WAREHOUSE_UPDATED':
      case 'LAYOUT_PATCHED':
        return 'Tata Letak Gudang Diperbarui';
      default:
        return action.replaceAll('_', ' ');
    }
  }

  void _applyAttendanceLogs(List<Map<String, dynamic>>? logs) {
    if (logs != null && logs.isNotEmpty) {
      final latest = logs.first;
      if (latest['type'] == 'check_in' && latest['scan_time'] != null) {
        final parsed =
            DateTime.tryParse(latest['scan_time'].toString())?.toLocal();
        final now = DateTime.now();
        final isToday =
            parsed != null &&
            parsed.year == now.year &&
            parsed.month == now.month &&
            parsed.day == now.day;
        if (isToday) {
          isCheckedIn = true;
          attendances = [latest];
          lastAttendanceTime = parsed;
          return;
        }
      }
    }
    isCheckedIn = false;
    lastAttendanceTime = null;
    attendances = [];
  }

  Future<void> loadAttendances() async {
    if (token == null) return;
    try {
      final logs = await api.getAttendancesMe(token!);
      _applyAttendanceLogs(logs);
    } catch (e) {
      debugPrint('loadAttendances error: $e');
    }
  }

  Future<String?> checkIn() async {
    final hasShift =
        currentShift.isNotEmpty && currentShift != 'Belum ada jadwal shift';
    if (token != null && !hasShift) {
      return 'Anda belum memiliki jadwal shift aktif';
    }
    if (token != null && !canCheckInNow) {
      if (activeShiftStartAt != null) {
        final openAt = activeShiftStartAt!.subtract(const Duration(minutes: 5));
        if (DateTime.now().isBefore(openAt)) {
          return 'Check-in hanya bisa dilakukan mulai 5 menit sebelum shift (${clock(openAt)} WIB)';
        }
        if (activeShiftEndAt != null && !DateTime.now().isBefore(activeShiftEndAt!)) {
          return 'Jam shift Anda sudah berakhir';
        }
      }
      return 'Check-in belum dibuka';
    }
    final now = DateTime.now();
    if (token == null) {
      isCheckedIn = true;
      lastAttendanceTime = now;
      attendances = [
        {'type': 'check_in', 'scan_time': now.toIso8601String()},
      ];
      _activities.insert(
        0,
        Activity('Check-in Masuk', 'Absensi staf • ${clock(now)}'),
      );
      notifyListeners();
      return null;
    }
    try {
      final res = await api.checkIn(token!);
      if (res['success'] == true) {
        isCheckedIn = true;
        lastAttendanceTime = now;
        attendances = [
          {'type': 'check_in', 'scan_time': now.toIso8601String()},
        ];
        _activities.insert(
          0,
          Activity('Check-in Masuk', 'Absensi staf • ${clock(now)}'),
        );
        notifyListeners();
        return null;
      }
      return res['message'] ?? 'Gagal check-in';
    } catch (e) {
      return 'Error check-in: $e';
    }
  }

  Future<String?> checkOut() async {
    if (token != null && !canCheckOutNow) {
      if (nextShiftStartAt != null && !DateTime.now().isBefore(nextShiftStartAt!)) {
        return 'Batas waktu check-out sudah lewat karena shift berikutnya sudah dimulai (${clock(nextShiftStartAt!)} WIB)';
      }
      return activeShiftEndAt != null
          ? 'Check-out hanya bisa dilakukan mulai 1 jam sebelum shift selesai (${clock(activeShiftEndAt!.subtract(const Duration(hours: 1)))} WIB)'
          : 'Check-out belum dibuka';
    }
    final now = DateTime.now();
    if (token == null) {
      isCheckedIn = false;
      lastAttendanceTime = null;
      attendances = [];
      _activities.insert(
        0,
        Activity('Check-out Pulang', 'Absensi staf • ${clock(now)}'),
      );
      notifyListeners();
      return null;
    }
    try {
      final res = await api.checkOut(token!);
      if (res['success'] == true) {
        // Reset absensi di mobile seketika setelah checkout
        isCheckedIn = false;
        lastAttendanceTime = null;
        attendances = [];
        _activities.insert(
          0,
          Activity('Check-out Pulang', 'Absensi staf • ${clock(now)}'),
        );
        notifyListeners();
        return null;
      }
      return res['message'] ?? 'Gagal check-out';
    } catch (e) {
      return 'Error check-out: $e';
    }
  }

  Future<String?> updateTaskStatus(int taskId, String status) async {
    final rawLower = status.toLowerCase();
    final apiStatus =
        (rawLower == 'completed' || rawLower == 'done') ? 'done' : rawLower;
    final statusLabel = switch (apiStatus) {
      'in_progress' => 'Sedang Dikerjakan',
      'done' => 'Selesai',
      'cancelled' => 'Dibatalkan',
      _ => status,
    };

    // Optimistic update di memori lokal agar UI seketika menghapus tugas dari daftar
    for (final t in tasks) {
      if (_parseInt(t['id']) == taskId) {
        t['status'] = apiStatus;
      }
    }
    for (final n in notifications) {
      if (_parseInt(n['id']) == taskId) {
        n['status'] = apiStatus;
      }
    }
    alerts.removeWhere((a) => a.id == 'T-$taskId');
    notifyListeners();

    if (token == null) {
      _activities.insert(
        0,
        Activity(
          'Status Tugas Diperbarui',
          'Tugas #$taskId diubah menjadi "$statusLabel" • ${staff.name}',
          time: DateTime.now(),
        ),
      );
      return null;
    }

    try {
      // Jika staf belum jadi PIC, ambil alih terlebih dahulu agar backend tidak menolak (HTTP 403)
      final currentTask = tasks.firstWhere(
        (t) => _parseInt(t['id']) == taskId,
        orElse: () => {},
      );
      if (currentTask.isNotEmpty &&
          _parseInt(currentTask['current_assignee_id']) != staff.id) {
        await takeOverTask(taskId);
      }

      final res = await api.updateTaskStatus(
        token: token!,
        taskId: taskId,
        status: apiStatus,
      );
      if (res['success'] == true) {
        _activities.insert(
          0,
          Activity(
            'Status Tugas Diperbarui',
            'Tugas #$taskId diubah menjadi "$statusLabel" • ${staff.name}',
            time: DateTime.now(),
          ),
        );
        await loadFromApi();
        notifyListeners();
        return null;
      }
      return res['message'] ?? 'Gagal update status task';
    } catch (e) {
      return 'Error update status: $e';
    }
  }

  Future<String?> takeOverTask(int taskId, {String? reason}) async {
    if (token == null) {
      for (final t in tasks) {
        if (_parseInt(t['id']) == taskId) {
          t['current_assignee_id'] = staff.id;
          t['assignee_name'] = staff.name;
        }
      }
      _activities.insert(
        0,
        Activity(
          'Tugas Diambil Alih',
          'Tugas #$taskId diambil alih oleh ${staff.name}${reason != null ? ' ($reason)' : ''}',
          time: DateTime.now(),
        ),
      );
      notifyListeners();
      return null;
    }
    try {
      final res = await api.reassignTask(
        token: token!,
        taskId: taskId,
        reason: reason,
      );
      if (res['success'] == true) {
        _activities.insert(
          0,
          Activity(
            'Tugas Diambil Alih',
            'Tugas #$taskId diambil alih oleh ${staff.name}${reason != null ? ' ($reason)' : ''}',
            time: DateTime.now(),
          ),
        );
        await loadFromApi();
        return null;
      }
      return res['message'] ?? 'Gagal mengambil alih task';
    } catch (e) {
      return 'Error takeover: $e';
    }
  }

  void logout() {
    _activities.insert(
      0,
      Activity(
        'Logout Staf • ${staff.name}',
        'Keluar dari sesi aplikasi mobile',
        category: ActivityCategory.attendance,
      ),
    );
    _notificationTimer?.cancel();
    _notificationTimer = null;
    notifications = [];
    readNotificationIds.clear();
    token = null;
    unawaited(BackgroundNotificationService.clearSession());
    isBackendConnected = false;
    currentShift = 'Belum ada jadwal shift';
    locations = [];
    warehouseStorageLocations = [];
    categories = [];
    suppliers = [];
    attendances = [];
    isCheckedIn = false;
    lastAttendanceTime = null;
    loggedIn = false;
    page = 0;
    notifyListeners();
  }

  void navigate(int value) {
    page = value;
    if ((value == 0 || value == 1) && token != null) {
      loadFromApi();
    }
    notifyListeners();
  }

  void setSearch(String value) {
    search = value;
    notifyListeners();
  }

  void applyFilter(StockFilter value) {
    filter = value;
    notifyListeners();
  }

  void readAlert(String id) {
    alerts.firstWhere((a) => a.id == id).read = true;
    notifyListeners();
  }

  String? saveMovement({
    required String sku,
    required int quantity,
    required MovementKind kind,
    String? rack,
    String? label,
    bool bypassValidation = false,
  }) {
    final tag = label ?? kind.name;
    if (quantity <= 0) return 'Quantity must be greater than zero.';
    final item = bySku(sku);
    final location = (rack ?? item.rack).toUpperCase();
    if (!validRack(location) && !bypassValidation) {
      return 'Scan a valid rack barcode.';
    }
    if (kind == MovementKind.stockOut) {
      final available = item.rackCounts[location] ?? 0;
      if (quantity > available) {
        if (bypassValidation || available == 0) {
          item.rackCounts[location] = quantity;
        } else {
          return 'Jumlah barang keluar melebihi stok rak ($available unit).';
        }
      }
      item.rackCounts[location] =
          (item.rackCounts[location] ?? quantity) - quantity;
      item.quantity =
          (item.quantity >= quantity) ? item.quantity - quantity : 0;
    } else if (kind == MovementKind.stockIn) {
      item.rackCounts[location] = (item.rackCounts[location] ?? 0) + quantity;
      item.quantity += quantity;
      if (tag.toLowerCase().contains('putaway')) {
        item.rack = location;
        item.zone =
            'Zone ${location.length > 5 ? location.substring(5, 6) : "A"}';
      }
    } else if (kind == MovementKind.putaway) {
      if (rack == null) return 'Scan a destination rack first.';
      if (location == item.rack && !bypassValidation) {
        return 'Destination must differ from the source rack.';
      }
      final available = item.rackCounts[item.rack] ?? 0;
      if (quantity > available) {
        if (bypassValidation || available == 0) {
          item.rackCounts[item.rack] = quantity;
        } else {
          return 'Putaway exceeds stock in source rack ($available).';
        }
      }
      item.rackCounts[item.rack] =
          (item.rackCounts[item.rack] ?? quantity) - quantity;
      item.rackCounts[location] = (item.rackCounts[location] ?? 0) + quantity;
      if (item.rackCounts[item.rack] == 0 || bypassValidation) {
        item.rack = location;
        item.zone =
            'Zone ${location.length > 5 ? location.substring(5, 6) : "A"}';
      }
    } else {
      return 'Use the rack verification flow for physical counts.';
    }
    alerts.removeWhere((a) => a.sku.toUpperCase() == sku.toUpperCase());
    _activities.insert(
      0,
      Activity(
        '$tag • ${item.name}',
        '${item.sku} • $location • ${staff.name}',
        kind: kind,
        quantity: quantity,
      ),
    );
    if (token != null && item.id != null) {
      Future<void>(() async {
        try {
          bool ok = true;
          if (kind == MovementKind.stockIn || kind == MovementKind.stockOut) {
            final res = await api.createStockTransaction(
              token: token!,
              productId: item.id!,
              type: kind == MovementKind.stockIn ? 'in' : 'out',
              quantity: quantity,
              notes: '$tag from mobile at $location',
            );
            ok = res['success'] == true;
            if (ok && tag.toLowerCase().contains('putaway') && rack != null) {
              await api.updateProductLocation(
                token: token!,
                productId: item.id!,
                location: location,
              );
            }
          } else if (kind == MovementKind.putaway && rack != null) {
            final res = await api.updateProductLocation(
              token: token!,
              productId: item.id!,
              location: location,
            );
            ok = res['success'] == true;
          }
          if (!ok) {
            await loadFromApi(force: true);
            return;
          }
          await loadFromApi(force: true);
        } catch (_) {
          await loadFromApi(force: true);
        }
      });
    }
    scanSku = null;
    scanTaskId = null;
    scanInboundShipmentId = null;
    scanRack = null;
    scanQuantity = null;
    notifyListeners();
    return null;
  }

  Future<Map<String, dynamic>> transferProductRack({
    required int productId,
    required String sku,
    required String sourceRack,
    required String targetRack,
    required int quantity,
  }) async {
    if (token == null || token!.isEmpty) {
      return {'success': false, 'message': 'Sesi login belum aktif.'};
    }
    final res = await api.transferProductRack(
      token: token!,
      productId: productId,
      sourceRack: sourceRack,
      targetRack: targetRack,
      quantity: quantity,
    );
    if (res['success'] == true) {
      await loadFromApi(force: true);
      notifyListeners();
    }
    return res;
  }

  String? verifyRack(String sku, String rack) {
    if (rack.trim().toUpperCase() != bySku(sku).rack) {
      return 'Wrong rack. Scan ${bySku(sku).rack}.';
    }
    return null;
  }

  Future<String?> saveRackCount(String sku, int quantity, bool checked) async {
    if (!checked) return 'Confirm that you physically counted all units.';
    if (quantity < 0) return 'Count cannot be negative.';
    final item = bySku(sku);
    final previous = item.rackCounts[item.rack] ?? 0;
    item.quantity += quantity - previous;
    item.rackCounts[item.rack] = quantity;
    item.discrepancy = false;
    item.pendingVerification = false;
    item.verifiedAt = DateTime.now();
    _activities.insert(
      0,
      Activity(
        'Rack count verified',
        '${item.sku} • ${item.rack} • system $previous → physical $quantity',
        kind: MovementKind.rackCount,
        quantity: quantity,
      ),
    );
    if (token != null && item.id != null) {
      try {
        final res = await api.adjustStock(
          token: token!,
          productId: item.id!,
          physicalQuantity: quantity,
          notes: 'Opname fisik rak ${item.rack} oleh ${staff.name}',
        );
        if (res['success'] == true) {
          await loadFromApi();
        }
      } catch (_) {}
    }
    notifyListeners();
    return null;
  }

  Future<String?> report(String sku, int physical, String reason) async {
    final item = bySku(sku);
    if (physical < 0) return 'Physical count cannot be negative.';
    if (physical == item.quantity) return 'No quantity discrepancy was found.';
    if (reason.trim().length < 5) {
      return 'Please explain the discrepancy (min. 5 characters).';
    }
    item.discrepancy = true;
    item.pendingVerification = true;
    _activities.insert(
      0,
      Activity(
        'Stock discrepancy reported',
        '${item.sku} • system ${item.quantity}, physical $physical • ${reason.trim()}',
      ),
    );
    alerts.insert(
      0,
      WarehouseAlert(
        id: 'R${DateTime.now().microsecondsSinceEpoch}',
        title: 'Discrepancy awaiting manager review',
        message: '${item.sku}: ${reason.trim()}',
        badge: 'ANOMALY',
        sku: sku,
        action: 'rack',
      ),
    );
    if (token != null) {
      try {
        final res = await api.reportDiscrepancy(
          token: token!,
          sku: sku,
          physicalQuantity: physical,
          reason: reason.trim(),
        );
        if (res['success'] == true) {
          await loadFromApi();
        }
      } catch (_) {}
    }
    notifyListeners();
    return null;
  }

  Future<String?> updateStaff(
    String name, [
    String? phone,
    String? emergency,
  ]) async {
    final trimmedName = name.trim();
    if (trimmedName.isEmpty) return 'Nama tidak boleh kosong.';
    if (token != null) {
      final res = await api.updateProfile(token: token!, name: trimmedName);
      if (res['success'] != true) {
        return res['message'] ?? 'Gagal memperbarui profil di server';
      }
    }
    staff.name = trimmedName;
    if (phone != null && phone.trim().isNotEmpty) {
      staff.phone = phone.trim();
    }
    if (emergency != null && emergency.trim().isNotEmpty) {
      staff.emergency = emergency.trim();
    }
    _activities.insert(0, Activity('Profil diperbarui', staff.name));
    notifyListeners();
    return null;
  }

  void setting(String key, bool value) {
    switch (key) {
      case 'haptics':
        staff.haptics = value;
        break;
      case 'acoustic':
        staff.localAcoustic = value;
        break;
      case 'contrast':
        staff.highContrast = value;
        break;
      case 'biometric':
        staff.biometric = value;
        break;
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _notificationTimer?.cancel();
    _connectivityTimer?.cancel();
    _connectivitySub?.cancel();
    super.dispose();
  }
}

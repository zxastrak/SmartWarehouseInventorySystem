import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_background_service/flutter_background_service.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'notification_service.dart';

/// Service latar belakang untuk tetap memantau notifikasi tugas baru
/// meskipun aplikasi SUSUNO di-minimize, layar terkunci, atau ditutup.
class BackgroundNotificationService {
  static const String prefTokenKey = 'susuno_token';
  static const String prefBaseUrlKey = 'susuno_base_url';
  static const String prefNotifiedIdsKey = 'susuno_notified_task_ids';

  static Future<void> init() async {
    if (kIsWeb || !Platform.isAndroid) return;

    final service = FlutterBackgroundService();
    await service.configure(
      androidConfiguration: AndroidConfiguration(
        onStart: onStart,
        autoStart: true,
        autoStartOnBoot: true,
        isForegroundMode: true,
        notificationChannelId: NotificationService.bgChannelId,
        initialNotificationTitle: 'SUSUNO Aktif',
        initialNotificationContent: 'Memantau tugas gudang masuk',
        foregroundServiceNotificationId: 888,
        foregroundServiceTypes: [AndroidForegroundType.dataSync],
      ),
      iosConfiguration: IosConfiguration(
        autoStart: false,
      ),
    );
  }

  static Future<void> saveSession({
    required String token,
    required String baseUrl,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(prefTokenKey, token);
    await prefs.setString(prefBaseUrlKey, baseUrl);
  }

  static Future<void> clearSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(prefTokenKey);
  }

  static Future<void> markTaskNotified(int taskId) async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getStringList(prefNotifiedIdsKey) ?? <String>[];
    final idStr = taskId.toString();
    if (!existing.contains(idStr)) {
      existing.add(idStr);
      if (existing.length > 200) {
        existing.removeRange(0, existing.length - 200);
      }
      await prefs.setStringList(prefNotifiedIdsKey, existing);
    }
  }

  @pragma('vm:entry-point')
  static void onStart(ServiceInstance service) async {
    DartPluginRegistrant.ensureInitialized();
    WidgetsFlutterBinding.ensureInitialized();
    await NotificationService().init();

    if (service is AndroidServiceInstance) {
      service.on('stopService').listen((_) {
        service.stopSelf();
      });
    }

    Timer.periodic(const Duration(seconds: 15), (_) async {
      await _pollNotifications();
    });
  }

  static Future<void> _pollNotifications() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.reload();
      final token = prefs.getString(prefTokenKey);
      final baseUrl = prefs.getString(prefBaseUrlKey);
      if (token == null || token.isEmpty || baseUrl == null || baseUrl.isEmpty) {
        return;
      }

      final uri = Uri.parse('$baseUrl/tasks/notifications');
      final response = await http
          .get(
            uri,
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
              'Authorization': 'Bearer $token',
            },
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode != 200) return;
      final decoded = jsonDecode(response.body);
      if (decoded is! Map || decoded['notifications'] is! List) return;

      final list = List<Map<String, dynamic>>.from(decoded['notifications']);
      final notifiedSet =
          (prefs.getStringList(prefNotifiedIdsKey) ?? <String>[]).toSet();
      bool changed = false;

      for (final n in list) {
        final rawId = n['id'];
        final taskId = rawId is int ? rawId : int.tryParse('$rawId') ?? 0;
        final status = (n['status'] ?? '').toString().toUpperCase();
        if (taskId > 0 &&
            status != 'DONE' &&
            status != 'COMPLETED' &&
            status != 'CANCELLED') {
          final idStr = taskId.toString();
          if (!notifiedSet.contains(idStr)) {
            notifiedSet.add(idStr);
            changed = true;
            final title =
                (n['display_title'] ?? n['title'] ?? 'Tugas Baru dari Manajer')
                    .toString();
            final desc = (n['display_desc'] ??
                    n['description'] ??
                    'Tugas baru telah ditugaskan ke Anda.')
                .toString();
            await NotificationService().showTaskNotification(
              id: taskId,
              title: 'SUSUNO: $title',
              body: desc,
              payload: idStr,
            );
          }
        }
      }

      if (changed) {
        final updated = notifiedSet.toList();
        if (updated.length > 200) {
          updated.removeRange(0, updated.length - 200);
        }
        await prefs.setStringList(prefNotifiedIdsKey, updated);
      }
    } catch (_) {}
  }
}

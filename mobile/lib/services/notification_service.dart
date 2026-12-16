import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// Service untuk menampilkan notifikasi asli sistem Android (Status Bar & Heads-Up Notification)
class NotificationService {
  static final NotificationService _instance = NotificationService._internal();
  factory NotificationService() => _instance;
  NotificationService._internal();

  final FlutterLocalNotificationsPlugin _notificationsPlugin =
      FlutterLocalNotificationsPlugin();

  static const String taskChannelId = 'susuno_tasks_channel_v3';
  static const String taskChannelName = 'Tugas Gudang Susuno';
  static const String bgChannelId = 'susuno_bg_monitor';
  static const String bgChannelName = 'Pemantau Tugas Latar Belakang';

  bool _isInitialized = false;

  /// Inisialisasi service dan channel notifikasi Android
  Future<void> init() async {
    if (_isInitialized) return;

    // Inisialisasi ikon notifikasi Android (menggunakan icon aplikasi resmi Susuno)
    const androidInitSettings =
        AndroidInitializationSettings('@mipmap/ic_launcher');

    // Inisialisasi iOS / macOS
    const darwinInitSettings = DarwinInitializationSettings(
      requestAlertPermission: true,
      requestBadgePermission: true,
      requestSoundPermission: true,
    );

    const initSettings = InitializationSettings(
      android: androidInitSettings,
      iOS: darwinInitSettings,
      macOS: darwinInitSettings,
    );

    try {
      await _notificationsPlugin.initialize(
        initSettings,
        onDidReceiveNotificationResponse: (NotificationResponse response) {
          debugPrint('SUSUNO: Notifikasi diklik: ${response.payload}');
        },
      );

      // Membuat channel Android (aman dijalankan di foreground maupun background isolate)
      if (!kIsWeb && Platform.isAndroid) {
        final androidImpl = _notificationsPlugin
            .resolvePlatformSpecificImplementation<
                AndroidFlutterLocalNotificationsPlugin>();
        if (androidImpl != null) {
          await androidImpl.createNotificationChannel(
            const AndroidNotificationChannel(
              taskChannelId,
              taskChannelName,
              description:
                  'Notifikasi tugas dan instruksi baru dari manajer gudang',
              importance: Importance.max,
              playSound: true,
              sound: RawResourceAndroidNotificationSound('susuno_notif'),
              enableVibration: true,
            ),
          );
          await androidImpl.createNotificationChannel(
            const AndroidNotificationChannel(
              bgChannelId,
              bgChannelName,
              description:
                  'Status aktif pemantau tugas baru saat aplikasi di latar belakang',
              importance: Importance.low,
              playSound: false,
              enableVibration: false,
            ),
          );
        }
      }

      _isInitialized = true;
      debugPrint('SUSUNO: NotificationService berhasil diinisialisasi.');
    } catch (e) {
      debugPrint('SUSUNO: NotificationService init error: $e');
    }
  }

  /// Meminta izin notifikasi sistem (harus dipanggil setelah UI/Activity siap)
  Future<bool> requestPermission() async {
    if (kIsWeb) return false;
    try {
      if (!_isInitialized) {
        await init();
      }
      if (Platform.isAndroid) {
        final androidImpl = _notificationsPlugin
            .resolvePlatformSpecificImplementation<
                AndroidFlutterLocalNotificationsPlugin>();
        if (androidImpl == null) return false;
        final enabled = await androidImpl.areNotificationsEnabled() ?? false;
        if (enabled) return true;
        return await androidImpl.requestNotificationsPermission() ?? false;
      }
      return true;
    } catch (e) {
      debugPrint('SUSUNO: requestPermission error: $e');
      return false;
    }
  }

  /// Menembakkan notifikasi asli ke Status Bar Android
  Future<void> showTaskNotification({
    required int id,
    required String title,
    required String body,
    String? payload,
  }) async {
    if (kIsWeb) return;

    try {
      if (!_isInitialized) {
        await init();
      }

      const androidDetails = AndroidNotificationDetails(
        taskChannelId,
        taskChannelName,
        channelDescription:
            'Notifikasi tugas dan instruksi baru dari manajer gudang',
        importance: Importance.max,
        priority: Priority.high,
        showWhen: true,
        enableVibration: true,
        playSound: true,
        sound: RawResourceAndroidNotificationSound('susuno_notif'),
        icon: '@mipmap/ic_launcher',
      );

      const darwinDetails = DarwinNotificationDetails(
        presentAlert: true,
        presentBadge: true,
        presentSound: true,
      );

      const notificationDetails = NotificationDetails(
        android: androidDetails,
        iOS: darwinDetails,
        macOS: darwinDetails,
      );

      await _notificationsPlugin.show(
        id,
        title,
        body,
        notificationDetails,
        payload: payload,
      );
      debugPrint('SUSUNO: Notifikasi status bar Android terkirim: $title');
    } catch (e) {
      debugPrint('SUSUNO: Gagal menembakkan notifikasi Android: $e');
    }
  }
}

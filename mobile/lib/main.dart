
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:provider/provider.dart';
import 'state/warehouse_state.dart';
import 'i18n/app_i18n.dart';
import 'core/app_theme.dart';
import 'core/app_route_observer.dart';
import 'screens/login_screen.dart';
import 'screens/app_shell.dart';
import 'screens/splash_screen.dart';
import 'services/notification_service.dart';
import 'services/background_notification_service.dart';
import 'widgets/floating_chatbot_button.dart';
import 'widgets/theme_reveal.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await NotificationService().init();
  await BackgroundNotificationService.init();

  // Mode Immersive Sticky: Navigasi bawaan HP (Back, Home, Tab) otomatis tersembunyi,
  // hanya muncul melayang saat pengguna menggesek layar ke atas (swipe up).
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
      systemNavigationBarColor: Colors.transparent,
      systemNavigationBarDividerColor: Colors.transparent,
    ),
  );
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);

  final i18n = await AppI18n.create();

  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => WarehouseState()),
        ChangeNotifierProvider.value(value: i18n),
      ],
      child: const SusunoApp(),
    ),
  );
}

class SusunoApp extends StatefulWidget {
  const SusunoApp({super.key});

  @override
  State<SusunoApp> createState() => _SusunoAppState();
}

class _SusunoAppState extends State<SusunoApp> {
  bool _splashFinished = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      NotificationService().requestPermission();
    });
  }

  @override
  Widget build(BuildContext context) {
    final (loggedIn, highContrast, themeMode, page) = context
        .select<WarehouseState, (bool, bool, ThemeMode, int)>(
          (s) => (s.loggedIn, s.staff.highContrast, s.themeMode, s.page),
        );
    final locale = context.select<AppI18n, Locale>((i) => i.locale);
    return MaterialApp(
      title: 'SUSUNO',
      debugShowCheckedModeBanner: false,
      theme: appTheme(highContrast),
      darkTheme: darkAppTheme(highContrast),
      themeMode: themeMode,
      locale: locale,
      supportedLocales: const [Locale('id', 'ID'), Locale('en', 'US')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      navigatorKey: appNavigatorKey,
      navigatorObservers: [appRouteObserver],
      builder: (context, child) {
        if (child == null) return const SizedBox.shrink();
        if (!_splashFinished || !loggedIn) return ThemeReveal(child: child);
        return ThemeReveal(
          child: Stack(
            children: [
              child,
              if (page != 2) const FloatingChatbotButton(),
            ],
          ),
        );
      },
      home: AnimatedSwitcher(
        duration: const Duration(milliseconds: 600),
        switchInCurve: Curves.easeInOut,
        switchOutCurve: Curves.easeInOut,
        child: !_splashFinished
            ? SplashScreen(
                key: const ValueKey('splash_screen'),
                onFinish: () {
                  setState(() {
                    _splashFinished = true;
                  });
                },
              )
            : (loggedIn
                ? const AppShell(key: ValueKey('app_shell'))
                : const LoginScreen(key: ValueKey('login_screen'))),
      ),
    );
  }
}

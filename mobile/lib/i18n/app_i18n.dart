import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'locales/id.dart';
import 'locales/en.dart';

class AppI18n extends ChangeNotifier {
  static const String storageKey = 'susuno_mobile_lang';
  static const Map<String, Map<String, dynamic>> _dicts = {
    'id': idLocale,
    'en': enLocale,
  };

  String _lang;

  AppI18n([String initialLang = 'id'])
      : _lang = _normalize(initialLang);

  String get lang => _lang;
  Locale get locale => _lang == 'en' ? const Locale('en', 'US') : const Locale('id', 'ID');

  static String _normalize(String? val) {
    if (val != null && val.toLowerCase().startsWith('en')) return 'en';
    return 'id';
  }

  static Future<AppI18n> create() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(storageKey);
      return AppI18n(saved ?? 'id');
    } catch (_) {
      return AppI18n('id');
    }
  }

  Future<void> setLang(String next) async {
    final norm = _normalize(next);
    if (norm == _lang) return;
    _lang = norm;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(storageKey, norm);
    } catch (_) {}
  }

  String t(String key, [Map<String, Object?>? params]) {
    dynamic val = _lookup(_dicts[_lang] ?? idLocale, key);
    val ??= _lookup(idLocale, key);
    val ??= _lookup(enLocale, key);
    if (val is! String) return key;
    if (params == null || params.isEmpty) return val;
    var out = val;
    params.forEach((k, v) {
      out = out.replaceAll('{$k}', v?.toString() ?? '');
    });
    return out;
  }

  String tError(String? code, {String? fallback}) {
    if (code != null && code.trim().isNotEmpty) {
      final key = 'errors.${code.trim()}';
      final translated = t(key);
      if (translated != key) return translated;
    }
    if (fallback != null && fallback.trim().isNotEmpty) return fallback;
    return t('errors.UNKNOWN');
  }

  List<String> get shortWeekdaysMon => _lang == 'en'
      ? const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : const ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

  List<String> get shortWeekdaysSun => _lang == 'en'
      ? const ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : const ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  List<String> get shortMonths => _lang == 'en'
      ? const [
          'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
          'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
        ]
      : const [
          'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
          'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
        ];

  String formatShortDate(DateTime dt) {
    return '${shortWeekdaysSun[dt.weekday % 7]}, ${dt.day} ${shortMonths[dt.month - 1]} ${dt.year}';
  }

  dynamic _lookup(Map<String, dynamic> map, String key) {
    dynamic cur = map;
    for (final part in key.split('.')) {
      if (cur is Map<String, dynamic> && cur.containsKey(part)) {
        cur = cur[part];
      } else {
        return null;
      }
    }
    return cur;
  }
}

extension AppI18nContext on BuildContext {
  /// Use inside `build()` to reactively rebuild on language change.
  String t(String key, [Map<String, Object?>? params]) =>
      watch<AppI18n>().t(key, params);

  /// Use inside callbacks (`onPressed`, `validator`, `showModalBottomSheet`, async).
  String tr(String key, [Map<String, Object?>? params]) =>
      read<AppI18n>().t(key, params);

  /// Translate backend/service error codes safely in callbacks.
  String tError(String? code, {String? fallback}) =>
      read<AppI18n>().tError(code, fallback: fallback);
}

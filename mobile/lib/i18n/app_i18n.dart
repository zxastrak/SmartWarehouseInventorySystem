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
    val ??= _lookup(enLocale, key);
    if (val is! String) return key;
    if (params == null || params.isEmpty) return val;
    var out = val;
    params.forEach((k, v) {
      out = out.replaceAll('{$k}', v?.toString() ?? '');
    });
    return out;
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
  String t(String key, [Map<String, Object?>? params]) =>
      watch<AppI18n>().t(key, params);
}

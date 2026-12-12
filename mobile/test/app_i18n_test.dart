import 'package:flutter_test/flutter_test.dart';
import 'package:susuno_mobile/i18n/app_i18n.dart';
import 'package:susuno_mobile/i18n/locales/en.dart';
import 'package:susuno_mobile/i18n/locales/id.dart';

void _collectKeys(Map<String, dynamic> map, String prefix, Set<String> out) {
  map.forEach((k, v) {
    final path = prefix.isEmpty ? k : '$prefix.$k';
    if (v is Map<String, dynamic>) {
      _collectKeys(v, path, out);
    } else if (v is String) {
      expect(v.trim().isNotEmpty, isTrue, reason: 'Empty translation for $path');
      out.add(path);
    }
  });
}

void main() {
  test('AppI18n switches between id and en while keeping technical terms', () async {
    final i18n = AppI18n('id');
    expect(i18n.lang, 'id');
    expect(i18n.t('common.save'), 'Simpan');
    expect(i18n.t('nav.singleScan'), 'Single Scan');

    await i18n.setLang('en');
    expect(i18n.lang, 'en');
    expect(i18n.t('common.save'), 'Save');
    expect(i18n.t('nav.singleScan'), 'Single Scan');
  });

  test('idLocale and enLocale have 100% key parity and non-empty values', () {
    final idKeys = <String>{};
    final enKeys = <String>{};
    _collectKeys(idLocale, '', idKeys);
    _collectKeys(enLocale, '', enKeys);

    expect(idKeys.difference(enKeys), isEmpty, reason: 'Keys in idLocale missing in enLocale');
    expect(enKeys.difference(idKeys), isEmpty, reason: 'Keys in enLocale missing in idLocale');
  });

  test('AppI18n tError and locale-aware date helpers work for id and en', () async {
    final i18n = AppI18n('id');
    expect(i18n.tError('NETWORK_ERROR'), contains('Koneksi ke server'));
    expect(i18n.shortWeekdaysMon.first, 'Sen');
    expect(i18n.shortMonths[4], 'Mei');

    await i18n.setLang('en');
    expect(i18n.tError('NETWORK_ERROR'), contains('Connection to server'));
    expect(i18n.shortWeekdaysMon.first, 'Mon');
    expect(i18n.shortMonths[4], 'May');
  });
}

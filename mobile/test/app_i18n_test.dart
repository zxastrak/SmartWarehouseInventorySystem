import 'package:flutter_test/flutter_test.dart';
import 'package:susuno_mobile/i18n/app_i18n.dart';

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
}

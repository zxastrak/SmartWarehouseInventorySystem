import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';

class LanguageSwitcher extends StatelessWidget {
  const LanguageSwitcher({super.key});

  @override
  Widget build(BuildContext context) {
    final i18n = context.watch<AppI18n>();
    final dark = isDarkMode(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: dark ? darkElevated : const Color(0xfff1f4eb),
        border: Border.all(color: borderColor(context)),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: ['id', 'en'].map((code) {
          final active = i18n.lang == code;
          return Semantics(
            button: true,
            selected: active,
            label: code == 'id' ? 'Bahasa Indonesia' : 'English',
            child: InkWell(
              onTap: () => i18n.setLang(code),
              borderRadius: BorderRadius.circular(9),
              child: Container(
                constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                alignment: Alignment.center,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: active ? (dark ? darkBrand : brand) : Colors.transparent,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Text(
                  code.toUpperCase(),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: active ? Colors.white : slateColor(context),
                  ),
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}

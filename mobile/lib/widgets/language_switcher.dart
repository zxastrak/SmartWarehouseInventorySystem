import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';

class LanguageSwitcher extends StatelessWidget {
  final bool compact;

  const LanguageSwitcher({super.key, this.compact = false});

  @override
  Widget build(BuildContext context) {
    final i18n = context.watch<AppI18n>();
    final dark = isDarkMode(context);
    return Container(
      padding: EdgeInsets.all(compact ? 2 : 3),
      decoration: BoxDecoration(
        color: dark ? darkElevated : const Color(0xfff1f4eb),
        border: Border.all(color: borderColor(context)),
        borderRadius: BorderRadius.circular(compact ? 9 : 12),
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
              borderRadius: BorderRadius.circular(compact ? 7 : 9),
              child: Container(
                constraints: BoxConstraints(
                  minWidth: compact ? 30 : 44,
                  minHeight: compact ? 28 : 44,
                ),
                alignment: Alignment.center,
                padding: EdgeInsets.symmetric(
                  horizontal: compact ? 7 : 10,
                  vertical: compact ? 3 : 6,
                ),
                decoration: BoxDecoration(
                  color: active ? (dark ? darkBrand : brand) : Colors.transparent,
                  borderRadius: BorderRadius.circular(compact ? 7 : 9),
                ),
                child: Text(
                  code.toUpperCase(),
                  style: TextStyle(
                    fontSize: compact ? 10.5 : 12,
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

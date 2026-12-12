import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/app_theme.dart';
import '../i18n/app_i18n.dart';

class LanguageSwitcher extends StatelessWidget {
  final bool compact;
  final bool onBrand;
  final bool onLight;

  const LanguageSwitcher({
    super.key,
    this.compact = false,
    this.onBrand = false,
    this.onLight = false,
  });

  @override
  Widget build(BuildContext context) {
    final i18n = context.watch<AppI18n>();
    final dark = isDarkMode(context);
    final isEn = i18n.lang == 'en';
    final pillW = compact ? 32.0 : 38.0;
    final pillH = compact ? 26.0 : 30.0;
    final activeBg = onBrand ? Colors.white : (dark ? darkBrand : brand);
    final activeFg = onBrand ? mint : Colors.white;
    final inactiveFg =
        onBrand ? Colors.white : (onLight ? brandInk : (dark ? darkMuted : brandInk));

    return Container(
      padding: EdgeInsets.all(compact ? 2 : 2.5),
      decoration: BoxDecoration(
        color: Colors.transparent,
        border: Border.all(
          color: onBrand
              ? Colors.white.withValues(alpha: 0.45)
              : controlBorderColor(context),
        ),
        borderRadius: BorderRadius.circular(compact ? 8 : 10),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: SizedBox(
          width: pillW * 2,
          height: pillH,
          child: Stack(
            children: [
              AnimatedAlign(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                alignment: isEn ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  width: pillW,
                  height: pillH,
                  decoration: BoxDecoration(
                    color: activeBg,
                    borderRadius: BorderRadius.circular(compact ? 6 : 8),
                  ),
                ),
              ),
              Row(
                children: ['id', 'en'].map((code) {
                  final active = i18n.lang == code;
                  return Semantics(
                    button: true,
                    selected: active,
                    label: code == 'id' ? 'Bahasa Indonesia' : 'English',
                    child: InkWell(
                      onTap: () => i18n.setLang(code),
                      borderRadius: BorderRadius.circular(compact ? 6 : 8),
                      child: SizedBox(
                        width: pillW,
                        height: pillH,
                        child: Center(
                          child: AnimatedDefaultTextStyle(
                            duration: const Duration(milliseconds: 200),
                            style: TextStyle(
                              fontFamily: appFont,
                              fontSize: compact ? 10.5 : 11,
                              fontWeight: FontWeight.w800,
                              color: active ? activeFg : inactiveFg,
                            ),
                            child: Text(code.toUpperCase()),
                          ),
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

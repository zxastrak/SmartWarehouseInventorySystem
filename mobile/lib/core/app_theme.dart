import 'package:flutter/material.dart';

// Warna Brand Mint SUSUNO (sesuai logo #60B39F)
const mintLogo = Color(0xff60b39f); // Warna dekoratif logo SUSUNO #60B39F
const mint = Color(0xff25705e); // Mint solid WCAG AA (5.90:1 dengan teks putih)
const forest = Color(0xff25705e); // Deep mint forest (untuk status sukses / selesai)
const olive = mint; // Kompatibilitas mundur mengarah ke mint
const ink = Color(0xff0f172a);
const muted = Color(0xff596153); // WCAG AA 6.09:1 di atas canvas terang
const canvas = Color(0xfff9f9ff);
const line = Color(0xffe2e8f0);
const lavender = Color(0xffe8edff);
const danger = Color(0xffbe123c); // WCAG AA >5.8:1 dengan teks putih & latar terang
const amber = Color(0xffb45309); // WCAG AA >4.7:1 dengan latar terang

// Dark Mode Tokens (Neutral Charcoal & Crisp SUSUNO Mint)
const darkCanvas = Color(0xff0f1114);
const darkSurface = Color(0xff181b1f);
const darkElevated = Color(0xff22262b);
const darkInk = Color(0xfff1f5f9);
const darkSlate = Color(0xffcbd5e1);
const darkMuted = Color(0xff94a3b8);
const darkLine = Color(0xff2a3038);
const darkBrand = Color(0xff25705e);
const darkBrandInk = Color(0xff7cd9c2); // 10.34:1 on darkSurface
const darkBrandSoft = Color(0xff162e29);

// WCAG AA UI Control Borders (>= 3.0:1 against surface/elevated)
const lightControlBorder = Color(0xff7b8778); // 3.60:1 on #f8fafc, 3.75:1 on white
const darkControlBorder = Color(0xff64748b); // 3.20:1 on darkElevated, 3.63:1 on darkSurface
const lightHighContrastBorder = Color(0xff191d17);
const darkHighContrastBorder = Color(0xffeef3eb);

// Semantic Status Tokens (Light & Dark WCAG AA Verified)
const lightSuccessBg = Color(0xfff0fdf4);
const lightSuccessBorder = Color(0xff86efac);
const lightSuccessText = Color(0xff166534); // 6.81:1 on lightSuccessBg
const darkSuccessBg = Color(0xff132a1c);
const darkSuccessBorder = Color(0xff2f6b47);
const darkSuccessText = Color(0xff86efac); // 10.87:1 on darkSuccessBg

const lightInfoBg = Color(0xffecfeff);
const lightInfoBorder = Color(0xff67e8f9);
const lightInfoText = Color(0xff0e7490); // 5.15:1 on lightInfoBg
const darkInfoBg = Color(0xff0f2933);
const darkInfoBorder = Color(0xff1d5d73);
const darkInfoText = Color(0xff67e8f9); // 10.46:1 on darkInfoBg

const lightWarningBg = Color(0xfffef3c7);
const lightWarningBorder = Color(0xfff59e0b);
const lightWarningText = Color(0xff92400e); // 6.37:1 on lightWarningBg
const darkWarningBg = Color(0xff2e220b);
const darkWarningBorder = Color(0xff855812);
const darkWarningText = Color(0xfffcd34d); // 10.79:1 on darkWarningBg

const lightDangerBg = Color(0xfffdecec);
const lightDangerBorder = Color(0xfffca5a5);
const lightDangerText = Color(0xff9f1239); // 7.02:1 on lightDangerBg
const darkDangerBg = Color(0xff33161b);
const darkDangerBorder = Color(0xff8c2d3c);
const darkDangerText = Color(0xfffda4af); // 8.74:1 on darkDangerBg

bool isDarkMode(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark;
Color surfaceColor(BuildContext context) =>
    isDarkMode(context) ? darkSurface : Colors.white;
Color elevatedColor(BuildContext context) =>
    isDarkMode(context) ? darkElevated : const Color(0xfff8fafc);
Color canvasColor(BuildContext context) =>
    isDarkMode(context) ? darkCanvas : canvas;
Color inkColor(BuildContext context) =>
    isDarkMode(context) ? darkInk : brandInk;
Color slateColor(BuildContext context) =>
    isDarkMode(context) ? darkSlate : brandSlate;
Color mutedColor(BuildContext context) =>
    isDarkMode(context) ? darkMuted : muted;
Color borderColor(BuildContext context) =>
    isDarkMode(context) ? darkLine : line;
Color controlBorderColor(BuildContext context, {bool highContrast = false}) {
  final dark = isDarkMode(context);
  if (highContrast) return dark ? darkHighContrastBorder : lightHighContrastBorder;
  return dark ? darkControlBorder : lightControlBorder;
}
Color brandFillColor(BuildContext context) =>
    isDarkMode(context) ? darkBrand : brand;
Color brandTextColor(BuildContext context) =>
    isDarkMode(context) ? darkBrandInk : brand;
Color brandSoftColor(BuildContext context) =>
    isDarkMode(context) ? darkBrandSoft : brandSoft;
Color brandSoftBorderColor(BuildContext context) =>
    isDarkMode(context) ? darkBrand : brandSoftBorder;
Color dangerTextColor(BuildContext context) =>
    isDarkMode(context) ? const Color(0xfffb7185) : danger;
Color warningTextColor(BuildContext context) =>
    isDarkMode(context) ? const Color(0xfffbbf24) : amber;
Color infoTextColor(BuildContext context) =>
    isDarkMode(context) ? const Color(0xff38bdf8) : lightInfoText;
Color successTextColor(BuildContext context) =>
    isDarkMode(context) ? const Color(0xff4ade80) : const Color(0xff15803d);

// Nama family font, harus sama persis dengan yang dideklarasikan di pubspec.yaml.
const appFont = 'PlusJakartaSans';

// -----------------------------------------------------------------------------
// BRAND TOKENS (design language tema HIJAU MINT SUSUNO).
// -----------------------------------------------------------------------------
const brand = mint; // hijau mint aksi utama (tombol, tab aktif, ikon)
const brandSoft = Color(0xffe8f6f2); // latar ikon / item terpilih (mint pastel muda)
const brandSoftBorder = Color(0xffbfe5dc); // border mint lembut
const brandGradientStart = Color(0xffdaf1ea); // mint lembut
const brandGradientEnd = mintLogo; // hijau mint logo SUSUNO (#60B39F)
const brandInk = Color(0xff111827); // judul
const brandSlate = Color(0xff475569); // teks isi
const brandHeroInk = Color(0xff18181b); // teks di atas gradien
const brandHeroSub = Color(0xff1f2937); // 5.90:1 di atas mintLogo (#60b39f)
const brandCardShadow = [
  BoxShadow(color: Color(0x0a000000), blurRadius: 4, offset: Offset(0, 1)),
];

// -----------------------------------------------------------------------------
// ThemeData global. Halaman yang belum di-redesign ikut mewarisi bentuk dan
// warna baru dari sini (tombol pill, input membulat, chip pill).
// -----------------------------------------------------------------------------
ThemeData appTheme(bool contrast) => ThemeData(
  useMaterial3: true,
  fontFamily: appFont,
  colorScheme: ColorScheme.fromSeed(seedColor: brand, primary: brand),
  scaffoldBackgroundColor: canvas,
  focusColor: brand.withValues(alpha: 0.16),
  hoverColor: brand.withValues(alpha: 0.06),
  visualDensity: VisualDensity.standard,
  textTheme: ThemeData.light().textTheme
      .apply(fontFamily: appFont, bodyColor: ink, displayColor: ink)
      .copyWith(
        bodyLarge: const TextStyle(fontSize: 16, color: ink),
        bodyMedium: const TextStyle(fontSize: 14, color: ink),
        bodySmall: const TextStyle(fontSize: 12, color: muted),
      ),
  appBarTheme: const AppBarTheme(
    backgroundColor: canvas,
    foregroundColor: brandInk,
    surfaceTintColor: Colors.transparent,
    elevation: 0,
    scrolledUnderElevation: 0,
    centerTitle: false,
    titleTextStyle: TextStyle(
      fontSize: 18,
      color: brandInk,
      fontWeight: FontWeight.w900,
      letterSpacing: -0.3,
    ),
  ),
  inputDecorationTheme: InputDecorationTheme(
    isDense: false,
    filled: true,
    fillColor: const Color(0xfff8fafc),
    hintStyle: const TextStyle(fontSize: 13, color: muted),
    labelStyle: const TextStyle(fontSize: 13, color: muted),
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: BorderSide(color: contrast ? lightHighContrastBorder : lightControlBorder),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: BorderSide(color: contrast ? lightHighContrastBorder : lightControlBorder),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: const BorderSide(color: brand, width: 1.8),
    ),
  ),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      backgroundColor: brand,
      foregroundColor: Colors.white,
      elevation: 0,
      minimumSize: const Size(0, 48),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
    ),
  ),
  outlinedButtonTheme: OutlinedButtonThemeData(
    style: OutlinedButton.styleFrom(
      foregroundColor: brand,
      minimumSize: const Size(0, 48),
      side: BorderSide(
        color: contrast ? lightHighContrastBorder : lightControlBorder,
        width: 1.5,
      ),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
    ),
  ),
  textButtonTheme: TextButtonThemeData(
    style: TextButton.styleFrom(
      foregroundColor: brand,
      textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
      minimumSize: const Size(0, 44),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
    ),
  ),
  chipTheme: ChipThemeData(
    backgroundColor: const Color(0xfff7f9fd),
    selectedColor: brandSoft,
    side: const BorderSide(color: line),
    labelStyle: const TextStyle(
      fontSize: 12,
      color: ink,
      fontWeight: FontWeight.w600,
    ),
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    shape: const StadiumBorder(),
  ),
  bottomSheetTheme: const BottomSheetThemeData(
    backgroundColor: Colors.white,
    surfaceTintColor: Colors.transparent,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
  ),
  dialogTheme: DialogThemeData(
    backgroundColor: Colors.white,
    surfaceTintColor: Colors.transparent,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    titleTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 18,
      fontWeight: FontWeight.w900,
      letterSpacing: -0.3,
      color: brandInk,
    ),
    contentTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 13,
      fontWeight: FontWeight.w500,
      color: brandSlate,
      height: 1.45,
    ),
  ),
  snackBarTheme: SnackBarThemeData(
    behavior: SnackBarBehavior.floating,
    backgroundColor: brandInk,
    contentTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 13,
      fontWeight: FontWeight.w600,
      color: Colors.white,
    ),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
  ),
);

ThemeData darkAppTheme(bool contrast) => ThemeData(
  useMaterial3: true,
  brightness: Brightness.dark,
  fontFamily: appFont,
  colorScheme: ColorScheme.fromSeed(
    seedColor: darkBrand,
    brightness: Brightness.dark,
    primary: darkBrand,
    onPrimary: Colors.white,
    surface: darkSurface,
    onSurface: darkInk,
    error: const Color(0xfffb7185),
    onError: darkCanvas,
    outline: darkControlBorder,
    outlineVariant: darkLine,
  ),
  scaffoldBackgroundColor: darkCanvas,
  focusColor: darkBrandInk.withValues(alpha: 0.20),
  hoverColor: darkBrandInk.withValues(alpha: 0.08),
  visualDensity: VisualDensity.standard,
  textTheme: ThemeData.dark().textTheme
      .apply(fontFamily: appFont, bodyColor: darkInk, displayColor: darkInk)
      .copyWith(
        bodyLarge: const TextStyle(fontSize: 16, color: darkInk),
        bodyMedium: const TextStyle(fontSize: 14, color: darkInk),
        bodySmall: const TextStyle(fontSize: 12, color: darkMuted),
      ),
  appBarTheme: const AppBarTheme(
    backgroundColor: darkCanvas,
    foregroundColor: darkInk,
    surfaceTintColor: Colors.transparent,
    elevation: 0,
    scrolledUnderElevation: 0,
    centerTitle: false,
    titleTextStyle: TextStyle(
      fontSize: 18,
      color: darkInk,
      fontWeight: FontWeight.w900,
      letterSpacing: -0.3,
    ),
  ),
  inputDecorationTheme: InputDecorationTheme(
    isDense: false,
    filled: true,
    fillColor: darkElevated,
    hintStyle: const TextStyle(fontSize: 13, color: darkMuted),
    labelStyle: const TextStyle(fontSize: 13, color: darkMuted),
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: const BorderSide(color: darkLine),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: BorderSide(color: contrast ? darkInk : darkLine),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(16),
      borderSide: const BorderSide(color: mintLogo, width: 1.8),
    ),
  ),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      backgroundColor: darkBrand,
      foregroundColor: Colors.white,
      elevation: 0,
      minimumSize: const Size(0, 48),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
    ),
  ),
  outlinedButtonTheme: OutlinedButtonThemeData(
    style: OutlinedButton.styleFrom(
      foregroundColor: darkBrandInk,
      minimumSize: const Size(0, 48),
      side: BorderSide(
        color: contrast ? darkHighContrastBorder : darkControlBorder,
        width: 1.5,
      ),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
    ),
  ),
  textButtonTheme: TextButtonThemeData(
    style: TextButton.styleFrom(
      foregroundColor: darkBrandInk,
      textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
      minimumSize: const Size(0, 44),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
    ),
  ),
  elevatedButtonTheme: ElevatedButtonThemeData(
    style: ElevatedButton.styleFrom(
      backgroundColor: darkBrand,
      foregroundColor: Colors.white,
      minimumSize: const Size(0, 44),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      shape: const StadiumBorder(),
    ),
  ),
  chipTheme: ChipThemeData(
    backgroundColor: darkElevated,
    selectedColor: darkBrandSoft,
    side: const BorderSide(color: darkLine),
    labelStyle: const TextStyle(
      fontSize: 12,
      color: darkInk,
      fontWeight: FontWeight.w600,
    ),
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    shape: const StadiumBorder(),
  ),
  bottomSheetTheme: const BottomSheetThemeData(
    backgroundColor: darkSurface,
    surfaceTintColor: Colors.transparent,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
  ),
  dialogTheme: DialogThemeData(
    backgroundColor: darkSurface,
    surfaceTintColor: Colors.transparent,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    titleTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 18,
      fontWeight: FontWeight.w900,
      letterSpacing: -0.3,
      color: darkInk,
    ),
    contentTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 13,
      fontWeight: FontWeight.w500,
      color: darkSlate,
      height: 1.45,
    ),
  ),
  snackBarTheme: SnackBarThemeData(
    behavior: SnackBarBehavior.floating,
    backgroundColor: brandInk,
    contentTextStyle: const TextStyle(
      fontFamily: appFont,
      fontSize: 13,
      fontWeight: FontWeight.w600,
      color: Colors.white,
    ),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
  ),
);

String formatNumber(num number) {
  final str = number.toStringAsFixed(0);
  final regex = RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))');
  return str.replaceAllMapped(regex, (m) => '${m[1]}.');
}

String formatRupiah(num number) {
  return 'Rp ${formatNumber(number)}';
}


# Dokumentasi Tema Gelap Mobile SUSUNO (`mobile/`)

> **Sistem Tema Gelap Aplikasi Mobile Flutter SUSUNO**  
> Dokumentasi teknis token warna, konfigurasi `ThemeData`, persistensi preferensi, dan helper kontekstual tema gelap pada aplikasi handheld/mobile.

---

## 1. Ringkasan Arsitektur

Implementasi tema gelap di aplikasi mobile tersebar pada 4 komponen utama:

| Komponen | Lokasi File | Peran |
| :--- | :--- | :--- |
| **Token & ThemeData** | [`mobile/lib/core/app_theme.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/core/app_theme.dart) | Mendefinisikan palet warna dark mode, helper kontekstual, dan builder `darkAppTheme(bool contrast)`. |
| **Root MaterialApp** | [`mobile/lib/main.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/main.dart) | Menghubungkan `theme`, `darkTheme`, dan `themeMode` dari `WarehouseState`. |
| **State & Persistensi** | [`mobile/lib/state/warehouse_state.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/state/warehouse_state.dart) | Memuat dan menyimpan pilihan tema (`susuno_theme`) serta mode kontras tinggi (`susuno_high_contrast`) ke `SharedPreferences`. |
| **UI Pengaturan** | [`mobile/lib/screens/profile_screen.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/screens/profile_screen.dart) | Kontrol pemilih tema Terang (`light`) / Gelap (`dark`) pada halaman Profil staf. |

---

## 2. Token Warna Dark Mode (`app_theme.dart`)

### 2.1 Token Permukaan, Teks & Brand

Didefinisikan di [`app_theme.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/core/app_theme.dart#L17-L32):

| Konstanta | Hex / Nilai | Kegunaan |
| :--- | :--- | :--- |
| `darkCanvas` | `#0f1114` | Latar belakang utama (`scaffoldBackgroundColor`, `AppBar`) |
| `darkSurface` | `#181b1f` | Permukaan kartu, bottom sheet, dialog (`colorScheme.surface`) |
| `darkElevated` | `#22262b` | Input field (`fillColor`), chip, elemen terangkat |
| `darkInk` | `#f1f5f9` | Warna teks utama & judul (`onSurface`, `bodyColor`, `displayColor`) |
| `darkSlate` | `#cbd5e1` | Teks isi dialog & konten sekunder berbobot |
| `darkMuted` | `#94a3b8` | Hint input, label sekunder, caption (`bodySmall`) |
| `darkLine` | `#2a3038` | Garis pembatas kartu, divider, border default |
| `darkBrand` | `#25705e` | Warna aksen primer tombol (`FilledButton`, `ElevatedButton`) |
| `darkBrandInk` | `#7cd9c2` | Teks link, label `OutlinedButton` / `TextButton` (**10.34:1** di atas `darkSurface`) |
| `darkBrandSoft` | `#162e29` | Latar chip terpilih (`chipTheme.selectedColor`) dan sorotan lembut |
| `darkControlBorder` | `#64748b` | Border kontrol interaktif (**3.20:1** di `darkElevated`, **3.63:1** di `darkSurface`) |
| `darkHighContrastBorder` | `#eef3eb` | Border khusus saat mode High Contrast (`contrast == true`) aktif |

### 2.2 Token Status Semantik

Didefinisikan di [`app_theme.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/core/app_theme.dart#L34-L61):

| Status | Background | Border | Text |
| :--- | :--- | :--- | :--- |
| **Success** | `darkSuccessBg` (`#132a1c`) | `darkSuccessBorder` (`#2f6b47`) | `darkSuccessText` (`#86efac`, **10.87:1**) |
| **Info** | `darkInfoBg` (`#0f2933`) | `darkInfoBorder` (`#1d5d73`) | `darkInfoText` (`#67e8f9`, **10.46:1**) |
| **Warning** | `darkWarningBg` (`#fef3c7`) | `darkWarningBorder` (`#f59e0b`) | `darkWarningText` (`#92400e`, **6.37:1**) |
| **Danger** | `darkDangerBg` (`#33161b`) | `darkDangerBorder` (`#8c2d3c`) | `darkDangerText` (`#fda4af`, **8.74:1**) |

> [!NOTE]
> `darkWarningBg`, `darkWarningBorder`, dan `darkWarningText` saat ini masih memakai nilai hex terang (`#fef3c7` / `#92400e`) agar kontras di atas badge tetap terjaga (**6.37:1**), sehingga badge warning tampil kontras sebagai highlight amber.

---

## 3. Helper Kontekstual (`app_theme.dart`)

Agar widget tidak perlu menulis logika `Theme.of(context).brightness` secara berulang, `app_theme.dart` menyediakan helper berikut ([baris 63–99](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/core/app_theme.dart#L63-L99)):

| Fungsi Helper | Return di Dark Mode | Return di Light Mode |
| :--- | :--- | :--- |
| `isDarkMode(context)` | `true` | `false` |
| `canvasColor(context)` | `darkCanvas` (`#0f1114`) | `canvas` (`#f9f9ff`) |
| `surfaceColor(context)` | `darkSurface` (`#181b1f`) | `Colors.white` |
| `elevatedColor(context)` | `darkElevated` (`#22262b`) | `#f8fafc` |
| `inkColor(context)` | `darkInk` (`#f1f5f9`) | `brandInk` |
| `slateColor(context)` | `darkSlate` (`#cbd5e1`) | `brandSlate` |
| `mutedColor(context)` | `darkMuted` (`#94a3b8`) | `muted` (`#596153`) |
| `borderColor(context)` | `darkLine` (`#2a3038`) | `line` (`#e2e8f0`) |
| `controlBorderColor(context, {highContrast})` | `darkControlBorder` / `darkHighContrastBorder` | `lightControlBorder` / `lightHighContrastBorder` |
| `brandFillColor(context)` | `darkBrand` (`#25705e`) | `brand` |
| `brandTextColor(context)` | `darkBrandInk` (`#7cd9c2`) | `brand` |
| `brandSoftColor(context)` | `darkBrandSoft` (`#162e29`) | `brandSoft` |
| `brandSoftBorderColor(context)` | `darkBrand` | `brandSoftBorder` |
| `dangerTextColor(context)` | `#fb7185` | `danger` (`#be123c`) |
| `warningTextColor(context)` | `#fbbf24` | `amber` (`#b45309`) |
| `infoTextColor(context)` | `#38bdf8` | `lightInfoText` (`#0e7490`) |
| `successTextColor(context)` | `#4ade80` | `#15803d` |

---

## 4. Konfigurasi `darkAppTheme(bool contrast)`

Fungsi `darkAppTheme(bool contrast)` di [`app_theme.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/core/app_theme.dart#L256-L406) mengonfigurasi Material 3 (`useMaterial3: true`, `brightness: Brightness.dark`, `fontFamily: 'PlusJakartaSans'`):

- **ColorScheme**: `ColorScheme.fromSeed` dengan `seedColor: darkBrand`, `surface: darkSurface`, `onSurface: darkInk`, `error: #fb7185`, `outline: darkControlBorder`, `outlineVariant: darkLine`.
- **Input (`inputDecorationTheme`)**: `fillColor: darkElevated`, radius `16`, border fokus `mintLogo` (`#60b39f`, lebar `1.8`). Saat `contrast == true`, `enabledBorder` naik menjadi `darkInk`.
- **Tombol**:
  - `FilledButton` & `ElevatedButton`: `darkBrand` (`#25705e`) dengan teks putih, bentuk `StadiumBorder`, tinggi minimum `48px` (`44px` untuk `ElevatedButton`).
  - `OutlinedButton`: teks `darkBrandInk`, border `darkControlBorder` (atau `darkHighContrastBorder` saat `contrast == true`).
  - `TextButton`: teks `darkBrandInk`, tinggi minimum `44px`.
- **Overlay (`BottomSheet` & `Dialog`)**: latar `darkSurface`, `surfaceTintColor: Colors.transparent` agar tidak muncul tint Material 3 yang memudarkan warna gelap.

---

## 5. Manajemen State & Persistensi (`WarehouseState`)

Pada [`warehouse_state.dart`](file:///c:/Users/Miftahul%20Huda/Documents/Pindah/Susuno/mobile/lib/state/warehouse_state.dart#L34-L66):

1. **Key `SharedPreferences`**:
   - `susuno_theme`: menyimpan nilai `'light'`, `'dark'`, atau `'system'` (default `'light'`).
   - `susuno_high_contrast`: menyimpan boolean mode kontras tinggi.
2. **Getter `themeMode`**: memetakan `staff.themePreference` ke `ThemeMode.dark`, `ThemeMode.system`, atau `ThemeMode.light`.
3. **Method `setThemePreference(String pref)`**: menormalisasi nilai, memanggil `notifyListeners()`, lalu menyimpannya secara asinkron ke `SharedPreferences`.
4. **Koneksi di `main.dart`**: `SusunoApp` memantau `(s.staff.highContrast, s.themeMode)` via `context.select` dan meneruskannya ke `MaterialApp(theme: appTheme(highContrast), darkTheme: darkAppTheme(highContrast), themeMode: themeMode)`.

---

## 6. Panduan Pengembang saat Menambah Layar Baru

1. **Gunakan helper warna dari `app_theme.dart`** (`surfaceColor(context)`, `elevatedColor(context)`, `inkColor(context)`, `mutedColor(context)`, `borderColor(context)`) alih-alih menulis `Colors.white` atau `Color(0xff0f172a)` secara langsung.
2. **Gunakan token status semantik** (`isDarkMode(context) ? darkSuccessBg : lightSuccessBg`, dst.) untuk badge, banner, dan status card.
3. **Pastikan kontras batas kontrol interaktif** menggunakan `controlBorderColor(context, highContrast: s.staff.highContrast)` agar tetap memenuhi rasio non-teks `>= 3.0:1` pada kedua tema.

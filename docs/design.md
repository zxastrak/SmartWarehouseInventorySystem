# SUSUNO Design System & Style Guide (`docs/design.md`)

> **Sistem Desain Resmi SUSUNO (Smart Warehouse Inventory System)**  
> Panduan terpadu untuk estetika visual, palet warna, tipografi, komponen antarmuka, dan standarisasi UX pada platform **Web (Manager Workspace)** dan **Mobile (Handheld Dok/Gudang)**.

---

## 1. Filosofi Desain & Karakter Visual

SUSUNO mengusung konsep **"Modern Industrial Forest & Clean Ergonomic Warehouse"**:
- **Tegas, Bersih, dan Profesional**: Mengutamakan kejelasan data pergudangan (kuantitas, SKU, status dok, telemetry) tanpa distraksi visual.
- **Palet Bertema Mint & Industri (Mint-Forest-Slate)**: Menghindari warna jenuh generik; menggunakan gradasi *Mint Green* (`#449e8a` / `#60b39f`) dan *Forest Deep* (`#2e5b32`) yang menenangkan mata saat digunakan berjam-jam di ruang kontrol atau dok.
- **Fungsionalitas Berbasis Peran (Role-driven Ergonomics)**:
  - **Web (Manager)**: Tampilan luas, densitas data tinggi, hierarki tabel yang rapi, dan konfirmasi alur kerja bertahap (*Read-Only review & ACC*).
  - **Mobile (Staf Lapangan)**: Tombol sentuh besar (*touch-friendly* min 44px), kontras tinggi, visual chip barcode yang jelas, dan alur scan tanpa hambatan.

---

## 2. Palet Warna & Semantic Tokens

### 2.1 Warna Utama (Brand & Accent)

| Token Name | Hex Code | Flutter / Web Value | Rasio Kontras & Penggunaan Utama |
| :--- | :--- | :--- | :--- |
| **Mint Primary (Surface AA)** | `#286b5c` | `Color(0xff25705e)` | Background tombol aksi primer (`#ffffff` di atas `#286b5c` = **6.27:1**, Mobile **5.90:1**), header/atas sidebar |
| **Mint Accent (Grafis)** | `#449e8a` | `Color(0xff439e8a)` *(Logo: `#60b39f`)* | Aksen grafis, border aktif, ikon non-teks kecil, fokus indikator |
| **Forest Deep** | `#2e5b32` | `Color(0xff2e5b32)` | Gradasi bawah sidebar (`#ffffff` = **7.90:1**), hover tombol primer, teks sukses kuat |
| **Mint Light / Soft** | `#bcf0ba` | `Color(0xffe8f6f2)` | Indikator aktif sidebar, highlight kartu/aksi sekunder (teks `#191d17` / `#2e5b32` = **6.14:1+**) |
| **Dark Charcoal / Ink** | `#191d17` | `Color(0xff191d17)` | Warna teks utama, judul tebal, kontras tinggi (**16.1:1** di `#f8f9f5`) |
| **Slate Muted (AA)** | `#596153` | `Color(0xff596153)` | Teks sekunder, label formulir, keterangan waktu (**6.09:1** di `#f8f9f5`, **6.44:1** di `#ffffff`) |
| **Border Line** | `#dfe4d9` | `Color(0xffe2e8f0)` | Garis pembatas kartu, tabel border, divider |
| **Canvas / Background** | `#f8f9f5` | `Color(0xfff8f9f5)` | Latar belakang halaman aplikasi |
| **Card Surface** | `#ffffff` | `Colors.white` | Latar kartu dashboard, form container, modal |

---

### 2.2 Status Semantik (Semantic Status Colors - WCAG AA Verified)

Digunakan secara konsisten untuk badge status pengiriman inbound/outbound, stok kritis, dan alert audit. **Wajib menggunakan warna teks gelap terstandarisasi di bawah ini** (rasio kontras `>= 4.9:1` terhadap background badge):

```
🟢 SUCCESS / RECEIVED / IN-STOCK
   Light -> Background: #f0fdf4 | Border: #86efac | Text: #166534 (6.81:1)
   Dark  -> Background: #132a1c | Border: #2f6b47 | Text: #86efac (9.62:1)

🔵 INSPECTING / ARRIVED / ACTIVE DOCK
   Light -> Background: #ecfeff | Border: #67e8f9 | Text: #0e7490 (5.15:1)
   Dark  -> Background: #0f2933 | Border: #1d5d73 | Text: #67e8f9 (10.3:1)

🟡 SCHEDULED / PENDING / WARNING
   Light -> Background: #fef3c7 | Border: #f59e0b | Text: #92400e (6.37:1)
   Dark  -> Background: #2e220b | Border: #855812 | Text: #fcd34d (10.4:1)

🔴 ISSUE / CRITICAL / DAMAGED / REJECTED
   Light -> Background: #fdecec | Border: #fca5a5 | Text: #9f1239 (6.60:1)
   Dark  -> Background: #33161b | Border: #8c2d3c | Text: #fda4af (8.10:1)
```

---

### 2.3 Token Resmi Dark Mode (`html[data-susuno-theme=dark]` & Flutter Dark `ColorScheme`)

Tema gelap aktif via atribut `html[data-susuno-theme="dark"]` di Web dan `ThemeMode.dark` di Mobile. Semua stylesheet dan komponen wajib menggunakan CSS Custom Properties / `Theme.of(context).colorScheme` berikut (dilarang meng-hardcode `#ffffff` atau `#191d17` di JSX/Dart):

| Token CSS Variable | Light Value | Dark Value (`[data-susuno-theme=dark]`) | Flutter Dark Value | Kegunaan |
| :--- | :--- | :--- | :--- | :--- |
| `--susuno-bg-canvas` | `#f8f9f5` | `#0b0e0c` | `Color(0xff111610)` | Latar halaman utama |
| `--susuno-bg-surface` | `#ffffff` | `#141a16` | `Color(0xff192017)` | Kartu, modal, drawer, topbar |
| `--susuno-bg-elevated` | `#f8fafc` | `#1e2721` | `Color(0xff222b1f)` | Header tabel, input, hover baris |
| `--susuno-bg-subtle` | `#f1f5f9` | `#27332b` | `Color(0xff2a3426)` | Chip netral, pill sekunder |
| `--susuno-ink` | `#191d17` | `#f1f5f1` | `Color(0xffeef3eb)` | Teks utama (**16.04:1** di `#141a16`) |
| `--susuno-muted` | `#596153` | `#b5c2b8` | `Color(0xffa6b29f)` | Teks sekunder & label (**9.56:1** di `#141a16`) |
| `--susuno-border` | `#dfe4d9` | `#627869` | `Color(0xff33402f)` | Border kartu, input, pemisah (**3.71:1** di `#141a16`) |
| `--susuno-primary-fill` | `#286b5c` | `#2e7d6b` | `Color(0xff2e7d6b)` | Tombol primer berteks putih (**4.8:1+**) |
| `--susuno-primary-ink` | `#255d4f` | `#7cd9c2` | `Color(0xff7cd9c2)` | Teks link & aksen teks (**9.1:1** di `#192017`) |
| `--susuno-accent` | `#449e8a` | `#5ec2ab` | `Color(0xff5ec2ab)` | Border fokus, ikon, ring grafis |
| `--susuno-soft-mint` | `#bcf0ba` | `#1f4534` | `Color(0xff213d26)` | Sorotan aktif menu & kartu info |

---

## 3. Tipografi (Typography System)

SUSUNO menggunakan keluarga font **Inter** untuk keterbacaan optimal pada teks angka, kode SKU, dan label status.

### 3.1 Skala Ukuran Font (Web Hierarchy)

| Level | Size | Weight | Line Height | Penggunaan |
| :--- | :--- | :--- | :--- | :--- |
| **Display H1** | `44px` / `2.75rem` | `800` (ExtraBold) | `1.2` (letter-spacing: -1.1px) | Judul halaman utama (*Dashboard, Inbound, Inventory*) |
| **Page Title H2** | `24px` - `28px` | `700` (Bold) | `1.3` | Judul sub-halaman & modal heading |
| **Section Title** | `20px` | `700` (Bold) | `1.3` (letter-spacing: -0.3px) | Judul kartu dashboard & tabel |
| **Card / Subhead** | `15px` - `16px` | `600` / `700` | `1.4` | Header pengiriman, nama supplier |
| **Body Standard** | `13px` - `14px` | `400` / `500` | `1.5` | Paragraf penjelasan, isi sel tabel |
| **Caption / Meta** | `11px` - `12px` | `400` / `500` | `1.4` | Subtext, waktu kedatangan, label PO |
| **Micro Tag** | `10px` | `700` (Bold) | `1.2` (uppercase) | Status pills, badge peran |
| **Monospace / SKU** | `12px` - `13px` | `600` | - | Barcode kemasan, SKU produk, Rak koordinat |

### 3.2 Tipografi Mobile (Flutter)

Mobile App SUSUNO Redesign menggunakan keluarga font **Plus Jakarta Sans** (*assets/fonts/*) untuk keterbacaan ergonomis optimal di lingkungan gudang:
- **Font Family**: `Plus Jakarta Sans` (Weights: `Regular 400`, `Medium 500`, `SemiBold 600`, `Bold 700`, `ExtraBold 800`).
- **AppBar Title**: `18px` - `20px`, Bold, White (`#ffffff`).
- **Telemetry Metric Value**: `22px` - `26px`, ExtraBold (`#0f172a`).
- **Section Heading**: `13px` - `14px`, Bold (`#14532d` / `#1e293b`).
- **Body & Card Text**: `11px` - `12px`, Regular/Medium (`#334155`).
- **Tags & Barcode Badges**: `9.5px` - `10.5px`, SemiBold (`║▌║ SKU-001`).

---

## 4. Layout, Spacing & Grid System

### 4.1 Layout Web Manager Workspace

- **Sidebar Kiri**:
  - Lebar: `224px` (Collapsed: `72px`).
  - Background: `linear-gradient(180deg, #286b5c, #2e5b32)` (lulus WCAG AA untuk teks sidebar `#ffffff` >= 6.2:1).
  - Item Menu: Tinggi minimum `58px`, padding `12px 24px`, indikator aktif `border-left: 6px solid #bcf0ba`.
- **Top Navigation Bar**:
  - Tinggi: `64px`.
  - Komponen: Search global (lebar maks `578px`, shortcut kbd `Ctrl+K`), tombol notifikasi ber-badge dot `#8a5a5b`, profil avatar bulat `44px`.
- **Main Content Area**:
  - Margin kiri: `224px` (`72px` saat sidebar collapsed).
  - Padding: `25px 28px 18px 30px`.
  - Grid Dashboard: `grid-template-columns: minmax(0, 1.83fr) minmax(0, 1fr)`.
  - Gap antar kartu: `14px` - `20px`.

### 4.2 Spacing Scale (8pt Grid)

| Spacing Token | Pixels | Penggunaan |
| :--- | :--- | :--- |
| `space-1` | `4px` | Padding mikro badge, gap ikon kecil |
| `space-2` | `8px` | Gap antar tombol, margin input caption |
| `space-3` | `12px` | Padding dalam tombol, gap baris tabel |
| `space-4` | `16px` | Padding kartu standar, gap kolom |
| `space-5` | `20px` | Margin antar section, padding modal |
| `space-6` | `24px` | Padding layout besar, margin judul |
| `space-8` | `32px` | Margin pemisah antar modul |

---

### 4.3 Skala Z-Index Global Resmi

Seluruh lapisan mengambang Web wajib mengikuti skala tetap berikut (dilarang menggunakan angka arbitrer seperti `2147483647` atau `99999`):

| Tier | Token CSS | Nilai `z-index` | Komponen |
| :--- | :--- | ---: | :--- |
| **Base Sticky** | `--z-topbar` | `100` | `.dashboard-topbar`, header editor layout |
| **Popover / Menu** | `--z-dropdown` | `200` | Dropdown notifikasi, profil, menu aksi baris tabel, popover jam |
| **Mobile Nav** | `--z-mobile-nav` | `300` / `310` | `.dashboard-backdrop` (`300`), `.dashboard-sidebar` mobile drawer (`310`) |
| **Floating Assistant** | `--z-chatbot` | `400` | `AIChatbotWidget` launcher & jendela chat (selalu di bawah drawer & modal) |
| **Side Drawer** | `--z-drawer` | `500` | Audit detail sidebar, `AddRackDrawer`, `LayersDrawer`, `SlotConfigDrawer`, `LocationDirectoryDrawer`, `ManageAssetsDrawer` |
| **Modal Dialog** | `--z-modal` | `600` | Seluruh modal konfirmasi, edit staf/produk/PO, `LocationInspectorModal`, `RackElevationModal`, `ConflictDialog` |
| **Lightbox / Nested** | `--z-lightbox` | `700` | Preview foto bukti kerusakan fullscreen, preview QR cepat, dialog konfirmasi bersarang |
| **Toast & Tooltip** | `--z-toast` | `800` | Banner toast notifikasi & tooltip hover sidebar |

---

## 5. Spesifikasi Komponen UI (Component Standards)

### 5.1 Tombol (Buttons)

1. **Tombol Primer (`.inbound-primary`)**:
   - Background: `#286b5c` (Hover: `#2e5b32`).
   - Border: `1px solid #2e5b32`.
   - Warna teks: `#ffffff` (Font-weight: `700`, rasio kontras **6.27:1**).
   - Border radius: `8px` - `10px`.
   - Padding: `10px 18px`.
   - Min height: `44px` pada kontrol aksi mobile/touch; fleksibel multi-bahasa (`white-space: normal; text-align: center; min-width: 0`).
   - Box-shadow: `0 2px 6px rgba(40, 107, 92, 0.25)`.

2. **Tombol Sekunder (`.inbound-secondary`)**:
   - Background: `var(--susuno-bg-surface)` (`#ffffff` / `#192017`).
   - Border: `1px solid var(--susuno-border)`.
   - Warna teks: `var(--susuno-ink)` (Font-weight: `600`).
   - Border radius: `8px`.

3. **Tombol Link (`.dashboard-link`)**:
   - Background: transparan, tanpa border.
   - Warna teks: `var(--susuno-primary-ink)` (`#255d4f` di light, `#7cd9c2` di dark; Hover: `underline`).
   - Font-size: `12px`.

---

### 5.2 Kartu & Panel (`.dashboard-card`)

- **Latar**: `#ffffff`.
- **Border**: `1px solid #dfe4d9`.
- **Border Radius**: `14px`.
- **Padding**: `16px 20px`.
- **Shadow**: `0 1px 3px rgba(0, 0, 0, 0.04)`.

---

### 5.3 Chip Barcode Fisik (`.barcode-badge-item`)

Elemen khusus untuk menampilkan hasil pemindaian staf dok lapangan:
- **Tampilan**: `║▌║ [KODE-BARCODE]`.
- **Background**: `#ffffff`.
- **Border**: `1px solid #bae6fd`.
- **Warna Teks**: `#0369a1` (Monospace, bold).
- **Border Radius**: `6px`.
- **Padding**: `3px 8px`.
- **Micro-shadow**: `0 1px 2px rgba(2, 132, 199, 0.08)`.

---

### 5.4 Banner Notifikasi & Alur Status

1. **Banner Menunggu Cek Staf (Read-Only Manager)**:
   - Gradasi: `linear-gradient(135deg, #f0fdf4 0%, #e0f2fe 100%)`.
   - Border: `1px solid #7dd3fc`.
   - Ikon: `⏳`.
   - Teks Utama: `#0369a1` (15.5px, bold).
   - Teks Pendukung: `#0f766e` (13px).

2. **Banner Review Laporan Staf Dok**:
   - Gradasi: `linear-gradient(135deg, #ecfeff 0%, #cffafe 100%)`.
   - Border: `1px solid #67e8f9`.
   - Ikon: `📱`.
   - Teks Utama: `#0e7490` (15.5px, bold).

---

### 5.5 Tabel Data Pergudangan

- **Header (`thead th`)**:
  - Background: `#f8fafc`.
  - Font: `11px`, font-weight `700`, uppercase, letter-spacing `0.5px`, color `#64748b`.
  - Border bawah: `1px solid #e2e8f0`.
- **Baris (`tbody tr`)**:
  - Padding: `12px 14px`.
  - Border bawah: `1px solid #f1f5f9`.
  - Hover: Background `#f8faf5`.
- **Kolom Kuantitas**:
  - Diterima (Accepted): Bold `#166534` (Dark: `#86efac`).
  - Cacat / Kurang: Bold `#9f1239` (Dark: `#fda4af`).

---

### 5.6 Aturan Overflow, Scroll Wrapper Tabel & Fleksibilitas 2 Bahasa (ID & EN)

- **Flex/Grid Safety**: Seluruh anak langsung flex/grid utama (`.dashboard-main`, `.dashboard-content`, kartu KPI, dan panel form) wajib memiliki `min-width: 0` agar konten tabel tidak mendorong layout melebar keluar viewport.
- **Scroll Wrapper Tabel**: Setiap `<table>` data wajib dibungkus kontainer `overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch;` (`.inventory-table-wrap` / `.ra-audit-table` / `.ra-report-table`). Dilarang membungkus tabel dengan `overflow: hidden`.
- **Fleksibilitas Teks 2 Bahasa**: Label tombol, status badge, dan tab tidak boleh memakai kombinasi `width` / `min-width` kaku + `white-space: nowrap` yang memotong terjemahan Bahasa Indonesia/Inggris. Gunakan padding horizontal proporsional, `max-width: 100%`, dan izinkan `white-space: normal` pada breakpoint `< 768px`.
- **Tap Target Minimum (Mobile & Touch)**: Seluruh kontrol interaktif (tombol tutup `x`, pagination, stepper `+/-`, ikon notifikasi, language switcher) wajib memiliki area sentuh minimum `44px x 44px`.

---

## 6. Standar Interaksi Antar Peran (UX Rule)

| Peran | Perangkat | Hak Akses Input Inbound | Tampilan UI |
| :--- | :--- | :--- | :--- |
| **Manager** | Web Browser Desktop | **Read-Only** pada tahap inspeksi. Tidak dapat mengubah angka hitungan fisik lapangan. Hanya menyetujui (**ACC**) laporan staf. | Dashboard lebar, status tracking dok, banner informatif, tabel read-only, tombol ACC. |
| **Staf Dok** | Mobile App / Scanner | **Input Penuh**: input kuantitas diterima & rusak, scan barcode fisik unit per unit, foto bukti, catatan kondisi segel. | Single-column home, kartu tugas inspeksi di paling atas, tombol scan kamera/barcode, sheet konfirmasi. |

---

## 7. Aksesibilitas & State Interaktif

- **Focus Ring**: `outline: 3px solid #dc2626; outline-offset: 3px;` pada semua elemen interaktif (`button, a, input, select, textarea, [tabindex]`) saat `:focus-visible`. Dilarang memakai `outline: none` tanpa pengganti kontras `>= 3:1`.
- **Rasio Kontras**: Semua teks memenuhi standar WCAG AA (`>= 4.5:1` teks normal, `>= 3.0:1` teks besar >= 18px dan batas komponen non-teks) di Light Mode maupun Dark Mode.
- **Empty States**: Menampilkan ilustrasi/ikon semantik beserta instruksi langkah selanjutnya, bukan halaman kosong.

---

*Dokumen ini dirawat sebagai standar acuan desain untuk pengembangan modul Web dan Mobile SUSUNO.*  
*Terkait: [`docs/routing.md`](file:///d:/Coding/Susuno/docs/routing.md) • [`docs/warehouse.md`](file:///d:/Coding/Susuno/docs/warehouse.md)*

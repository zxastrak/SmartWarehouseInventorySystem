# Rencana Teknis: Menampilkan Item per Level & Nomor Rak di Map Mobile

> **Status**: Draft Planning (Belum Dieksekusi)  
> **Fokus Modul**: Mobile Map (`warehouse_map_screen.dart`), Backend Inventory & Warehouse Layout

---

## 1. Analisis Masalah & Tujuan Perubahan

### Masalah Saat Ini
1. **Kanvas Map vs Struktur Level/Slot Rak**:
   - Skema database `warehouse-layout` (`backend/modules/warehouse-layout/database/migrations/001_create_warehouse_layout_tables.sql`) sudah mendukung hierarki penuh: `racks` → `rack_bays` → `rack_levels` → `storage_locations` (`location_code`, `bay_number`, `level_number`, `position_number`).
   - Namun snapshot layout (`GET /api/warehouse-layout/warehouses/:id/layout` di `layoutSnapshotController.js`) sengaja hanya mengembalikan daftar `racks` tanpa `storage_locations` agar payload ringan.
2. **Pencocokan Item Masih Exact Match per `rack_code`**:
   - Di `mobile/lib/screens/warehouse_map_screen.dart` (`_aggregateRackItems`), `StockItem.rack` (yang diisi dari `products.zone_location` di `warehouse_state.dart`) dicocokkan persis sama (`result.containsKey(code)`) dengan `rack_code` pada peta.
   - Jika produk disimpan dengan kode slot detail (mengandung bay/level/nomor posisi), rak di peta tidak terbaca memiliki stok.
3. **Relasi Produk & Tampilan Detail Level/Nomor**:
   - `backend/models/productModel.js` masih terhubung ke tabel `locations` lama (`products.location_id`), belum teragregasi berdasarkan `storage_locations` per rak/level/posisi.
   - `_showRackItemsModal` di `warehouse_map_screen.dart` hanya menampilkan daftar datar produk per rak tanpa pemilahan **Bay / Level / Nomor Posisi**.

### Tujuan
- Menjaga kanvas peta 2D tetap ringan (hanya merender denah rak & dok + ringkasan total unit per rak).
- Menampilkan detail isi rak secara *on-demand* saat rak di-tap: terkelompok berdasarkan **Level** dan **Nomor Posisi (`position_number` / `location_code`)**.
- Menyediakan data seed minimal agar alur Map Mobile → Level → Nomor Slot → Item dapat langsung diuji.

---

## 2. Daftar File Target & Alasannya

| Layer | File Target | Alasan Perubahan |
|---|---|---|
| **Backend (Warehouse Layout)** | `backend/modules/warehouse-layout/services/locationDirectoryService.js` | Menambah fungsi ringkasan stok per rak (`rack_id` / `rack_code`) dan daftar slot + item per rak (dikelompokkan bay, level, nomor posisi) yang menggabungkan `storage_locations` dengan `products`. |
| **Backend (Warehouse Layout)** | `backend/modules/warehouse-layout/controllers/locationDirectoryController.js` | Handler endpoint API ringkasan isi rak untuk peta dan endpoint detail slot-item per rak. |
| **Backend (Warehouse Layout)** | `backend/modules/warehouse-layout/routes/layoutRoutes.js` | Mendaftarkan rute baru (mis. `GET /warehouses/:id/racks/occupancy` dan `GET /racks/:id/inventory`). |
| **Backend (Produk/Putaway)** | `backend/models/productModel.js` | Menyelaraskan `updateLocation` / pencarian lokasi agar mengenali `storage_locations.location_code` selain tabel `locations` lama. |
| **Backend (Seed Uji Coba)** | `backend/modules/warehouse-layout/scripts/` *(skrip seed baru khusus dev/uji coba)* | Menyediakan data minimal: 1 warehouse, zona, lorong, beberapa rak dengan bay/level/posisi, serta beberapa produk uji yang tertaut ke `location_code` slot. |
| **Mobile (API & State)** | `mobile/lib/core/api_config.dart` | Menambah konstanta URL endpoint occupancy rak dan detail slot-item per rak. |
| **Mobile (API & State)** | `mobile/lib/services/api_service.dart` | Menambah method fetch ringkasan stok per rak dan fetch detail level/posisi/item saat rak dipilih. |
| **Mobile (API & State)** | `mobile/lib/state/warehouse_state.dart` | Menyimpan cache ringan ringkasan stok per rak (`rackOccupancy`) serta helper sinkronisasi dengan daftar `StockItem`. |
| **Mobile (UI Map)** | `mobile/lib/screens/warehouse_map_screen.dart` | Mengagregasi badge stok pada node rak dari `rackOccupancy` / pencocokan slot, serta memperbarui `_showRackItemsModal` (dan preview Place Sheet) untuk menampilkan filter **Level** & daftar **Nomor Posisi + Item**. |

---

## 3. Tahapan Langkah Teknis (Step-by-Step Execution Plan)

### Tahap 1: Backend — Endpoint Agregasi & Detail Rack-Level-Item
1. **Endpoint Ringkasan Okupansi Rak** (`GET /api/warehouse-layout/warehouses/:id/racks/occupancy`):
   - Query `racks` aktif pada gudang target, gabungkan dengan `storage_locations` dan `products` (cocokkan `products.zone_location = storage_locations.location_code` atau `products.location_id` / prefix rak) untuk menghitung `total_slots`, `occupied_slots`, `total_skus`, dan `total_units` per `rack_id` & `rack_code`.
   - Output ringan sehingga tidak membebani load awal Map Mobile.
2. **Endpoint Detail Slot & Item per Rak** (`GET /api/warehouse-layout/racks/:id/inventory`):
   - Ambil `rack_bays` dan `rack_levels` aktif untuk `rackId`, serta semua `storage_locations` milik rak tersebut.
   - Left-join ke `products` (berdasarkan `location_code`) agar setiap slot memuat metadata `bay_number`, `level_number`, `position_number`, `location_code`, `manual_status`, serta array/data produk (`product_id`, `sku`, `name`, `stock_quantity`, `unit`).
3. **Penyelarasan `productModel.updateLocation`**:
   - Saat staf melakukan putaway ke `location_code` dari `storage_locations`, pastikan `zone_location` tersimpan persis sesuai `storage_locations.location_code` tanpa merusak kompatibilitas `locations` lama.

### Tahap 2: Seed Data Uji Coba (Dev Environment)
1. Buat skrip seed deterministik (dengan guard non-production) untuk mengisi data contoh kecil yang siap uji:
   - 1 Warehouse + 2 Zona + 2 Lorong + 4 Rak (`R1`–`R4`) beserta `rack_bays`, `rack_levels` (mis. Level 1–3), dan `storage_locations` (mis. 4 posisi per level).
   - 6–10 Produk contoh (`stock_quantity > 0`) dengan `zone_location` terisi ke `location_code` spesifik pada level dan nomor posisi berbeda (sisakan sebagian slot kosong untuk memverifikasi status kosong vs terisi).

### Tahap 3: Mobile — Integrasi API & Cache Ringkas
1. Tambahkan URL endpoint baru di `mobile/lib/core/api_config.dart`.
2. Tambahkan method `getWarehouseRackOccupancy(token, warehouseId)` dan `getRackInventoryDetail(token, rackId)` di `mobile/lib/services/api_service.dart`.
3. Di `mobile/lib/state/warehouse_state.dart`, muat `rackOccupancy` bersamaan dengan `refreshWarehouseLayout()` agar peta langsung memiliki hitungan unit per rak.

### Tahap 4: Mobile — UI Map & Inspector per Level/Nomor
1. **Kanvas & Place Sheet (`warehouse_map_screen.dart`)**:
   - Perbarui `_aggregateRackItems` agar membaca data dari `rackOccupancy` (fallback ke pencocokan prefix `rack_code` di `s.items` bila offline) sehingga jumlah unit di Place Sheet dan List View akurat.
2. **Modal Detail Rak (`_showRackItemsModal`)**:
   - Saat modal dibuka untuk suatu rak, panggil `getRackInventoryDetail(rackId)` (dengan loading state singkat & fallback dari `s.items` jika offline).
   - Tampilkan **Chip / Tab Level** (`Semua`, `Level 1`, `Level 2`, `Level 3`, ...) dan pengelompokan **Bay** bila rak memiliki > 1 bay.
   - Untuk setiap **Nomor Posisi (`P01`, `P02`, ...)** tampilkan:
     - Kode slot (`location_code`), nomor posisi, dan status (`TERISI` / `KOSONG` / `BLOCKED`).
     - Nama item, SKU, dan jumlah unit jika terisi.
   - Tambahkan aksi cepat pada slot (mis. **Arahkan / Scan ke Slot Ini** untuk mempermudah putaway/picking).

---

## 4. Metode Verifikasi & Pengujian

1. **Verifikasi Backend**:
   - Jalankan skrip seed uji coba pada database development dan pastikan tidak ada error constraint.
   - Uji endpoint baru (`GET /api/warehouse-layout/warehouses/:id/racks/occupancy` dan `GET /api/warehouse-layout/racks/:id/inventory`) serta pastikan response memuat hierarki `bay` → `level` → `position_number` → `item` sesuai data DB.
   - Jalankan test suite `backend/modules/warehouse-layout/test/run_all_tests.js` untuk memastikan tidak ada regresi pada modul layout.
2. **Verifikasi Mobile**:
   - Jalankan `flutter analyze` pada folder `mobile/` untuk memastikan bebas error/warning tipe data.
   - Uji visual & interaksi di app mobile:
     - Buka Map → pastikan badge/status jumlah unit tiap rak muncul sesuai total item di semua level rak tersebut.
     - Tap salah satu rak → buka **Stok (n)** → verifikasi daftar level, nomor posisi, item terisi, dan slot kosong tampil sesuai data backend.
     - Uji pencarian SKU/rak dan skenario putaway ke `location_code` tertentu lalu refresh map untuk memastikan item muncul di level & nomor yang benar.

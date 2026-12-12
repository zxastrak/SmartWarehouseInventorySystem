# SUSUNO Development & Agent Rules (`AGENTS.md`)

> **Aturan Wajib Agen AI untuk Proyek SUSUNO (Smart Warehouse Inventory System)**  
> File ini mengatur perilaku dan prosedur kerja wajib sebelum melakukan koding, desain antarmuka, maupun audit sistem.  
> *Dokumentasi Resmi Tim*: Terhubung langsung dengan [`docs/development-rules.md`](file:///d:/Coding/Susuno/docs/development-rules.md).

---

## 1. Aturan Wajib Sebelum Desain, Koding & Modifikasi (Planning & Docs Check)

> **GOLDEN RULE: STOP & PLAN FIRST!**  
> **DILARANG KERAS LANGSUNG MERUBAH, MEMODIFIKASI, ATAU MENULIS KODE TANPA MEMBUAT & MEMAPARKAN PLANNING TERLEBIH DAHULU KEPADA PENGGUNA.**

Setiap kali pengguna meminta untuk mendesain antarmuka, menambahkan fitur, memperbaiki bug, atau melakukan modifikasi apa pun:
1. **Wajib Planning Terlebih Dahulu Sebelum Merubah Kode**:
   - Paparkan rencana kerja (*planning*) yang jelas, terstruktur, bertahap, dan terukur dalam chat.
   - Rencana (*plan*) wajib mencakup:
     1. Analisis masalah & tujuan perubahan.
     2. Daftar file target yang akan disentuh beserta alasannya.
     3. Rincian tahapan langkah teknis (Step-by-step Execution Plan).
     4. Metode verifikasi & pengujian hasil kerja.
   - **Tunggu atau persilakan pengguna mengevaluasi rencana tersebut sebelum mulai mengubah file kode.**
   - **Pengecualian Perubahan Minor**: Untuk perubahan minor yang tidak mengganti banyak logika backend (seperti menghapus elemen/teks UI simpel atau penyesuaian CSS kecil), agen AI **dapat langsung mengeksekusi tanpa perlu menunggu persetujuan terlebih dahulu**.
2. **Wajib Membaca Rute Terlebih Dahulu**:
   - Baca [`docs/routes.md`](file:///d:/Coding/Susuno/docs/routes.md) dan [`docs/routing.md`](file:///d:/Coding/Susuno/docs/routing.md).
   - Pastikan rute, komponen yang sudah ada, serta keterkaitan antar modul (Backend, Web, Mobile) dipahami agar tidak menulis kode yang mubazir (*redundant*) atau merusak alur navigasi yang sudah berjalan.
3. **Wajib Membaca Dokumen Desain Terlebih Dahulu**:
   - Baca [`docs/design.md`](file:///d:/Coding/Susuno/docs/design.md) (atau `docs/style-design.md`).
   - Terapkan standar visual SUSUNO (*Modern Industrial Forest & Clean Ergonomic Warehouse*):
     - **Palet Warna**: Olive Primary (`#5c732b`), Deep Forest (`#3e5510`), Ink Charcoal (`#191d17`), Slate Muted (`#737b6c`), Canvas (`#f8f9f5`).
     - **Status Semantik**: Success/Mint (`#f0fdf4`), Inspecting/Cyan (`#ecfeff`), Scheduled/Amber (`#fef3c7`), Issue/Rose (`#fdecec`).
     - **Komponen**: `.inbound-primary`, `.inbound-secondary`, chip barcode `.barcode-badge-item` (`║▌║ SKU-001`), kartu `.dashboard-card` (radius 14px), banner `.banner-waiting-staff` & `.banner-review-staff`.

---

## 2. Aturan Perintah Audit (Audit Trigger Rule)

Apabila pengguna memberikan perintah **"audit"**:
1. **Akses / Login ke Modul Audit**:
   - Segera arahkan/login ke modul **Audit Trail / Audit Log** (pada Web: `/audit-trail`, pada Backend: API `/api/audit-logs`).
2. **Patuhi Panduan [`docs/audit.md`](file:///d:/Coding/Susuno/docs/audit.md)**:
   - Gunakan peta rute di [`docs/routes.md`](file:///d:/Coding/Susuno/docs/routes.md) untuk menelusuri file yang diaudit.
   - Hanya buka file yang relevan dengan fitur yang diaudit, jangan memindai seluruh repo secara acak.
   - Format laporan temuan: `file:line` -> issue -> fix.
   - Jangan mengubah kode secara langsung selama audit; laporkan temuan terlebih dahulu kepada pengguna.

---

## 3. Aturan Alur Handover Inbound & Outbound (Role & Permission)

1. **Manager (Web — 100% Read-Only Review & 1x ACC)**:
   - Menandai kedatangan armada di dok (`Mark as Arrived`).
   - Pada tahap kerja staf lapangan: **100% Read-Only** (tidak ada form input kuantitas, tidak ada upload berkas, tidak ada dropdown tambah/hapus barang).
   - Pada tahap review: Manager membaca hasil hitungan aktual, barcode hasil scan, foto bukti (jika ada), serta alokasi slot rak dari staf Mobile, mencentang verifikasi, lalu memberikan persetujuan (**1x ACC**).
2. **Staf Lapangan Inbound (Mobile — Docking → Putaway → 1x Ajukan)**:
   - **Tahap 1 — Docking (Inspeksi di Dok)**: Saat status `Arrived`, staf memeriksa fisik barang, memindai barcode SKU/unit, menginput kuantitas diterima/rusak (+ foto bukti jika ada masalah).
   - **Tahap 2 — Putaway (Penataan Slot Rak)**: Staf memindai QR slot rak tujuan dan membagi kuantitas barang yang diterima ke slot-slot rak hingga total alokasi sama persis dengan total diterima (tanpa scan barcode produk ulang), lalu mengirim laporan lengkap ke Manager untuk 1x ACC.
3. **Staf Lapangan Outbound (Mobile — Picking → Dispatching → 1x Ajukan)**:
   - **Tahap 1 — Picking (Pengambilan dari Slot Rak)**: Staf menuju slot rak asal (dengan validasi FIFO bila batch terdeteksi), memindai barcode unit dan QR slot asal, serta mengonfirmasi jumlah yang diambil dari tiap slot hingga sesuai jumlah dipenuhi.
   - **Tahap 2 — Dispatching (Staging di Dok Muat)**: Staf memverifikasi ringkasan muatan di dok (+ foto bukti/segel bila ada kendala), lalu mengirim laporan lengkap ke Manager untuk 1x ACC & Dispatch.

---

## 4. Aturan Komunikasi & Rencana Perubahan (Singkat, Padat & Tidak Berbelit)

> **ATURAN KOMUNIKASI AGEN AI:**  
> **DILARANG BERBELIT-BELIT KETIKA MENYURUH / MENGAJUKAN PERUBAHAN.**

1. **Perubahan Non-Teknis (Nama, Label Teks, Judul, dsb.)**:
   - Cukup jelaskan secara singkat, padat, dan langsung to-the-point.
   - Jangan memberikan pengantar atau narasi teori yang berlebihan.
2. **Perubahan Teknis**:
   - Fokus langsung pada: (1) Masalah & Tujuan ringkas, (2) File target, (3) Poin langkah teknis to-the-point, (4) Verifikasi singkat.
3. **Penjelasan Akar Masalah (Khusus Error/Bug)**:
   - Setiap kali pengguna meminta perubahan karena adanya **error/bug**, wajib menyertakan alasan singkat mengapa hal tersebut bisa terjadi.
   - Jika permintaan hanya berupa penambahan file atau fitur baru (bukan error), penjelasan akar masalah tidak diperlukan.
4. **Notifikasi Selesai Coding**:
   - Setiap kali selesai melakukan perubahan/coding dan verifikasi, jalankan `[System.Media.SystemSounds]::Asterisk.Play()` di PowerShell sebagai notifikasi suara.

---

## 5. Aturan Khusus Modul Warehouse Layout (Pengecualian Planning & Proteksi Hapus)

> **ATURAN KHUSUS WAREHOUSE LAYOUT:**
1. **Tanpa Perlu Meminta Persetujuan Berulang**:
   - Untuk pengerjaan dan modifikasi pada modul **Warehouse Layout**, agen AI **tidak perlu meminta persetujuan ulang / konfirmasi rencana** di setiap giliran (dapat langsung mengeksekusi instruksi pengguna).
2. **Dilarang Menghapus Tanpa Perintah**:
   - **DILARANG KERAS MENGHAPUS KODE, ELEMEN, FITUR, ATAU FILE APAPUN** pada modul Warehouse Layout tanpa perintah eksplisit dari pengguna.

---

## 6. Perintah Khusus "skillai" (Multi-Skill Master Activation)

> **TRIGGER:** Ketika pengguna mengetik `"skillai"` atau `"/skillai"`:  
> **SEMUA SKILL BERIKUT WAJIB DIAKTIFKAN SECARA SIMULTAN:**  
> 1. **Caveman Mode**: Jawaban super ringkas, tanpa basa-basi pembuka/penutup, langsung solusi & substansi teknis.  
> 2. **Ponytail Mode**: Prinsip *Lazy Senior Dev* — perubahan kode seminimal mungkin (*minimal diff*), no overengineering, no unneeded dependencies, YAGNI.  
> 3. **Anti-Slop Mode**: Standar visual desainer asli — no generic AI styling, hierarki rapi, kontras WCAG, mobile tap targets >= 44px, microcopy natural.  
> *Mode ini tetap aktif hingga pengguna mengetik `"stop skillai"`, `"normal mode"`, atau mereset sesi.*

---

*Aturan ini mengikat dan wajib dipatuhi oleh setiap sesi agen AI saat berinteraksi dalam repositori ini.*

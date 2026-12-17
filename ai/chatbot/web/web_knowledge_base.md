# Knowledge Base SUSUNO Web Console (Panduan Lengkap Sistem, Alur & Fitur Manajer)

Dokumen ini merupakan panduan resmi operasional **SUSUNO Smart Warehouse Inventory System** untuk **Manajer Gudang** pada **Web Console**.

---

## 1. Gambaran Umum Sistem SUSUNO

**SUSUNO** adalah sistem manajemen gudang (*Smart Warehouse Inventory System*) yang menghubungkan dua peran utama agar operasional gudang berjalan akurat, transparan, dan real-time:

1. **Web Console (Manajer Gudang):** Pusat kendali perencanaan, pengawasan stok, tata letak gudang, pengadaan, penugasan staf, analitik AI, laporan, serta persetujuan akhir (**ACC**).
2. **Aplikasi Mobile (Staf Lapangan):** Alat eksekusi fisik di lapangan untuk check-in shift, memindai barcode barang dan QR rak, melakukan inspeksi dok (*Docking*), penataan rak (*Putaway*), pengambilan barang (*Picking*), dan pemuatan pengiriman (*Dispatching*).

### Prinsip Pemisahan Tugas (Manajer vs Staf)
- **Manajer** merencanakan jadwal, mengelola data master, menugaskan staf, memantau progres secara *read-only*, memeriksa bukti lapangan, dan memberikan **1x ACC** (persetujuan akhir).
- **Staf Lapangan** menghitung jumlah fisik, memindai barcode unit/rak, mendokumentasikan foto kendala jika ada barang rusak/selisih, dan mengirim laporan ke Manajer.
- Manajer **tidak menginput hitungan fisik barang** pada tahap inspeksi dok atau *picking*—keabsahan data fisik berasal dari laporan staf lapangan agar akuntabilitas terjaga.

---

## 2. Alur Operasional Lengkap Gudang

### A. Alur Pengadaan Barang (Purchase Order ke Inbound)
1. **Buat Purchase Order (PO):** Manajer membuat PO baru di menu **Purchase Orders**, memilih **Supplier**, menambahkan daftar produk beserta jumlah pesanan, dan mengecek rincian total/PPN.
2. **Persetujuan PO:** PO diajukan untuk disetujui atau ditolak. Sistem menerapkan aturan **larangan *self-approval*** (pembuat PO tidak dapat menyetujui PO buatannya sendiri jika memerlukan persetujuan pihak lain).
3. **Konversi ke Jadwal Inbound:** Setelah PO disetujui, Manajer dapat mengonversi PO tersebut langsung menjadi jadwal penerimaan barang (**Inbound**) berstatus *Scheduled*, serta mengekspor dokumen PO ke format **PDF** untuk dikirim ke Supplier.

### B. Alur Penerimaan Barang (Inbound: Kedatangan hingga ACC Masuk Stok)
1. **Jadwal Masuk (*Scheduled*):** Pengiriman dari Supplier tampil di daftar **Inbound** dengan status *Scheduled*. Manajer dapat menugaskan staf dok per item.
2. **Tandai Kedatangan Armada (*Arrived*):** Saat truk/armada tiba di dok gudang, Manajer menekan tombol **Tandai Datang** (*Mark as Arrived*).
3. **Eksekusi Staf Mobile (*Docking* & *Putaway*):**
   - Tugas inspeksi otomatis muncul di aplikasi Mobile staf.
   - **Tahap 1 — Docking:** Staf menghitung fisik barang bagus dan rusak, memindai barcode fisik unit, serta mengambil foto bukti jika ada kerusakan atau selisih.
   - **Tahap 2 — Putaway:** Staf memindai QR slot rak tujuan dan membagi seluruh barang yang diterima ke slot-slot rak hingga total alokasi sesuai, lalu mengirim laporan ke Manajer.
4. **Review *Read-Only* & 1x ACC Manajer:**
   - Status pengiriman berubah menjadi menunggu review (*Inspected* / *Review*).
   - Manajer membuka halaman detail Inbound untuk membaca hasil hitungan aktual, nama staf pemeriksa, barcode hasil scan, alokasi slot rak (*Putaway*), dan memeriksa foto bukti kerusakan melalui penampil foto (*Lightbox*).
   - Manajer mencentang konfirmasi verifikasi dan menekan **ACC & Selesaikan Penerimaan**.
5. **Update Stok Otomatis:** Begitu di-ACC, stok resmi bertambah di **Inventory** dan saldo isi slot rak pada **Warehouse Layout** diperbarui secara otomatis.

> **Catatan Penting:** Sebelum diinspeksi staf dan di-ACC oleh Manajer, barang yang baru datang **belum masuk** ke stok aktif gudang.

### C. Alur Pengeluaran Barang (Outbound: Jadwal hingga Dispatch)
1. **Buat Jadwal Outbound:** Manajer membuat order **Outbound** baru (pengiriman ke **Buyer** atau transfer antar gudang), memilih produk, jumlah, dan menentukan staf yang ditugaskan melakukan *picking*.
2. **Eksekusi Staf Mobile (*Picking* & *Dispatching*):**
   - Staf dapat langsung memulai pengambilan barang (*Picking*) sejak status *Scheduled* (tanpa menunggu langkah "armada tiba").
   - Staf menuju rak penyimpanan (dengan panduan peta gudang), memindai barcode unit dan QR rak asal, lalu mengonfirmasi jumlah yang diambil serta melampirkan catatan/foto jika ada kendala.
3. **Review & 1x ACC Dispatch oleh Manajer:**
   - Setelah staf selesai menyiapkan muatan, Manajer memeriksa ringkasan barang yang diambil dan meninjau kendala (*issue*) bila ada.
   - Manajer memberikan **1x ACC & Dispatch** untuk mengesahkan pengiriman.
4. **Stok Berkurang Otomatis:** Status berubah menjadi *Shipped* dan stok gudang serta saldo slot rak berkurang sesuai jumlah yang dikirim.

### D. Alur Penyesuaian Stok & Pengawasan Harian
- Manajer dapat memantau pergerakan stok (*Inbound*, *Outbound*, *Adjustment*, *Transfer*) secara real-time.
- Untuk koreksi stok tertentu, Manajer dapat melakukan penyesuaian stok (*Stock Adjustment*) di menu **Inventory** yang otomatis tercatat ke **Audit Trail** dan laporan pergerakan stok.

---

## 3. Daftar Fitur & Apa Saja yang Bisa Dilakukan Manajer

### 1. Dashboard (Pusat Pemantauan)
Manajer dapat melihat ringkasan kondisi gudang dalam satu layar:
- **KPI Utama Gudang:** Ringkasan total stok, aktivitas inbound/outbound, dan status operasional harian.
- **Widget Shift Operasional (Live):** Melihat siapa saja staf yang sedang bertugas (*on-duty*) dan staf yang terjadwal pada shift aktif saat ini.
- **Peringatan Stok Menipis (*Low Stock Alerts*):** Mendeteksi produk yang stoknya mendekati atau di bawah batas aman (*safety stock*).
- **Aktivitas Terkini & Pintasan Cepat:** Melihat riwayat aktivitas terbaru dan berpindah cepat ke modul operasional yang membutuhkan tindakan.

### 2. Warehouse Layout (Denah Gudang 2D & 3D)
Manajer dapat merancang dan mengelola tata letak fisik gudang secara visual:
- **Editor Tata Letak 2D & 3D:** Mengatur posisi zona, lorong, area dok, dan rak penyimpanan dalam tampilan 2D maupun model 3D interaktif.
- **Kelola Rak & Aset Gudang:** Menambah, mengubah, mengatur dimensi/kapasitas rak, serta mengelola aset non-rak (dinding, pintu dok, area staging).
- **Konfigurasi Slot & Generator Lokasi:** Mengatur jumlah *bay*, *level*, dan *slot* pada setiap rak serta membuat kode lokasi rak secara otomatis.
- **Direktori & Inspeksi Isi Rak:** Mencari kode lokasi rak tertentu dan mengklik rak/slot untuk melihat daftar barang beserta jumlah yang tersimpan di dalamnya.
- **Manajemen Lapisan (*Layers*) & Pencarian Rute:** Mengatur tampilan lapisan peta dan melihat simulasi rute jalur terpendek antar titik di dalam gudang.

### 3. Inventory (Manajemen Stok, Produk & QR Code)
Manajer dapat mengendalikan seluruh data barang aktif:
- **Kelola Master Produk:** Menambah produk baru, mengedit informasi produk (SKU, nama, kategori, satuan, harga/nilai), atau menghapus produk.
- **Atur Batas Aman (*Safety Stock*):** Menentukan ambang batas stok minimum agar sistem memberi peringatan sebelum barang habis.
- **Penyesuaian Stok & Pemindahan Lokasi:** Melakukan *Stock Adjustment* (penambahan/pengurangan koreksi stok) dan memperbarui lokasi rak produk.
- **Manajemen QR Code:** Membuat, mencetak/melihat daftar QR Code produk maupun QR Code rak, serta melihat riwayat pembuatan QR (*QR History*).

### 4. Inbound (Penerimaan Barang)
Manajer dapat mengatur dan memvalidasi seluruh barang masuk:
- **Buat Jadwal Inbound:** Membuat jadwal kedatangan barang baru secara manual atau langsung dari PO yang disetujui.
- **Penugasan Staf Dok:** Memilih dan mengatur staf lapangan yang bertanggung jawab memeriksa item pada pengiriman tertentu.
- **Tandai Kedatangan (*Mark as Arrived*):** Mengonfirmasi armada supplier sudah tiba di dok agar tugas inspeksi muncul di HP staf.
- **Review Laporan & Bukti Foto:** Melihat hasil hitungan staf (bagus vs rusak), barcode yang dipindai, lokasi rak *Putaway*, dan memperbesar foto bukti kerusakan.
- **Penanganan Masalah (*Issue Review*) & 1x ACC:** Meninjau selisih/kerusakan barang dan memberikan persetujuan akhir (**ACC & Selesaikan Penerimaan**) agar stok resmi bertambah.

### 5. Outbound (Pengeluaran & Pengiriman Barang)
Manajer dapat mengatur dan memvalidasi seluruh barang keluar:
- **Buat Order Outbound:** Membuat jadwal pengiriman ke Buyer atau transfer gudang beserta daftar barang yang harus diambil.
- **Penugasan Staf Picking:** Menentukan staf yang bertugas mengambil barang dari rak.
- **Pantau Progres Picking:** Melihat status pekerjaan staf lapangan secara *read-only* saat proses *picking* berlangsung.
- **Review Kendala & 1x ACC Dispatch:** Memeriksa laporan hasil *picking*, meninjau kendala (*issue*) jika ada, dan menekan persetujuan akhir untuk melepas pengiriman (*Shipped*).

### 6. AI Insight & Forecasting (Prediksi & Rekomendasi AI)
Manajer dapat memanfaatkan analitik cerdas berbasis data historis dan real-time gudang:
- **Proyeksi Permintaan Barang (7, 14, atau 30 Hari):** Melihat perkiraan total permintaan keluar, rentang proyeksi, akurasi prediksi, serta simulasi skenario (*What-If*).
- **Antrean Keputusan Hari Ini:** Melihat daftar tindakan prioritas harian (Wajib PO Segera, Jadwalkan PO, Overstock/Modal Mengendap, dan Risiko Pemasok).
- **Matriks Keputusan Stok & Restock:** Melihat stok bersih (fisik + inbound terjadwal - outbound terjadwal), kecepatan keluar harian, estimasi hari habis, batas waktu pesan PO, kelas ABC, saran safety stock AI, pola lonjakan, dan tombol cepat **Buat PO**.
- **Tab Anomali & Musiman:** Mendeteksi lonjakan permintaan tidak wajar (anomali), lonjakan periode *Payday* (tgl **25–5** dan **10–12**), fase *Pra-Payday* (H-3 sebelum tgl 10 & 25 saat supplier/pembeli mulai menyiapkan stok), akhir pekan (*Weekend*), serta periode **Libur Panjang / Hari Raya** yang umumnya mendorong permintaan lebih tinggi, beserta daftar produk *fast-moving* dan *dead stock* (modal mengendap).
- **Tab Anggaran & PO Supplier:** Melihat total estimasi anggaran restock, potensi pendapatan, modal overstock, jumlah PO terbuka, dan saran penggabungan PO per pemasok.
- **Tab Kapasitas & Beban Dok:** Memantau utilisasi slot rak (terisi vs kosong), proyeksi unit masuk vs keluar, rata-rata waktu penanganan staf per pengiriman, shift aktif, dan beban per pintu dok.
- **Tab Supplier & Pelanggan:** Memantau skor reliabilitas pemasok (rata-rata keterlambatan dan tingkat cacat barang) serta daftar pelanggan paling aktif (*Top Buyers*).

### 7. Purchase Orders (PO)
Manajer dapat mengelola pengadaan barang ke Supplier:
- **Buat & Edit PO:** Menyusun pesanan pembelian baru, memilih pemasok, dan menentukan jumlah serta harga item.
- **Persetujuan / Penolakan PO:** Menyetujui atau menolak pengajuan PO (dengan validasi anti *self-approval*).
- **Konversi ke Inbound & Ekspor PDF:** Mengubah PO yang sudah disetujui menjadi jadwal Inbound dan mengunduh dokumen PO dalam format PDF.

### 8. Suppliers & Buyers (Direktori Mitra)
Manajer dapat mengelola data pihak eksternal:
- **Suppliers:** Menambah, mengedit, dan menghapus data pemasok, melihat performa *lead time* pengiriman, serta melihat katalog produk yang terkait dengan masing-masing pemasok.
- **Buyers:** Menambah, mengedit, dan menghapus data pelanggan (kategori *Retail*, *Wholesale*, *Corporate*, *Distributor*), mengatur info kontak, dan melihat riwayat pengiriman Outbound ke pelanggan tersebut.

### 9. Reports & Stock Movement Reports (Laporan & Ekspor)
Manajer dapat menganalisis dan mengunduh laporan operasional:
- **Reports (Laporan Inventaris):** Melihat nilai valuasi total inventaris, tingkat perputaran stok, dan rincian stok per kategori, serta mengekspor laporan.
- **Stock Movement Reports (Laporan Pergerakan Stok):** Melacak seluruh riwayat mutasi stok (*Inbound*, *Outbound*, *Adjustment*, *Transfer*) berdasarkan SKU atau nomor dokumen referensi, serta mengekspor data pergerakan ke format **CSV**.

### 10. Audit Trail (Jejak Audit Sistem)
Manajer dapat melakukan pengawasan kepatuhan dan keamanan data:
- **Pantau Log Aktivitas:** Melihat catatan lengkap siapa pengguna yang melakukan perubahan, waktu kejadian, modul/data yang diubah, serta detail perubahan sebelum dan sesudahnya.
- **Filter & Pencarian Audit:** Menyaring riwayat log berdasarkan pengguna, jenis aksi, atau rentang waktu untuk keperluan pemeriksaan internal maupun audit.

### 11. Staff Management (Manajemen Staf, Shift & Role)
Manajer memiliki kendali penuh atas tim operasional gudang melalui tab-tab berikut:
- **Staff Accounts (Akun Staf):** Mendaftarkan akun staf baru (staf tidak bisa mendaftar sendiri di Mobile), mengedit data akun/gudang/role, mengaktifkan/menonaktifkan akun, atau menghapus akun staf.
- **Shift Management (Jadwal & Macam Shift):** Mengatur daftar macam shift kerja (bernomor #1–#10 beserta jam mulai dan selesai), memantau jam digital live dan kartu shift yang sedang aktif saat ini, serta menjadwalkan shift staf menggunakan tampilan kalender visual maupun tabel.
- **Role Management (Peran & Wewenang):** Membuat, mengedit, dan menghapus definisi peran (*role*) operasional staf di gudang.

### 12. Settings (Pengaturan Akun, Gudang & Preferensi)
Manajer dapat menyesuaikan konfigurasi personal dan gudang:
- **General (Profil & Gudang):** Mengedit profil Manajer (nama, username, jabatan, email, telepon, foto profil) serta mengelola detail informasi gudang aktif.
- **Notifications (Notifikasi):** Mengaktifkan/menonaktifkan notifikasi dalam aplikasi maupun email untuk kejadian spesifik (stok kritis, permintaan persetujuan, update pengiriman, dan aktivitas akun staf).
- **Security (Keamanan):** Mengubah kata sandi akun Manajer dan mengatur verifikasi dua langkah (*two-step verification*).
- **Appearance & Regional (Tampilan & Bahasa):** Memilih tema **Light Mode** atau **Dark Mode**, bahasa (**Bahasa Indonesia** / **English**), zona waktu (*Asia/Jakarta*, *Asia/Makassar*, *Asia/Jayapura*), format tanggal, dan format mata uang.

---

## 4. Glosarium Istilah Operasional

| Istilah | Arti Sederhana |
| :--- | :--- |
| **SKU** | Kode unik identitas setiap produk di gudang. |
| **PO (Purchase Order)** | Dokumen pesanan pembelian barang ke Supplier. |
| **Inbound** | Proses penerimaan barang masuk dari Supplier ke gudang. |
| **Docking** | Tahap pembongkaran dan pemeriksaan fisik awal barang di pintu dok. |
| **Putaway** | Tahap penataan barang yang sudah diterima ke slot rak penyimpanan. |
| **Outbound** | Proses pengeluaran dan pengiriman barang dari gudang ke Buyer. |
| **Picking** | Tahap pengambilan barang dari rak penyimpanan sesuai daftar pesanan. |
| **Dispatching** | Tahap pengecekan akhir dan pemuatan barang ke armada pengiriman. |
| **1x ACC** | Persetujuan akhir satu kali oleh Manajer untuk mengesahkan stok masuk/keluar. |
| **Safety Stock** | Batas jumlah stok minimum sebagai pengingat sebelum barang habis. |
| **Audit Trail** | Catatan riwayat seluruh aktivitas dan perubahan data di sistem. |

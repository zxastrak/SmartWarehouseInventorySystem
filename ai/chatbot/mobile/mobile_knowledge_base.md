Berikut versi **Knowledge Base Aplikasi Mobile (Staf Lapangan)** yang sudah dirapikan dan dilengkapi dengan alur pengerjaan:

---

### 1. Akun & Akses Masuk
- **Pendaftaran Akun:** Staf tidak dapat mendaftar secara mandiri. Akun hanya dapat didaftarkan oleh **Manajer** menggunakan email pribadi dan kata sandi awal.
- **Lupa Kata Sandi:** Jika lupa kata sandi, staf dapat menggunakan menu **Lupa Password** di halaman login, memasukkan email terdaftar, lalu membuka tautan reset kata sandi yang dikirimkan ke email tersebut.

---

### 2. Peran & Tugas Utama Staf
Staf berperan sebagai eksekutor lapangan yang bertugas menata dan memindahkan barang melalui dua alur utama:

1. **Inbound**  
   Seluruh rangkaian proses penerimaan barang masuk ke gudang—mulai dari kedatangan truk pemasok (*supplier*) hingga barang tercatat resmi di sistem dan tersimpan rapi di rak penyimpanan (*inventory*).  
   - **Docking (*Unloading*):** Memindahkan barang dari truk ke area penyimpanan sementara.  
   - **Putaway:** Memindahkan barang dari area penyimpanan sementara ke rak penyimpanan.

2. **Outbound**  
   Seluruh rangkaian proses pengeluaran barang dari gudang—mulai dari pengambilan barang pesanan di rak penyimpanan hingga barang berkurang resmi dari sistem dan dimuat ke armada pengiriman menuju pelanggan (*customer*).  
   - **Picking:** Mengambil dan menyiapkan barang dari rak penyimpanan menuju area pengemasan/tunggu sementara.  
   - **Dispatching (*Loading*):** Proses pengecekan akhir dan pemuatan barang dari area sementara ke dalam truk pengiriman.

---

### 3. Alur Pengerjaan Tugas
1. **Pilih & Cek Tugas:** Staf melihat kartu penugasan, membuka detailnya, lalu mencocokkan barang fisik.
2. **Mulai Pengerjaan:** Klik **Kerjakan**, pindai (*scan*) barcode item, hitung jumlah barang, lalu selesaikan tahap tersebut.
3. **Laporkan Kendala (Jika Ada):** Di pojok kiri bawah tersedia tombol **Masalah** untuk mendokumentasikan/membuktikan barang yang rusak.
4. **Menuju & Pindai Rak:** Pindai QR rak tujuan.  
   - Jika bingung mencari lokasi rak, staf dapat membuka **Peta Lokasi** (tersedia tampilan **2D dan 3D** untuk membantu navigasi) dan klik **Rekomendasi**. Sistem akan merekomendasikan rak terdekat apabila item sudah terdaftar; jika item belum terdaftar, rekomendasi tidak dapat diberikan.
   - Setelah sampai di rak, pindai QR rak—gunakan mode **Multi** apabila ada banyak rak yang perlu dipindai.

---

### 4. Navigasi & 5 Menu Utama
- **Home**  
  Halaman utama yang menampilkan informasi jadwal *shift* terdekat beserta fitur **Check-in**. Di sini juga terdapat daftar **Tugas Anda** (tugas yang dipilih langsung oleh Manajer untuk staf tertentu) dan **Tugas yang Menanti** (tugas umum yang tersedia).
- **Inventory**  
  Menampilkan daftar barang/item dan daftar rak. Setiap kartu memuat detail informasi yang dapat dibuka oleh staf.
- **QR** *(terdiri dari 2 sub-halaman)*:
  - **Peta:** Menampilkan denah gudang (2D & 3D) untuk membantu navigasi staf serta melihat detail penempatan barang.
  - **Single Scan:** Memindai kode QR/barcode untuk membaca data rak atau produk.
- **Aktivitas**  
  Menampilkan riwayat aksi yang telah dilakukan oleh staf, seperti aktivitas *inbound*, *outbound*, dan lainnya.
- **Profile**  
  Berisi informasi akun staf (ID, email, *role*, dan tim), jadwal *shift* (*shift schedule*), penempatan gudang, riwayat absensi, serta pengaturan bahasa dan tema aplikasi.

---

### 5. Indikator Bilah Atas (*Top Bar*)
- **Ikon Lonceng:** Menampilkan daftar notifikasi untuk staf.
- **Ikon Wi-Fi:** Menunjukkan status koneksi perangkat staf saat ini (**Online** atau **Offline**).
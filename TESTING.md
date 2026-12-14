# Dokumentasi Pengujian Aplikasi SUSUNO

Dokumen ini berisi daftar skenario pengujian fungsional untuk aplikasi mobile **SUSUNO (Smart Warehouse Inventory System)** dan fitur **AI SOP Assistant**.

## 1. Pengujian Aplikasi Mobile (Staf Gudang)

| No | Modul / Halaman | Skenario Pengujian | Hasil yang Diharapkan | Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Login | Masuk menggunakan akun staf valid (`staf@gmail.com`) | Berhasil autentikasi dan diarahkan ke Halaman Tugas | Pass |
| 2 | Login | Masuk menggunakan email atau kata sandi yang salah | Sistem menolak akses dan menampilkan pesan error | Pass |
| 3 | Halaman Tugas | Memeriksa informasi staf, jadwal shift, Aksi Cepat, dan Tugas Hari Ini | Seluruh ringkasan tugas dan pintasan fitur tampil sesuai data | Pass |
| 4 | Stok & Rak | Mencari barang lewat kolom pencarian (*search bar*) | Daftar barang tersaring sesuai nama barang atau kode SKU | Pass |
| 5 | Stok & Rak | Memfilter barang berdasarkan kondisi stok | Daftar barang hanya menampilkan kategori kondisi yang dipilih | Pass |
| 6 | Stok & Rak | Membuka Detail Barang dan menekan tombol tindakan lanjutan | Panel detail muncul dan tombol aksi mengarahkan ke Scanner | Pass |
| 7 | Scanner | Memilih mode pemindaian (*Single Scan, Putaway, Dispatching, Audit*) | Kamera aktif dengan panduan mode yang sesuai | Pass |
| 8 | Aktivitas | Melihat log transaksi stok dan riwayat audit barang | Daftar histori transaksi dan audit tampil secara kronologis | Pass |

## 2. Pengujian Fitur AI SOP Assistant

| No | Skenario Pengujian | Contoh Input / Aksi | Hasil yang Diharapkan | Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Pertanyaan sesuai SOP | *"Apa perbedaan Putaway dan Dispatching?"* | AI menjawab akurat berdasarkan dokumen SOP gudang | Pass |
| 2 | Pertanyaan lanjutan (*Follow-up*) | *"Bagaimana langkah-langkahnya di aplikasi?"* | AI memahami konteks percakapan sebelumnya | Pass |
| 3 | Pertanyaan di luar cakupan SOP | Menanyakan topik di luar operasional gudang | AI menolak secara sopan dan mengarahkan ke prosedur SOP | Pass |
| 4 | Validasi input & reset | Mengirim pesan kosong atau menekan tombol reset chat | Input kosong dicegah; reset membersihkan riwayat chat | Pass |
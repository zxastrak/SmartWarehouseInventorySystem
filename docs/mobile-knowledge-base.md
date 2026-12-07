# Knowledge Base Aplikasi Mobile SUSUNO (Panduan Staf Gudang)

Dokumen ini berisi panduan alur kerja harian dan penjelasan istilah pergudangan pada aplikasi **SUSUNO Mobile** untuk staf lapangan.

---

## 1. Istilah Teknis Pergudangan

| Istilah | Penjelasan Sederhana |
| :--- | :--- |
| **SKU (Stock Keeping Unit)** | Kode unik untuk mengidentifikasi setiap jenis produk di gudang (contoh: `BRSMY3`). |
| **PO (Purchase Order)** | Dokumen pesanan pembelian barang dari perusahaan ke Supplier. |
| **Inbound** | Proses penerimaan barang yang baru datang dari Supplier ke gudang. |
| **Dok (Dock)** | Area pintu bongkar/muat barang di gudang (tempat armada/truk berhenti). |
| **Inspeksi (Inspection)** | Proses pengecekan fisik barang yang baru datang oleh staf (menghitung jumlah asli, cek barang rusak, dan scan barcode). |
| **ACC Manager** | Persetujuan akhir oleh Manajer setelah memeriksa laporan inspeksi staf. Barang baru resmi masuk ke stok inventaris setelah di-ACC. |
| **Putaway** | Proses memindahkan barang yang sudah diterima di Dok ke lokasi **Rak / Slot** penyimpanan di dalam gudang. |
| **Rak & Slot (Kompartemen)** | Lokasi penyimpanan fisik barang di gudang (misalnya `A-01`). Satu slot yang sudah terisi barang dihitung penuh. |
| **Outbound / Dispatch** | Proses pengeluaran dan pengiriman barang dari gudang menuju pembeli (**Buyer**). |
| **Stok Fisik vs Sistem** | Jumlah barang nyata yang ada di rak dibandingkan dengan angka yang tercatat di aplikasi. |
| **Selisih / Rusak (Damaged/Mismatch)** | Kondisi ketika jumlah barang yang datang tidak sesuai pesanan atau ada unit yang cacat/rusak saat diterima. |

---

## 2. Alur Kerja Staf di Aplikasi Mobile

### A. Penerimaan Barang (Inbound & Inspeksi)
1. **Armada Tiba**: Manajer menandai pengiriman berstatus **Arrived** di sistem Web.
2. **Tugas Muncul di Mobile**: Tugas inspeksi otomatis muncul di halaman utama (**Shift Hub / Home**) staf.
3. **Buka Detail Tugas**: Ketuk tugas untuk melihat daftar barang (**Rincian Produk**). Ketuk nama barang jika ingin melihat detail SKU, target jumlah, dan catatan.
4. **Hitung & Pindai Barcode**:
   - Buka **Scanner**, pindai barcode fisik barang (mode *Single Scan* atau *Multi Scan* per unit).
   - Masukkan jumlah barang **Diterima (Bagus)** dan **Rusak** sesuai kondisi fisik nyata.
5. **Kirim Laporan**: Simpan hasil inspeksi. Laporan otomatis terkirim ke Manajer untuk diperiksa dan di-**ACC**.

> **Catatan Penting**: Sebelum diinspeksi staf dan di-ACC Manajer, barang **belum masuk** ke daftar stok inventaris aktif.

---

### B. Penataan Barang ke Rak (Putaway)
1. Setelah barang diterima/siap ditata, pilih tugas **Putaway**.
2. **Langkah 1 — Pindai Rak**: Pindai QR/barcode rak tujuan tempat barang akan disimpan (atau gunakan peta gudang untuk melihat lokasi rak).
3. **Langkah 2 — Pindai Barang**: Pindai barcode barang yang akan dimasukkan ke rak tersebut. Kamera tetap berada di bagian atas layar, sedangkan info rak dan produk bisa digulir (*scroll*) di bawahnya.
4. **Langkah 3 — Konfirmasi**: Pastikan jumlah dan lokasi rak sudah benar, lalu tekan **Konfirmasi Putaway & Simpan**.

---

### C. Pengeluaran Barang (Outbound / Dispatch)
1. Pilih tugas **Outbound** yang dijadwalkan untuk pengiriman ke Buyer.
2. Ambil barang dari rak yang tertera sesuai jumlah pesanan.
3. Pindai barcode barang melalui **Scanner** untuk memastikan SKU sesuai.
4. Tekan **Konfirmasi Dispatch & Simpan** setelah barang siap dikirim.

---

### D. Tips Penggunaan Scanner
- **Kamera di Atas**: Area kamera selalu berada di bagian atas layar agar staf mudah membidik barcode sambil menggulir informasi produk di bawahnya.
- **Manual Kode**: Jika barcode rusak atau tidak terbaca kamera, gunakan tombol **Manual Kode** untuk mengetikkan kode SKU secara manual.
- **Flash**: Aktifkan tombol **Flash** di pojok kanan atas kamera jika kondisi gudang redup.

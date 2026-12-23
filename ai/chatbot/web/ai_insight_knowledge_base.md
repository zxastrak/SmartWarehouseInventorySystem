# Knowledge Base AI Insight & Pengambilan Keputusan Gudang (SUSUNO Web)

Panduan ini membantu Manajer Gudang memahami setiap angka, rumus, grafik, status, dan langkah tindak lanjut di halaman AI Insight SUSUNO. Seluruh angka live per produk, anggaran, kapasitas, dan pemasok dibaca dari data aplikasi terbaru melalui tool forecast.

---

### Pengertian Halaman AI Insight dan Mode Mesin Prediksi (TimesFM 2.5 vs Statistik)
Halaman AI Insight di Web Console menyajikan proyeksi permintaan keluar, prioritas restock, estimasi anggaran pengadaan, deteksi anomali, kapasitas rak, beban dok, serta performa pemasok dan pelanggan.

Sistem menggunakan dua mode prediksi:
1. Mode TimesFM 2.5 Aktif: menggunakan model time-series zero-shot Google Research (`google/timesfm-2.5-200m-pytorch`) yang membaca riwayat barang keluar harian dan menghasilkan proyeksi harian beserta rentang keyakinan P10 sampai P90.
2. Mode Analisis Statistik (Fallback): aktif otomatis bila layanan TimesFM sedang tidak tersedia. Sistem menghitung rata-rata harian historis lalu menyesuaikannya dengan pola kalender akhir pekan, periode Payday, Pra-Payday, dan libur panjang.

Manajer dapat mengatur rentang prediksi (horizon) untuk 7 hari (1 minggu), 14 hari (2 minggu), atau 30 hari (1 bulan), serta riwayat pembanding (lookback) 14 hari, 30 hari, atau 90 hari.

---

### Cara Membaca Grafik Proyeksi Permintaan dan Rentang Keyakinan (P10-P90)
Grafik Proyeksi Permintaan menampilkan dua kurva utama yang dipisahkan garis vertikal "Hari Ini":
1. Garis hijau solid (Aktual Historis): jumlah unit barang keluar aktual harian dari transaksi keluar pada periode lookback yang dipilih.
2. Garis biru putus-putus (Prediksi AI): perkiraan jumlah unit keluar per hari pada horizon ke depan (7, 14, atau 30 hari).
3. Area biru transparan (Rentang Keyakinan P10-P90): batas bawah skenario konservatif (persentil 10) hingga batas atas skenario lonjakan (persentil 90). Semakin sempit pita P10-P90, semakin stabil pola permintaan produk dan semakin tinggi skor keyakinannya.

Manajer dapat memfilter grafik untuk "Semua Produk (Agregat)" atau memilih satu SKU spesifik, serta mengarahkan kursor ke titik tanggal untuk melihat penanda Payday, Pra-Payday, Libur Panjang, dan Weekend.

---

### Simulasi Skenario Lonjakan (What-If +25%, +50%, +100%)
Fitur What-If di halaman AI Insight memungkinkan manajer menguji dampak lonjakan permintaan (Normal, +25%, +50%, atau +100%) sebelum menjalankan promo, menghadapi musim puncak, atau menerima order besar.

Saat skenario What-If diubah di halaman AI Insight:
- Laju keluar harian simulasi dikalikan faktor skenario.
- Estimasi hari habis, saran safety stock, jumlah saran PO, estimasi modal restock, potensi omzet, Antrean Keputusan, dan PO Gabungan per Supplier ikut diperbarui secara otomatis.
- Catatan untuk chatbot: data live dari tool forecast memakai skenario Normal (100%). Jika manajer ingin menguji skenario +25%, +50%, atau +100%, arahkan manajer menekan tombol simulasi di halaman AI Insight.

---

### Stok Bersih (Net Stock), Estimasi Hari Habis, dan Batas Waktu PO (Order By Date)
AI Insight tidak menilai keamanan stok dari stok fisik semata, melainkan memakai Stok Bersih (Net Stock):
- Rumus Stok Bersih: Stok Fisik Saat Ini + Inbound Terjadwal (belum diterima) - Outbound Terjadwal (sudah dipesan).
- Kegunaan: mencegah pemesanan ganda saat barang sedang dalam perjalanan dan mencegah stok terlihat aman padahal sudah dialokasikan untuk pengiriman keluar.

Parameter keputusan restock per SKU:
- Estimasi Hari Habis: perkiraan berapa hari Stok Bersih bertahan berdasarkan kecepatan keluar harian.
- Lead Time Supplier: lama waktu pengiriman pemasok (menggunakan data lead time pemasok, atau default 3 hari bila belum diisi).
- Batas Waktu Pesan (Order By Date): tanggal paling lambat PO harus dibuat, dihitung dari Estimasi Hari Habis dikurangi Lead Time Supplier agar barang tiba sebelum stok menyentuh nol.
- Saran Safety Stock AI: batas aman dinamis yang membandingkan safety stock statis produk dengan kebutuhan selama (Lead Time + 5 hari buffer). Nilai yang lebih besar yang dijadikan acuan.
- Target Stok dan Kuantitas Saran PO: dihitung dari kebutuhan selama horizon prediksi ditambah kebutuhan selama lead time, lalu dibandingkan dengan Stok Bersih saat ini.

---

### Arti Status Kesehatan Stok (Wajib PO, Segera PO, Overstock, Aman) dan Antrean Keputusan
Setiap SKU di Matriks Keputusan dikelompokkan ke dalam empat status:
1. Wajib PO (Critical): Stok Bersih sudah berada di bawah atau sama dengan reorder level, ATAU estimasi hari habis kurang dari atau sama dengan (Lead Time + 2 hari). Tindakan: buat PO hari ini agar tidak terjadi kekosongan stok.
2. Segera PO (Reorder Soon): belum kritis, tetapi ada rekomendasi order dan estimasi hari habis berada dalam rentang (Horizon + Lead Time). Tindakan: jadwalkan pembuatan PO sebelum tanggal Order By Date, idealnya digabung dengan SKU lain dari supplier yang sama.
3. Overstock: bukan status perlu PO, estimasi stok bertahan lebih dari 45 hari, dan Stok Bersih melampaui 1,4 kali Target Stok. Tindakan: tunda pembuatan PO baru, evaluasi diskon atau dorong penjualan, dan periksa ruang rak yang terpakai.
4. Aman (Healthy): stok berada di rentang sehat untuk horizon yang dipilih dan belum perlu tindakan pengadaan mendesak.

Antrean Keputusan Hari Ini merangkum tindakan prioritas tertinggi secara berurutan: SKU Wajib PO Segera, SKU Jadwalkan PO, SKU Overstock dengan modal mengendap terbesar, serta Pemasok berisiko (skor reliabilitas di bawah 85).

---

### Klasifikasi Produk ABC (Kelas A, Kelas B, Kelas C)
Klasifikasi ABC mengelompokkan produk berdasarkan kontribusi nilai perputaran keluar dalam 90 hari terakhir (total unit keluar dikalikan harga jual atau harga pokok):
- Kelas A: produk prioritas utama penyumbang sekitar 78% pertama dari total nilai perputaran gudang. Keterlambatan restock pada Kelas A berdampak paling besar ke omzet, sehingga harus didahulukan saat anggaran terbatas.
- Kelas B: produk kontribusi menengah (kumulatif 78% hingga 95%). Dipantau rutin sesuai jadwal PO.
- Kelas C: produk bernilai perputaran kecil (5% sisanya). Hindari menumpuk stok berlebih agar modal dan slot rak tidak tersedot.

---

### Anomali Lonjakan Transaksi (Z-Score) dan Pola Musiman (Payday, Pra-Payday, Weekend, Libur Panjang)
Tab Anomali & Musiman membantu manajer membedakan kenaikan permintaan wajar akibat kalender dengan lonjakan mendadak yang perlu diselidiki.

1. Deteksi Anomali (Z-Score):
   - Sistem memeriksa 14 hari terakhir pada produk yang minimal memiliki 7 hari transaksi keluar aktif.
   - Suatu hari ditandai sebagai anomali bila Z-Score mencapai 1,9 sigma atau lebih dan volume keluar hari itu melebihi 1,4 kali rata-rata normalnya.
   - Tindakan manajer: cek apakah lonjakan berasal dari promo, repeat order besar dari satu buyer, atau koreksi stok (adjustment/transfer) agar tidak salah membaca tren permanen.

2. Pola Kalender Resmi SUSUNO:
   - Periode Payday: tanggal 25 sampai 5 (gelombang gajian akhir/awal bulan) dan tanggal 10 sampai 12 (gelombang gajian tanggal 10). Produk ditampilkan di daftar lonjakan Payday jika rata-rata keluar saat Payday naik minimal 15% dibanding hari reguler.
   - Fase Pra-Payday: H-3 sebelum Payday, yaitu tanggal 7 sampai 9 dan tanggal 22 sampai 24. Lonjakan pada tanggal ini wajar karena pembeli atau toko mitra mulai menyetok sebelum hari gajian.
   - Akhir Pekan (Weekend): Sabtu dan Minggu. Produk masuk daftar lonjakan Weekend jika permintaan akhir pekan naik minimal 15% dibanding hari kerja.
   - Libur Panjang dan Hari Raya: mencakup hari libur nasional tetap (Tahun Baru, Hari Buruh, Hari Pancasila, HUT RI, Natal) serta rentang Natal (24-27 Desember) dan Tahun Baru (30 Desember-2 Januari).
   - Catatan penting: hari raya bergerak (seperti Ramadan, Idul Fitri, Idul Adha, Imlek, Nyepi, Waisak) belum tercatat otomatis di kalender sistem, sehingga manajer disarankan mengaktifkan simulasi What-If atau menyiapkan PO lebih awal menjelang hari raya tersebut.

---

### Anggaran Pengadaan, Modal Mengendap Overstock, dan PO Gabungan per Supplier
Tab Anggaran & PO Supplier membantu manajer merencanakan arus kas pengadaan:
- Estimasi Modal Restock: total perkiraan biaya beli (kuantitas saran PO dikalikan harga pokok / cost price) untuk seluruh SKU yang perlu dipesan pada horizon aktif.
- Potensi Omzet Penjualan: estimasi nilai jual dari unit yang direkomendasikan untuk di-restock (kuantitas saran PO dikalikan harga jual).
- Modal Mengendap Overstock: estimasi nilai uang (harga pokok) dari kelebihan unit yang melebihi kebutuhan 45 hari.
- PO Aktif Berjalan: jumlah dan total nilai PO yang masih berstatus pending atau approved.
- PO Gabungan per Supplier: mengelompokkan semua SKU yang perlu dipesan berdasarkan pemasoknya. Manajer dapat klik tombol Buat PO (N Item) untuk langsung membuat satu PO gabungan guna menghemat biaya kirim dan administrasi.

---

### Kapasitas Rak, Utilitas Slot, dan Beban Kerja Dok serta Shift
Tab Kapasitas & Beban Dok memantau kesiapan ruang fisik dan tim lapangan:
- Utilitas Slot Rak: persentase perbandingan slot penyimpanan yang sedang berisi stok dibanding total slot aktif di denah Warehouse Layout, disertai jumlah slot kosong yang tersedia.
- Arus Unit Terjadwal (Masuk vs Keluar): perbandingan total unit Inbound terjadwal melawan Outbound terjadwal untuk melihat apakah gudang akan mengalami penambahan atau pengurangan isi dalam waktu dekat.
- Rata-rata Durasi Inspeksi Staf: rata-rata waktu pengerjaan (dalam menit) dari staf mulai bekerja hingga selesai inspeksi pada pengiriman Inbound dan Outbound.
- Beban per Pintu Dok & Shift Aktif: rincian jumlah pengiriman dan total unit yang mengantre di tiap pintu dok (misalnya DOK-01) dibanding jumlah jadwal shift staf hari ini. Jika satu dok menumpuk dan jumlah shift sedikit, manajer dapat memindahkan jadwal dok atau menambah penugasan staf.

---

### Reliabilitas Pemasok (Supplier), Top Buyer, Fast-Moving, dan Dead Stock
Tab Supplier & Pelanggan menyajikan evaluasi mitra hulu dan hilir:
- Skor Reliabilitas Pemasok (skala 50 sampai 100): dimulai dari nilai 100, lalu dikurangi 5 poin untuk setiap hari keterlambatan rata-rata (selisih tanggal kedatangan aktual vs tanggal perkiraan PO) dan dikurangi 2 poin untuk setiap 1% tingkat kerusakan barang (defect rate).
- Pemasok dengan skor di bawah 85 otomatis masuk ke Antrean Keputusan sebagai Risiko Pemasok. Tindakan: tambah buffer waktu pesan PO lebih awal, evaluasi kualitas kemasan bersama pemasok, atau siapkan pemasok cadangan.
- Top Buyer (Pelanggan Teraktif): pelanggan dengan frekuensi order dan volume unit pengiriman Outbound tertinggi. Berguna untuk menjaga ketersediaan stok SKU favorit mereka.
- Produk Fast-Moving: 5 produk dengan kecepatan keluar harian tertinggi. Perlu dipantau ketat dan ditempatkan di rak yang mudah dijangkau staf picking.
- Dead Stock: produk yang masih memiliki stok fisik lebih dari 0 namun tidak memiliki transaksi keluar sama sekali selama periode pengamatan (default 90 hari), lengkap dengan estimasi modal yang tertahan. Tindakan: lakukan cuci gudang, bundling promo, atau cek apakah stok fisik sebenarnya rusak atau salah lokasi.

---

### Hal yang Harus Tetap Diverifikasi Manual oleh Manajer Sebelum ACC PO
AI Insight adalah alat bantu keputusan, bukan pengganti verifikasi akhir manajer. Sebelum menekan Buat PO atau menyetujui pengadaan, manajer perlu mengecek 5 hal berikut yang belum otomatis dihitung sistem:
1. PO berstatus Pending: pastikan belum ada PO pending untuk SKU yang sama, karena stok masuk di AI Insight baru menghitung jadwal Inbound aktif.
2. Minimum Order Quantity (MOQ) dan kelipatan karton/pack dari pemasok.
3. Tanggal kedaluwarsa (expired date) dan usia batch barang untuk produk pangan/sembako agar tidak menumpuk barang yang mendekati kedaluwarsa.
4. Kapasitas berat maksimal rak (kg) pada Warehouse Layout, karena utilitas rak di AI Insight baru mengukur jumlah slot terpakai, bukan bobot tonase.
5. Event eksternal seperti promo mendadak, kontrak buyer baru, atau hari raya bergerak (Ramadan/Lebaran) yang belum tercatat di data transaksi masa lalu.

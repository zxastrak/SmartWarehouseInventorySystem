# SUSUNO — Smart Warehouse Inventory System

**SUSUNO** adalah sistem manajemen inventaris dan operasional gudang terintegrasi yang menghubungkan konsol manajemen berbasis web, aplikasi mobile untuk staf gudang, serta asisten prosedur operasional berbasis **Google Gemini AI**.

## Fitur Utama

### Aplikasi Mobile (Staf Gudang)
* **Autentikasi & Jadwal Shift:** Login staf serta pemantauan status jadwal kerja harian.
* **Manajemen Tugas & Aksi Cepat:** Ringkasan tugas harian dan pintasan operasional (*Putaway, Dispatching, Single Scan, Rack Stock Audit*).
* **Pemantauan Stok & Rak:** Pencarian SKU/nama barang, filter kondisi stok, informasi kapasitas rak, serta detail informasi barang.
* **Floor Scanner:** Pemindaian barcode barang dan rak secara real-time untuk pencatatan stok masuk, keluar, maupun audit.
* **Riwayat Aktivitas:** Log transaksi stok (*inbound/outbound*) dan rekam jejak audit gudang.

### Web & AI SOP Assistant
* **AI Gemini-Based SOP Assistant:** Chatbot percakapan berbasis bahasa alami untuk menjawab pertanyaan staf terkait Standar Operasional Prosedur (SOP) gudang.
* **AI Insight & Warehouse Layout:** Rekomendasi pemantauan stok berbasis aturan dan perhitungan rute rak menggunakan algoritma pathfinding $A^*$.

## Teknologi yang Digunakan
* **Frontend Web & Mobile:** React / React Native
* **Backend:** Node.js & Express.js RESTful API
* **Database:** MySQL
* **AI Integration:** Google Gemini API

## Akun Demo Pengujian (Mobile Staf)
* **Email:** `staf@gmail.com`
* **Password:** `Susuno123!`
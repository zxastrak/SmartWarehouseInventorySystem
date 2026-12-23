# Panduan Deploy Backend SUSUNO ke NAT VPS Ubuntu

Panduan langkah demi langkah beserta syntax lengkap untuk men-deploy backend **SUSUNO** (Node.js + Express + MySQL) ke **NAT VPS Ubuntu (SumoPod)** dan menghubungkannya dengan frontend lokal (**Web** & **Mobile**).

---

## 1. Login ke VPS via SSH

Jalankan dari terminal/PowerShell di laptop:

```bash
ssh ubuntu@vps-jkt1.sumopod.my.id -p 20880
```

---

## 2. Update Sistem & Install Node.js 22, PM2, dan MySQL

Jalankan di terminal VPS:

```bash
# Update package Ubuntu
sudo apt update && sudo apt upgrade -y

# Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Install PM2 secara global untuk menjaga server tetap berjalan di background
sudo npm install -g pm2

# Install MySQL Server
sudo apt install -y mysql-server
```

---

## 3. Clone Repository & Pilih Branch

```bash
git clone https://github.com/zxastrak/SmartWarehouseInventorySystem.git
cd SmartWarehouseInventorySystem
git checkout feature/huda
git pull
```

---

## 4. Setup Database MySQL & Import Seeder Akun

```bash
# 1. Buat database
sudo mysql -e "CREATE DATABASE IF NOT EXISTS smart_warehouse_db;"

# 2. Import struktur tabel & seeder akun default (Manajer & Staf)
sudo mysql smart_warehouse_db < backend/database/susuno_clean_seed.sql

# 3. Tambahkan kolom username (dibutuhkan oleh backend/models/userModel.js)
sudo mysql -e "ALTER TABLE smart_warehouse_db.users ADD COLUMN username VARCHAR(100) NULL;"

# 4. Buat user MySQL khusus untuk backend (hindari tanda '!' di dalam double-quote bash)
sudo mysql -e "CREATE USER IF NOT EXISTS 'susuno'@'localhost' IDENTIFIED BY 'Susuno123'; GRANT ALL PRIVILEGES ON smart_warehouse_db.* TO 'susuno'@'localhost'; FLUSH PRIVILEGES;"

# 5. (Opsional) Verifikasi akun seeder sudah masuk
sudo mysql -e "SELECT id, name, email, role FROM smart_warehouse_db.users;"
```

### Akun Default Seeder (Password: `Susuno123!`)
| Role | Email | Password |
| :--- | :--- | :--- |
| `manager` | `manajer@gmail.com` | `Susuno123!` |
| `staf` | `staf@gmail.com` | `Susuno123!` |

---

## 5. Install Dependencies & Buat File `.env` Backend

Masuk ke folder `backend/` lalu buat file `.env`:

```bash
cd backend
npm install

cat << 'EOF' > .env
PORT=5000
DB_HOST=localhost
DB_USER=susuno
DB_PASSWORD=Susuno123
DB_NAME=smart_warehouse_db
DB_PORT=3306
JWT_SECRET=<ISI_JWT_SECRET>

EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=465
EMAIL_USER=<ISI_EMAIL_PENGIRIM>
EMAIL_PASS=<ISI_APP_PASSWORD_GMAIL>

GEMINI_API_KEY=<ISI_GEMINI_API_KEY>
EOF
```

---

## 6. Jalankan Backend dengan PM2

```bash
# Jalankan server.js dengan nama proses susuno-api
pm2 start server.js --name susuno-api

# Simpan daftar proses PM2 agar otomatis hidup kembali saat restart
pm2 save

# Cek log server (tekan Ctrl+C untuk keluar dari tampilan log)
pm2 logs susuno-api --lines 20
```

Pastikan pada output log muncul `Server jalan di http://localhost:5000` dan status PM2 bernilai **`online`**.

---

## 7. Buka Port di Dashboard NAT VPS (SumoPod)

1. Buka dashboard VPS SumoPod, lalu masuk ke tab **Ports**.
2. Klik **`+ Add Port`**, kemudian isi:
   - **Destination Port**: `5000`
   - **Protocol**: `TCP`
3. Sistem akan mengalokasikan **Assigned Port** secara otomatis (pada setup ini: `20881`).
4. Backend kini aktif dan dapat diakses dari internet melalui:
   `http://vps-jkt1.sumopod.my.id:20881`

---

## 8. Hubungkan Frontend ke Backend VPS

### A. Frontend Web (`web/`)

Buat file `web/.env` dengan isi:

```env
VITE_API_URL=http://vps-jkt1.sumopod.my.id:20881/api
```

Lalu jalankan di folder `web/`:

```bash
npm install
npm run dev
```

> **Catatan**: Jika `npm run dev` sudah berjalan sebelum `web/.env` dibuat atau diubah, hentikan proses dengan `Ctrl+C` lalu jalankan ulang `npm run dev`.

### B. Frontend Mobile (`mobile/`)

Build APK release yang mengarah ke API VPS:

```bash
cd mobile
flutter build apk --release --dart-define=BASE_URL=http://vps-jkt1.sumopod.my.id:20881/api
```

File APK hasil build tersimpan di:
`mobile/build/app/outputs/flutter-apk/app-release.apk`

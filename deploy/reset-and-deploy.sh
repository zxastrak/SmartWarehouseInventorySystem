#!/usr/bin/env bash
set -euo pipefail

# SUSUNO Full-Stack Reset & Deploy Script for Ubuntu VPS
# Usage (di VPS): bash deploy/reset-and-deploy.sh

APP_DIR="/home/ubuntu/SmartWarehouseInventorySystem"
cd "$APP_DIR"

echo "==> [1/6] Update source code..."
git pull

echo "==> [2/6] Reset database smart_warehouse_db dari nol..."
sudo mysql -e "DROP DATABASE IF EXISTS smart_warehouse_db; CREATE DATABASE smart_warehouse_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql smart_warehouse_db < "$APP_DIR/backend/database/susuno_clean_seed.sql"

# Ensure username column exists if not present in clean seed
HAS_USERNAME=$(sudo mysql -N -s -e "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='smart_warehouse_db' AND TABLE_NAME='users' AND COLUMN_NAME='username';")
if [ "$HAS_USERNAME" = "0" ]; then
  sudo mysql -e "ALTER TABLE smart_warehouse_db.users ADD COLUMN username VARCHAR(100) NULL;"
fi

echo "==> [3/6] Install dependencies backend & build web..."
cd "$APP_DIR/backend"
npm install --omit=dev

cd "$APP_DIR/web"
npm install
npm run build

echo "==> [4/6] Siapkan folder uploads & downloads..."
mkdir -p "$APP_DIR/backend/uploads"
mkdir -p "$APP_DIR/web/dist/downloads"

echo "==> [5/6] Pasang konfigurasi Nginx..."
sudo apt-get update -y
sudo apt-get install -y nginx
sudo cp "$APP_DIR/deploy/nginx-susuno.conf" /etc/nginx/sites-available/susuno
sudo ln -sf /etc/nginx/sites-available/susuno /etc/nginx/sites-enabled/susuno
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx

echo "==> [6/6] Restart backend via PM2..."
cd "$APP_DIR"
pm2 startOrRestart "$APP_DIR/deploy/ecosystem.config.cjs" --update-env
pm2 save

echo "SELESAI! Cek status:"
pm2 status
sudo mysql -e "SELECT id, name, email, role FROM smart_warehouse_db.users;"

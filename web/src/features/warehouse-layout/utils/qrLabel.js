/**
 * Utilitas Pembuatan & Pengunduhan QR Code untuk Rak & Slot Warehouse Layout.
 * Menggunakan package `qrcode` bawaan aplikasi serta mencetak stiker label siap tempel.
 */

import QRCode from 'qrcode';
import { recordQrEvent } from '../../../utils/qrHistory.js';

const qrDataUrlCache = new Map();

/**
 * Menghasilkan Data URL PNG QR Code dengan cache in-memory berdasarkan kode + ukuran.
 */
export async function getQrDataUrl(code, size = 180) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return '';

  const cacheKey = `${cleanCode}:${size}`;
  if (qrDataUrlCache.has(cacheKey)) {
    return qrDataUrlCache.get(cacheKey);
  }

  const dataUrl = await QRCode.toDataURL(cleanCode, {
    width: size,
    margin: 1,
    color: {
      dark: '#191d17',
      light: '#ffffff',
    },
    errorCorrectionLevel: 'H',
  });

  qrDataUrlCache.set(cacheKey, dataUrl);
  return dataUrl;
}

/**
 * Membangun stiker QR Code PNG lengkap dengan kode & subjudul, lalu mengunduhnya sebagai file .png.
 */
export async function downloadQrLabelPng({
  code,
  eyebrow = 'SUSUNO WAREHOUSE',
  sublabel = '',
  filename = '',
}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return false;

  const qrRawUrl = await getQrDataUrl(cleanCode, 340);
  if (!qrRawUrl) return false;

  const cardW = 440;
  const cardH = sublabel ? 530 : 500;
  const canvas = document.createElement('canvas');
  canvas.width = cardW;
  canvas.height = cardH;
  const ctx = canvas.getContext('2d');

  // Latar putih bersih & bingkai hijau SUSUNO
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cardW, cardH);

  ctx.strokeStyle = '#2e5b32';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(10, 10, cardW - 20, cardH - 20, 16);
  } else {
    ctx.rect(10, 10, cardW - 20, cardH - 20);
  }
  ctx.stroke();

  // Header strip tipis
  ctx.fillStyle = '#525c48';
  ctx.font = 'bold 14px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(eyebrow).toUpperCase(), cardW / 2, 42);

  // Gambar QR Code
  await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, (cardW - 320) / 2, 58, 320, 320);
      resolve();
    };
    img.onerror = reject;
    img.src = qrRawUrl;
  });

  // Pill Kode Monospace Tebal di bawah QR
  ctx.fillStyle = '#eef3e2';
  ctx.strokeStyle = '#2e5b32';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(36, 394, cardW - 72, 56, 10);
  } else {
    ctx.rect(36, 394, cardW - 72, 56);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#191d17';
  const fontSize = cleanCode.length > 18 ? 20 : cleanCode.length > 12 ? 24 : 28;
  ctx.font = `bold ${fontSize}px "Courier New", monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillText(cleanCode, cardW / 2, 422);

  if (sublabel) {
    ctx.fillStyle = '#525c48';
    ctx.font = '600 14px Inter, sans-serif';
    ctx.fillText(sublabel, cardW / 2, 482);
  }

  const finalUrl = canvas.toDataURL('image/png');
  const safeName = cleanCode.replace(/[^A-Z0-9_-]/g, '_');
  const link = document.createElement('a');
  link.href = finalUrl;
  link.download = filename || `QR-${safeName}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Catat riwayat unduhan ke backend secara non-blocking
  recordQrEvent({
    type: 'RACK',
    code: cleanCode,
    name: `${eyebrow} ${cleanCode}`,
    action: 'DOWNLOAD',
    details: { sublabel },
  }).catch(() => {});

  return true;
}

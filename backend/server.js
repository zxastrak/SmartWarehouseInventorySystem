const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('./config/db');
const initCategories = require('./config/initCategories');
const initMultiTenant = require('./config/initMultiTenant');
const { releaseExpiredShiftAssignments } = require('./utils/shiftAssignmentRelease');
initCategories().then(() => initMultiTenant()).catch(() => {});

const { apiLimiter } = require('./middlewares/rateLimiter');

const authRoute = require('./routes/authRoute');
const categoryRoute = require('./routes/categoryRoute');
const locationRoute = require('./routes/locationRoute');
const supplierRoute = require('./routes/supplierRoute');
const buyerRoute = require('./routes/buyerRoute');
const productRoute = require('./routes/productRoute');
const stockTransactionRoute = require('./routes/stockTransactionRoute');
const taskRoute = require('./routes/taskRoute');
const shiftRoute = require('./routes/shiftRoute');
const attendanceRoute = require('./routes/attendanceRoute');
const purchaseOrderRoute = require('./routes/purchaseOrderRoute');
const auditLogRoute = require('./routes/auditLogRoute');
const userRoute = require('./routes/userRoute');
const staffConfigRoute = require('./routes/staffConfigRoute');
const uploadRoute = require('./routes/uploadRoute');
const inboundRoute = require('./routes/inboundRoute');
const outboundRoute = require('./routes/outboundRoute');
const appUpdateRoute = require('./routes/appUpdateRoute');
const qrHistoryRoute = require('./routes/qrHistoryRoute');
const unitRoute = require('./routes/unitRoute');
const aiRoute = require('./routes/aiRoute');
const settingsRoute = require('./routes/settingsRoute');
const warehouseLayoutRoute = require('./modules/warehouse-layout/routes/layoutRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Trust first reverse proxy (Nginx) for accurate client IP & rate limiting
app.set('trust proxy', 1);

// 1. HELMET: Proteksi HTTP Headers & Anti-Fingerprinting (sembunyikan X-Powered-By)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.disable('x-powered-by');

// 2. CORS: Origin Whitelist (Mencegah domain asing menembak API)
const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
];
if (process.env.CLIENT_URL) {
  process.env.CLIENT_URL.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .forEach((origin) => allowedOrigins.push(origin));
}

const corsOptions = {
  origin: (origin, callback) => {
    // Izinkan request tanpa origin (seperti Mobile Flutter, Postman, curl)
    // atau origin lokal / yang terdaftar di whitelist
    if (
      !origin ||
      allowedOrigins.includes(origin) ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:') ||
      origin.startsWith('http://10.') ||
      origin.startsWith('http://192.168.')
    ) {
      callback(null, true);
    } else {
      callback(new Error('Akses diblokir oleh kebijakan CORS (Origin tidak diizinkan)'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Accept', 'If-None-Match', 'X-Requested-With'],
};
app.use(cors(corsOptions));

// Static file serving untuk folder uploads gambar (setelah CORS agar header origin aktif)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// 3. Body Parser dengan Limit Ukuran JSON (mencegah DoS payload besar)
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// 4. FLOODING / RATE LIMITING: Batasi request ke semua endpoint /api/*
app.use('/api/', apiLimiter);

// 5. Routes
app.use('/api/auth', authRoute);
app.use('/api/categories', categoryRoute);
app.use('/api/units', unitRoute);
app.use('/api/locations', locationRoute);
app.use('/api/suppliers', supplierRoute);
app.use('/api/buyers', buyerRoute);
app.use('/api/products', productRoute);
app.use('/api/stock-transactions', stockTransactionRoute);
app.use('/api/tasks', taskRoute);
app.use('/api/shifts', shiftRoute);
app.use('/api/attendances', attendanceRoute);
app.use('/api/purchase-orders', purchaseOrderRoute);
app.use('/api/inbound', inboundRoute);
app.use('/api/outbound', outboundRoute);
app.use('/api/audit-logs', auditLogRoute);
app.use('/api/qr-history', qrHistoryRoute);
app.use('/api/users', userRoute);
app.use('/api/staff-configs', staffConfigRoute);
app.use('/api/upload', uploadRoute);
app.use('/api/app', appUpdateRoute);
app.use('/api/ai', aiRoute);
app.use('/api/settings', settingsRoute);
app.use('/api/warehouse-layout', warehouseLayoutRoute);

app.get('/', (req, res) => {
  res.send('Backend Smart Warehouse jalan!');
});

// 6. ERROR LOGGING & INFORMATION DISCLOSURE PROTECTION: Centralized Error Handler
app.use((err, req, res, next) => {
  const timestamp = new Date().toISOString();
  console.error(`[${timestamp}] [ERROR] ${req.method} ${req.originalUrl}:`, err.stack || err.message || err);

  // Jika error spesifik dari CORS
  if (err.message && err.message.includes('CORS')) {
    return res.status(403).json({
      message: err.message,
    });
  }

  // Sembunyikan detail stack trace / error internal SQL dari client
  res.status(err.status || 500).json({
    message: err.status && err.message ? err.message : 'Terjadi kesalahan internal pada server.',
  });
});

if (require.main === module) {
  releaseExpiredShiftAssignments({ force: true });
  setInterval(() => {
    releaseExpiredShiftAssignments({ force: true });
  }, 60000);
  app.listen(PORT, () => {
    console.log(`Server jalan di http://localhost:${PORT}`);
  });
}

module.exports = app;

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const db = require('../config/db');
const userModel = require('../models/userModel');
const logAudit = require('../utils/audit');

// Ensure organization & city columns exist on warehouses table (non-blocking)
db.query('ALTER TABLE warehouses ADD COLUMN organization VARCHAR(150) NULL').catch(() => {});
db.query('ALTER TABLE warehouses ADD COLUMN city VARCHAR(100) NULL').catch(() => {});

function createMailTransporter() {
  const port = Number(process.env.EMAIL_PORT) || 587;
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
}

const authController = {
  register: async (req, res) => {
    try {
      const { name, username, email, password, role, role_title, team, team_description, warehouse } = req.body;

      if (!name || !email || !password) {
        return res.status(400).json({ message: 'Nama, email, dan password wajib diisi' });
      }

      const assignedRole = role && role.trim() ? role.trim() : 'staf';
      const assignedRoleTitle = role_title && role_title.trim() ? role_title.trim() : 'Staf';

      const existingUser = await userModel.findByEmail(email);
      if (existingUser.length > 0) {
        return res.status(409).json({ message: 'Email sudah terdaftar' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const result = await userModel.create({
        name,
        username: typeof username === 'string' && username.trim() ? username.trim() : null,
        email,
        password: hashedPassword,
        role: assignedRole,
        role_title: assignedRoleTitle,
        team: typeof team === 'string' && team.trim() ? team.trim() : null,
        team_description: typeof team_description === 'string' ? team_description : '',
        warehouse,
      });

      await logAudit({
        user_id: req.user?.id || null,
        action: 'USER_CREATED',
        table_affected: 'users',
        record_id: result.insertId,
      }).catch(() => {});

      res.status(201).json({ message: 'User berhasil dibuat', userId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  login: async (req, res) => {
    try {
      const { email, password } = req.body;

      if (!email || !password) {
        return res.status(400).json({ message: 'Email dan password wajib diisi' });
      }

      const users = await userModel.findByEmail(email);
      if (users.length === 0) {
        return res.status(401).json({ message: 'Akun tidak ditemukan' });
      }

      const user = users[0];

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ message: 'Email atau password salah' });
      }

      // Dicek setelah password benar, supaya status akun tidak bocor ke orang yang tidak punya password
      if (!user.is_active) {
        return res.status(403).json({ message: 'Akun Anda dinonaktifkan, silakan hubungi Manager' });
      }

      const token = jwt.sign(
        { id: user.id, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: '8h' }
      );

      res.status(200).json({
        message: 'Login berhasil',
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
          photo: user.photo || null,
          role: user.role,
          role_title: user.role_title || 'Staf',
          role_description: user.role_description || '',
          team: user.team || '',
          team_description: user.team_description || '',
          warehouse: user.warehouse || 'Main Warehouse',
        },
      });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // Lupa password (Opsi A): endpoint publik, tanpa OTP. Hanya untuk akun staf yang aktif.
  resetPassword: async (req, res) => {
    try {
      const { email, new_password } = req.body || {};

      if (!email || typeof new_password !== 'string') {
        return res.status(400).json({ message: 'Email dan password baru wajib diisi' });
      }

      if (new_password.length < 8) {
        return res.status(400).json({ message: 'Password baru minimal 8 karakter' });
      }

      const users = await userModel.findByEmail(email);

      if (users.length === 0 || users[0].role !== 'staf' || !users[0].is_active) {
        return res.status(400).json({ message: 'Akun tidak ditemukan atau tidak dapat direset melalui halaman ini' });
      }

      const hashedPassword = await bcrypt.hash(new_password, 10);
      await userModel.updatePassword(users[0].id, hashedPassword);

      await logAudit({
        user_id: users[0].id,
        action: 'PASSWORD_RESET',
        table_affected: 'users',
        record_id: users[0].id,
      });

      res.status(200).json({ message: 'Password berhasil diubah' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  sendOtp: async (req, res) => {
    try {
      const { email, type = 'register' } = req.body || {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!cleanEmail) {
        return res.status(400).json({ message: 'Email wajib diisi' });
      }

      const existing = await userModel.findByEmail(cleanEmail);
      if (type === 'register' && existing.length > 0) {
        return res.status(409).json({ message: 'Email sudah terdaftar' });
      }
      if (type === 'reset' && existing.length === 0) {
        return res.status(404).json({ message: 'Akun tidak ditemukan' });
      }

      const otp = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      await db.query('DELETE FROM password_resets WHERE email = ?', [cleanEmail]);
      await db.query(
        'INSERT INTO password_resets (email, otp, expires_at) VALUES (?, ?, ?)',
        [cleanEmail, otp, expiresAt]
      );

      const transporter = createMailTransporter();
      await transporter.sendMail({
        from: `"SUSUNO Warehouse" <${process.env.EMAIL_USER}>`,
        to: cleanEmail,
        subject: 'Kode Verifikasi OTP SUSUNO',
        text: `Kode OTP Anda adalah: ${otp}. Berlaku selama 5 menit.`,
        html: `<p>Kode OTP Anda adalah: <strong style="font-size:20px;letter-spacing:4px;">${otp}</strong></p><p>Kode berlaku selama 5 menit.</p>`,
      });

      res.status(200).json({ message: 'Kode OTP berhasil dikirim ke email' });
    } catch (err) {
      console.error('[sendOtp]', err);
      res.status(500).json({ message: 'Gagal mengirim kode OTP via email', error: err.message });
    }
  },

  verifyOtp: async (req, res) => {
    try {
      const { email, otp } = req.body || {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanOtp = typeof otp === 'string' ? otp.trim() : '';

      if (!cleanEmail || !cleanOtp) {
        return res.status(400).json({ message: 'Email dan kode OTP wajib diisi' });
      }

      const [rows] = await db.query(
        'SELECT id, expires_at FROM password_resets WHERE email = ? AND otp = ? ORDER BY id DESC LIMIT 1',
        [cleanEmail, cleanOtp]
      );

      if (rows.length === 0 || new Date(rows[0].expires_at) < new Date()) {
        return res.status(400).json({ message: 'Kode OTP salah atau telah kedaluwarsa' });
      }

      await db.query('DELETE FROM password_resets WHERE email = ?', [cleanEmail]);

      const resetToken = jwt.sign(
        { email: cleanEmail, verified: true },
        process.env.JWT_SECRET,
        { expiresIn: '15m' }
      );

      res.status(200).json({ message: 'Verifikasi OTP berhasil', resetToken });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  registerManager: async (req, res) => {
    try {
      const { name, email, phone, jobTitle, role_title, warehouse, warehouseCode, organization, city, password, resetToken } = req.body || {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanWarehouse = typeof warehouse === 'string' ? warehouse.trim() : '';
      const cleanOrganization = typeof organization === 'string' ? organization.trim() : '';
      const cleanCity = typeof city === 'string' ? city.trim() : '';
      const cleanWarehouseCode = typeof warehouseCode === 'string' && warehouseCode.trim()
        ? warehouseCode.trim().toUpperCase()
        : 'WH-01';

      if (!name || !cleanEmail || !password || !resetToken) {
        return res.status(400).json({ message: 'Data registrasi dan token verifikasi wajib lengkap' });
      }

      let decoded;
      try {
        decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
      } catch {
        return res.status(401).json({ message: 'Token verifikasi tidak valid atau kedaluwarsa' });
      }

      if (!decoded.verified || decoded.email !== cleanEmail) {
        return res.status(401).json({ message: 'Token verifikasi tidak sesuai dengan email' });
      }

      const existing = await userModel.findByEmail(cleanEmail);
      if (existing.length > 0) {
        return res.status(409).json({ message: 'Email sudah terdaftar' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const result = await userModel.create({
        name: name.trim(),
        email: cleanEmail,
        phone: typeof phone === 'string' ? phone.trim() || null : null,
        password: hashedPassword,
        role: 'manager',
        role_title: (typeof role_title === 'string' && role_title.trim()) ||
          (typeof jobTitle === 'string' && jobTitle.trim()) ||
          'Warehouse Manager',
        warehouse: cleanWarehouse || null,
      });

      if (cleanWarehouse) {
        const [existingWh] = await db.query(
          'SELECT id FROM warehouses WHERE LOWER(name) = LOWER(?) OR code = ? LIMIT 1',
          [cleanWarehouse, cleanWarehouseCode]
        );
        if (existingWh.length === 0) {
          await db.query(
            `INSERT INTO warehouses (code, name, organization, city, width_mm, length_mm, height_mm, layout_version)
             VALUES (?, ?, ?, ?, 40000, 30000, 8000, 1)`,
            [cleanWarehouseCode, cleanWarehouse, cleanOrganization || null, cleanCity || null]
          ).catch(() => {});
        } else if (cleanOrganization || cleanCity) {
          await db.query(
            `UPDATE warehouses
             SET organization = COALESCE(NULLIF(organization, ''), ?),
                 city = COALESCE(NULLIF(city, ''), ?)
             WHERE id = ?`,
            [cleanOrganization || null, cleanCity || null, existingWh[0].id]
          ).catch(() => {});
        }
      }

      await logAudit({
        user_id: result.insertId,
        action: 'MANAGER_REGISTERED',
        table_affected: 'users',
        record_id: result.insertId,
      }).catch(() => {});

      res.status(201).json({ message: 'Akun Manager berhasil dibuat', userId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  changePassword: async (req, res) => {
    try {
      const userId = req.user?.id;
      const { currentPassword, newPassword } = req.body || {};

      if (!userId) {
        return res.status(401).json({ message: 'Sesi otentikasi tidak valid' });
      }
      if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({ message: 'Password saat ini wajib diisi' });
      }
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        return res.status(400).json({ message: 'Password baru minimal 8 karakter' });
      }

      const [rows] = await db.query('SELECT id, password FROM users WHERE id = ? LIMIT 1', [userId]);
      if (rows.length === 0) {
        return res.status(404).json({ message: 'Akun tidak ditemukan' });
      }

      const isMatch = await bcrypt.compare(currentPassword, rows[0].password);
      if (!isMatch) {
        return res.status(401).json({ message: 'Password saat ini tidak sesuai' });
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await userModel.updatePassword(userId, hashedPassword);

      await logAudit({
        user_id: userId,
        action: 'PASSWORD_CHANGED',
        table_affected: 'users',
        record_id: userId,
      }).catch(() => {});

      res.status(200).json({ message: 'Password berhasil diperbarui' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = authController;
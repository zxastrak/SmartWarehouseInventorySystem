const db = require('../config/db');
const attendanceModel = require('../models/attendanceModel');
const logAudit = require('../utils/audit');

function parseShiftWindow(row) {
  if (!row || !row.shift_date || !row.start_time || !row.end_time) return null;
  const dateStr =
    row.shift_date instanceof Date
      ? `${row.shift_date.getFullYear()}-${String(row.shift_date.getMonth() + 1).padStart(2, '0')}-${String(row.shift_date.getDate()).padStart(2, '0')}`
      : String(row.shift_date).slice(0, 10);
  const [yr, mo, dy] = dateStr.split('-').map(Number);
  const [sh, sm] = String(row.start_time).slice(0, 5).split(':').map(Number);
  const [eh, em] = String(row.end_time).slice(0, 5).split(':').map(Number);
  if (!yr || !mo || !dy || Number.isNaN(sh) || Number.isNaN(eh)) return null;
  const startAt = new Date(yr, mo - 1, dy, sh, sm || 0, 0, 0);
  const endAt = new Date(yr, mo - 1, dy, eh, em || 0, 0, 0);
  if (endAt <= startAt) endAt.setDate(endAt.getDate() + 1);
  return { startAt, endAt };
}

async function getActiveUserShift(userId) {
  const [rows] = await db.query(
    `SELECT id, shift_date, start_time, end_time
     FROM shifts
     WHERE user_id = ?
       AND shift_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND DATE_ADD(CURDATE(), INTERVAL 1 DAY)
     ORDER BY shift_date ASC, start_time ASC`,
    [userId]
  );
  if (!rows.length) return null;
  const now = new Date();
  const windows = rows
    .map(parseShiftWindow)
    .filter(Boolean)
    .sort((a, b) => a.startAt - b.startAt);
  if (!windows.length) return null;

  const selected =
    windows.find((w) => now >= new Date(w.startAt.getTime() - 5 * 60000) && now < w.endAt) ||
    windows.find((w) => {
      const d = w.startAt;
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    }) ||
    windows[0];

  const nextShift = windows.find((w) => w.startAt >= selected.endAt);
  return {
    ...selected,
    nextStartAt: nextShift ? nextShift.startAt : null,
  };
}

const attendanceController = {
  checkIn: async (req, res) => {
    try {
      const last = await attendanceModel.getLastByUserId(req.user.id);
      if (last.length > 0 && last[0].type === 'check_in') {
        return res.status(400).json({ message: 'Anda sudah check-in, silakan check-out terlebih dahulu' });
      }

      const activeShift = await getActiveUserShift(req.user.id);
      if (!activeShift) {
        return res.status(400).json({ message: 'Anda belum memiliki jadwal shift aktif' });
      }
      const now = new Date();
      const openAt = new Date(activeShift.startAt.getTime() - 5 * 60000);
      if (now < openAt) {
        const hh = String(openAt.getHours()).padStart(2, '0');
        const mm = String(openAt.getMinutes()).padStart(2, '0');
        return res.status(400).json({ message: `Check-in hanya bisa dilakukan mulai 5 menit sebelum shift (${hh}:${mm} WIB)` });
      }
      if (now >= activeShift.endAt) {
        return res.status(400).json({ message: 'Jam shift Anda sudah berakhir' });
      }

      const result = await attendanceModel.checkIn(req.user.id, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user.id,
        action: 'ATTENDANCE_CHECK_IN',
        table_affected: 'attendance_logs',
        record_id: result.insertId,
      }).catch(() => {});

      res.status(201).json({ message: 'Check-in berhasil', attendanceId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  checkOut: async (req, res) => {
    try {
      const last = await attendanceModel.getLastByUserId(req.user.id);
      if (last.length === 0 || last[0].type === 'check_out') {
        return res.status(400).json({ message: 'Anda belum check-in' });
      }

      const activeShift = await getActiveUserShift(req.user.id);
      if (activeShift) {
        const now = new Date();
        const openAt = new Date(activeShift.endAt.getTime() - 3600000);
        if (now < openAt) {
          const hh = String(openAt.getHours()).padStart(2, '0');
          const mm = String(openAt.getMinutes()).padStart(2, '0');
          return res.status(400).json({ message: `Check-out hanya bisa dilakukan mulai 1 jam sebelum shift selesai (${hh}:${mm} WIB)` });
        }
        if (activeShift.nextStartAt && now >= activeShift.nextStartAt) {
          const nhh = String(activeShift.nextStartAt.getHours()).padStart(2, '0');
          const nmm = String(activeShift.nextStartAt.getMinutes()).padStart(2, '0');
          return res.status(400).json({ message: `Batas waktu check-out sudah lewat karena shift berikutnya sudah dimulai (${nhh}:${nmm} WIB)` });
        }
      }

      const result = await attendanceModel.checkOut(req.user.id, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user.id,
        action: 'ATTENDANCE_CHECK_OUT',
        table_affected: 'attendance_logs',
        record_id: result.insertId,
      }).catch(() => {});

      res.status(201).json({ message: 'Check-out berhasil', attendanceId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // Riwayat absensi milik staf yang login
  getMine: async (req, res) => {
    try {
      const logs = await attendanceModel.getByUserId(req.user.id);
      res.status(200).json(logs);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // Manager: rekap absensi semua staf
  getAll: async (req, res) => {
    try {
      const logs = await attendanceModel.getAll(req.user?.tenant_id || 1);
      res.status(200).json(logs);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = attendanceController;
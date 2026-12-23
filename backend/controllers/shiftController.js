const shiftModel = require('../models/shiftModel');
const userModel = require('../models/userModel');
const logAudit = require('../utils/audit');

const shiftController = {
  create: async (req, res) => {
    try {
      const { user_id, shift_date, start_time, end_time } = req.body;

      if (!user_id || !shift_date || !start_time || !end_time) {
        return res.status(400).json({ message: 'user_id, shift_date, start_time, dan end_time wajib diisi' });
      }

      const user = await userModel.findById(user_id, req.user?.tenant_id || 1);
      if (user.length === 0 || user[0].role !== 'staf') {
        return res.status(400).json({ message: 'user_id harus berupa akun staf yang terdaftar' });
      }

      const result = await shiftModel.create({ tenant_id: req.user?.tenant_id || 1, user_id, shift_date, start_time, end_time });

      await logAudit({
        user_id: req.user.id,
        action: 'SHIFT_CREATED',
        table_affected: 'shifts',
        record_id: result.insertId,
      });

      res.status(201).json({ message: 'Shift berhasil dibuat', shiftId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  bulkCreate: async (req, res) => {
    try {
      const { shifts } = req.body || {};
      if (!Array.isArray(shifts) || shifts.length === 0) {
        return res.status(400).json({ message: 'Daftar shifts wajib diisi dan tidak boleh kosong' });
      }

      const validItems = [];
      const staffCache = new Map();
      for (const item of shifts) {
        if (!item?.user_id || !item?.shift_date || !item?.start_time || !item?.end_time) {
          return res.status(400).json({ message: 'Setiap shift wajib memiliki user_id, shift_date, start_time, dan end_time' });
        }
        const uid = Number(item.user_id);
        if (!staffCache.has(uid)) {
          const found = await userModel.findById(uid);
          staffCache.set(uid, found.length > 0 && found[0].role === 'staf');
        }
        if (!staffCache.get(uid)) {
          return res.status(400).json({ message: `user_id ${uid} harus berupa akun staf yang terdaftar` });
        }
        validItems.push({
          user_id: uid,
          shift_date: item.shift_date,
          start_time: item.start_time,
          end_time: item.end_time,
        });
      }

      const result = await shiftModel.bulkCreate(validItems, req.user?.tenant_id || 1);
      const firstId = Number(result.insertId) || 0;
      const insertedIds = validItems.map((_, idx) => (firstId ? firstId + idx : Date.now() + idx));

      await logAudit({
        user_id: req.user.id,
        action: 'SHIFT_BULK_CREATED',
        table_affected: 'shifts',
        record_id: firstId || null,
      });

      res.status(201).json({
        message: `${validItems.length} shift berhasil dibuat`,
        count: validItems.length,
        insertedIds,
      });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getAll: async (req, res) => {
    try {
      const shifts = await shiftModel.getAll(req.user?.tenant_id || 1);
      res.status(200).json(shifts);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getById: async (req, res) => {
    try {
      const shift = await shiftModel.getById(req.params.id, req.user?.tenant_id || 1);
      if (shift.length === 0) {
        return res.status(404).json({ message: 'Shift tidak ditemukan' });
      }
      res.status(200).json(shift[0]);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getMine: async (req, res) => {
    try {
      const sql_date = req.query.date;
      if (sql_date) {
        const shift = await shiftModel.getByUserAndDate(req.user.id, sql_date);
        return res.status(200).json(shift);
      }
      const shifts = await shiftModel.getAll(req.user?.tenant_id || 1);
      const mine = shifts.filter((s) => Number(s.user_id) === Number(req.user.id));
      res.status(200).json(mine);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      const { id } = req.params;
      const { user_id, shift_date, start_time, end_time } = req.body;

      const existing = await shiftModel.getById(id, req.user?.tenant_id || 1);
      if (existing.length === 0) {
        return res.status(404).json({ message: 'Shift tidak ditemukan' });
      }

      if (user_id !== undefined && user_id !== null) {
        const targetUser = await userModel.findById(user_id);
        if (targetUser.length === 0 || targetUser[0].role !== 'staf') {
          return res.status(400).json({ message: 'user_id harus berupa akun staf yang terdaftar' });
        }
      }

      await shiftModel.update(id, { user_id, shift_date, start_time, end_time });

      await logAudit({
        user_id: req.user.id,
        action: 'SHIFT_UPDATED',
        table_affected: 'shifts',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Shift berhasil diupdate' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  remove: async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await shiftModel.getById(id, req.user?.tenant_id || 1);
      if (existing.length === 0) {
        return res.status(404).json({ message: 'Shift tidak ditemukan' });
      }
      await shiftModel.remove(id);

      await logAudit({
        user_id: req.user.id,
        action: 'SHIFT_DELETED',
        table_affected: 'shifts',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Shift berhasil dihapus' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = shiftController;
const auditLogModel = require('../models/auditLogModel');

const auditLogController = {
  // Manager: semua log, mendukung kombinasi filter ?action=&user_id=&limit=&offset=
  getAll: async (req, res) => {
    try {
      const { user_id, action, limit, offset } = req.query;
      const logs = await auditLogModel.queryLogs({
        tenant_id: req.user?.tenant_id || 1,
        user_id: user_id || null,
        action: action || null,
        limit: limit ? parseInt(limit, 10) : null,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      res.status(200).json(logs);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // Staf/User: ambil riwayat audit milik akun sendiri yang sedang login
  getMyLogs: async (req, res) => {
    try {
      const logs = await auditLogModel.getByUserId(req.user.id);
      res.status(200).json(logs);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = auditLogController;
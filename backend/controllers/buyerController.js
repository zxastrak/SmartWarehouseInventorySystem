const buyerModel = require('../models/buyerModel');
const logAudit = require('../utils/audit');

const ALLOWED_TYPES = ['Retail', 'Wholesale', 'Corporate', 'Distributor'];
const ALLOWED_STATUSES = ['Active', 'Inactive'];

function normalizeBuyerPayload(body = {}, fallback = {}) {
  const rawType = body.buyer_type !== undefined ? body.buyer_type : fallback.buyer_type;
  const rawStatus = body.status !== undefined ? body.status : fallback.status;

  return {
    name: (body.name !== undefined ? String(body.name) : String(fallback.name || '')).trim(),
    contact_person: body.contact_person !== undefined ? String(body.contact_person).trim() || null : fallback.contact_person ?? null,
    email: body.email !== undefined ? String(body.email).trim() || null : fallback.email ?? null,
    phone: body.phone !== undefined ? String(body.phone).trim() || null : fallback.phone ?? null,
    address: body.address !== undefined ? String(body.address).trim() || null : fallback.address ?? null,
    buyer_type: ALLOWED_TYPES.includes(rawType) ? rawType : null,
    status: ALLOWED_STATUSES.includes(rawStatus) ? rawStatus : null,
    notes: body.notes !== undefined ? String(body.notes).trim() || null : fallback.notes ?? null,
  };
}

const buyerController = {
  create: async (req, res) => {
    try {
      const payload = normalizeBuyerPayload(req.body, { buyer_type: 'Retail', status: 'Active' });

      if (!payload.name) {
        return res.status(400).json({ message: 'Nama buyer wajib diisi' });
      }
      if (!payload.buyer_type) {
        return res.status(400).json({ message: 'Tipe buyer tidak valid' });
      }
      if (!payload.status) {
        return res.status(400).json({ message: 'Status buyer tidak valid' });
      }

      const result = await buyerModel.create({ ...payload, tenant_id: req.user?.tenant_id || 1 });

      await logAudit({
        user_id: req.user?.id || null,
        action: 'BUYER_CREATED',
        table_affected: 'buyers',
        record_id: result.insertId,
      });

      res.status(201).json({ message: 'Buyer berhasil dibuat', buyerId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getAll: async (req, res) => {
    try {
      const buyers = await buyerModel.getAll(req.user?.tenant_id || 1);
      res.status(200).json(buyers);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getById: async (req, res) => {
    try {
      const { id } = req.params;
      const rows = await buyerModel.getById(id, req.user?.tenant_id || 1);

      if (rows.length === 0) {
        return res.status(404).json({ message: 'Buyer tidak ditemukan' });
      }

      res.status(200).json(rows[0]);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await buyerModel.getById(id, req.user?.tenant_id || 1);

      if (existing.length === 0) {
        return res.status(404).json({ message: 'Buyer tidak ditemukan' });
      }

      const payload = normalizeBuyerPayload(req.body, existing[0]);

      if (!payload.name) {
        return res.status(400).json({ message: 'Nama buyer wajib diisi' });
      }
      if (!payload.buyer_type) {
        return res.status(400).json({ message: 'Tipe buyer tidak valid' });
      }
      if (!payload.status) {
        return res.status(400).json({ message: 'Status buyer tidak valid' });
      }

      await buyerModel.update(id, payload, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user?.id || null,
        action: 'BUYER_UPDATED',
        table_affected: 'buyers',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Buyer berhasil diupdate' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  remove: async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await buyerModel.getById(id, req.user?.tenant_id || 1);

      if (existing.length === 0) {
        return res.status(404).json({ message: 'Buyer tidak ditemukan' });
      }

      await buyerModel.remove(id, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user?.id || null,
        action: 'BUYER_DELETED',
        table_affected: 'buyers',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Buyer berhasil dihapus' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = buyerController;

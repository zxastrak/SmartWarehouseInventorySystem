const supplierModel = require('../models/supplierModel');
const logAudit = require('../utils/audit');

const supplierController = {
  create: async (req, res) => {
    try {
      const { name, contact_person, email, phone, address, bank_name, bank_account, bank_holder } = req.body;

      if (!name) {
        return res.status(400).json({ message: 'Nama supplier wajib diisi' });
      }

      const result = await supplierModel.create({
        tenant_id: req.user?.tenant_id || 1,
        name,
        contact_person,
        email,
        phone,
        address,
        bank_name,
        bank_account,
        bank_holder,
      });

      await logAudit({
        user_id: req.user.id,
        action: 'SUPPLIER_CREATED',
        table_affected: 'suppliers',
        record_id: result.insertId,
      });

      res.status(201).json({ message: 'Supplier berhasil dibuat', supplierId: result.insertId });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getAll: async (req, res) => {
    try {
      const suppliers = await supplierModel.getAll(req.user?.tenant_id || 1);
      res.status(200).json(suppliers);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getById: async (req, res) => {
    try {
      const { id } = req.params;
      const supplier = await supplierModel.getById(id, req.user?.tenant_id || 1);

      if (supplier.length === 0) {
        return res.status(404).json({ message: 'Supplier tidak ditemukan' });
      }

      res.status(200).json(supplier[0]);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      const { id } = req.params;
      const { name, contact_person, email, phone, address, bank_name, bank_account, bank_holder } = req.body;

      const existing = await supplierModel.getById(id, req.user?.tenant_id || 1);
      if (existing.length === 0) {
        return res.status(404).json({ message: 'Supplier tidak ditemukan' });
      }

      await supplierModel.update(id, {
        name,
        contact_person,
        email,
        phone,
        address,
        bank_name,
        bank_account,
        bank_holder,
      }, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user.id,
        action: 'SUPPLIER_UPDATED',
        table_affected: 'suppliers',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Supplier berhasil diupdate' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  remove: async (req, res) => {
    try {
      const { id } = req.params;

      const existing = await supplierModel.getById(id, req.user?.tenant_id || 1);
      if (existing.length === 0) {
        return res.status(404).json({ message: 'Supplier tidak ditemukan' });
      }

      await supplierModel.remove(id, req.user?.tenant_id || 1);

      await logAudit({
        user_id: req.user.id,
        action: 'SUPPLIER_DELETED',
        table_affected: 'suppliers',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Supplier berhasil dihapus' });
    } catch (err) {
      if (err.code === 'ER_ROW_IS_REFERENCED_2') {
        return res.status(409).json({ message: 'Supplier tidak bisa dihapus karena masih dipakai oleh produk atau purchase order' });
      }
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = supplierController;
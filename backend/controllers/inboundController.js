const fs = require('fs');
const path = require('path');
const inboundModel = require('../models/inboundModel');
const logAudit = require('../utils/audit');

const inboundController = {
  getAll: async (req, res) => {
    try {
      const rows = await inboundModel.getAll(req.user?.tenant_id || 1);
      res.status(200).json(rows);
    } catch (err) {
      console.error('Inbound getAll error:', err);
      res.status(500).json({ message: 'Gagal mengambil data inbound', error: err.message });
    }
  },

  getById: async (req, res) => {
    try {
      const { id } = req.params;
      const rows = await inboundModel.getById(id, req.user?.tenant_id || 1);
      if (rows.length === 0) {
        return res.status(404).json({ message: 'Inbound shipment tidak ditemukan' });
      }
      const shipment = rows[0];
      const items = await inboundModel.getItemsByInboundId(shipment.id);
      res.status(200).json({ ...shipment, items });
    } catch (err) {
      console.error('Inbound getById error:', err);
      res.status(500).json({ message: 'Gagal mengambil detail inbound', error: err.message });
    }
  },

  create: async (req, res) => {
    try {
      const data = req.body;
      const createdBy = req.user?.id || null;
      const result = await inboundModel.create({
        ...data,
        tenant_id: req.user?.tenant_id || 1,
        scheduled_by: createdBy,
      });

      await logAudit({
        user_id: createdBy,
        action: 'INBOUND_CREATED',
        table_affected: 'inbound_shipments',
        record_id: result.shipmentId,
      }).catch(() => {});

      res.status(201).json({
        success: true,
        message: 'Inbound shipment berhasil dijadwalkan',
        data: { shipmentId: result.shipmentId },
      });
    } catch (err) {
      console.error('Inbound create error:', err);
      res.status(500).json({ message: 'Gagal membuat inbound shipment', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      const { id } = req.params;
      const data = req.body;
      const result = await inboundModel.update(id, data);
      await logAudit({
        user_id: req.user?.id || null,
        action: 'INBOUND_UPDATED',
        table_affected: 'inbound_shipments',
        record_id: isNaN(Number(id)) ? null : Number(id),
      }).catch(() => {});
      res.status(200).json({ success: true, message: 'Jadwal inbound berhasil diperbarui', affectedRows: result.affectedRows });
    } catch (err) {
      console.error('Inbound update error:', err);
      res.status(500).json({ message: 'Gagal memperbarui inbound', error: err.message });
    }
  },

  updateItemStaff: async (req, res) => {
    try {
      const { id } = req.params;
      const { sku, assigned_staff } = req.body || {};
      if (!sku) {
        return res.status(400).json({ message: 'SKU produk wajib diisi' });
      }
      const result = await inboundModel.updateItemStaff(id, sku, assigned_staff);
      await logAudit({
        user_id: req.user?.id || null,
        action: 'INBOUND_ITEM_STAFF_UPDATED',
        table_affected: 'inbound_shipment_items',
        record_id: isNaN(Number(id)) ? null : Number(id),
      }).catch(() => {});
      res.status(200).json({
        success: true,
        message: `Staf untuk item ${sku} berhasil diperbarui`,
        data: result,
      });
    } catch (err) {
      console.error('Inbound updateItemStaff error:', err);
      res.status(500).json({ message: 'Gagal memperbarui staf item inbound', error: err.message });
    }
  },

  updateStatus: async (req, res) => {
    try {
      const { id } = req.params;
      const { status, notes } = req.body;
      const userId = req.user?.id || null;

      if (!status) {
        return res.status(400).json({ message: 'Status wajib diisi' });
      }

      await inboundModel.updateStatus(id, status, notes, userId);

      await logAudit({
        user_id: userId,
        action: `INBOUND_${status.toUpperCase()}`,
        table_affected: 'inbound_shipments',
        record_id: isNaN(Number(id)) ? null : Number(id),
      }).catch(() => {});

      res.status(200).json({ success: true, message: `Status inbound diperbarui menjadi ${status}` });
    } catch (err) {
      console.error('Inbound updateStatus error:', err);
      res.status(500).json({ message: 'Gagal mengubah status inbound', error: err.message });
    }
  },

  inspect: async (req, res) => {
    try {
      const { id } = req.params;
      const { notes, evidence_url, items, inspector, status } = req.body || {};

      let resolvedEvidenceUrl = evidence_url;
      if (typeof evidence_url === 'string' && evidence_url.startsWith('data:image/')) {
        const match = evidence_url.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-zA-Z0-9]/g, '');
          const uploadDir = path.join(__dirname, '..', 'uploads');
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }
          const filename = `inbound-evidence-${Date.now()}.${ext || 'png'}`;
          fs.writeFileSync(path.join(uploadDir, filename), Buffer.from(match[2], 'base64'));
          resolvedEvidenceUrl = `/uploads/${filename}`;
        }
      }

      const result = await inboundModel.inspect(id, {
        notes,
        evidence_url: resolvedEvidenceUrl,
        items,
        status: status || 'Review',
        inspector: inspector || req.user?.fullName || req.user?.name || req.user?.username || null,
      });

      await logAudit({
        user_id: req.user?.id,
        action: `INBOUND_${(status || 'REVIEW').toUpperCase()}`,
        table_affected: 'inbound_shipments',
        record_id: result.shipmentId || (isNaN(Number(id)) ? null : Number(id)),
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'Hasil pemeriksaan inbound berhasil dikirim ke Manager untuk Review & ACC',
        data: result,
      });
    } catch (err) {
      console.error('Inbound inspect error:', err);
      res.status(500).json({ message: 'Gagal memulai inspeksi inbound', error: err.message });
    }
  },

  completeReceiving: async (req, res) => {
    try {
      const { id } = req.params;
      const { items, notes } = req.body;
      const user = req.user || null;
      const userId = user?.id || null;

      // Proteksi Role: Hanya Manager atau Admin yang boleh memberikan ACC
      if (user && user.role && !['manager', 'admin'].includes(user.role.toLowerCase())) {
        return res.status(403).json({
          message: 'Akses ditolak: Hanya Manager yang berwenang memberikan persetujuan (ACC) penerimaan barang ke inventory.',
        });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: 'Item penerimaan wajib disertakan' });
      }

      const result = await inboundModel.completeReceiving(id, items, notes, userId);

      await logAudit({
        user_id: userId,
        action: 'INBOUND_RECEIVED',
        table_affected: 'inbound_shipments',
        record_id: isNaN(Number(id)) ? null : Number(id),
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'Penerimaan barang (Receiving) berhasil disetujui (ACC) dan stok resmi bertambah ke inventory',
        acceptedUnits: result.acceptedUnits,
      });
    } catch (err) {
      console.error('Inbound completeReceiving error:', err);
      res.status(err.message.includes('belum diinspeksi') ? 400 : 500).json({
        message: err.message || 'Gagal menyelesaikan penerimaan barang',
        error: err.message,
      });
    }
  },

  remove: async (req, res) => {
    try {
      const { id } = req.params;
      await inboundModel.delete(id);
      await logAudit({
        user_id: req.user?.id || null,
        action: 'INBOUND_DELETED',
        table_affected: 'inbound_shipments',
        record_id: isNaN(Number(id)) ? null : Number(id),
      }).catch(() => {});
      res.status(200).json({ success: true, message: 'Inbound shipment berhasil dihapus' });
    } catch (err) {
      console.error('Inbound delete error:', err);
      res.status(500).json({ message: 'Gagal menghapus inbound shipment', error: err.message });
    }
  },
};

module.exports = inboundController;

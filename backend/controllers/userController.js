const userModel = require('../models/userModel');
const logAudit = require('../utils/audit');

const VALID_ROLES = ['manager', 'staf'];

// Ambil akun target dan pastikan itu akun staf dalam tenant yang sama
const getStafTarget = async (id, tenantId) => {
  const rows = await userModel.findById(id, tenantId);
  if (rows.length === 0) {
    return { error: { status: 404, message: 'Akun tidak ditemukan' } };
  }
  if (rows[0].role !== 'staf') {
    return { error: { status: 403, message: 'Hanya akun staf yang bisa dikelola melalui endpoint ini' } };
  }
  return { user: rows[0] };
};

const userController = {
  // Daftar akun, opsional ?role=staf atau ?role=manager
  getAll: async (req, res) => {
    try {
      const { role } = req.query;

      if (role && !VALID_ROLES.includes(role)) {
        return res.status(400).json({ message: "Role harus 'manager' atau 'staf'" });
      }

      const users = await userModel.getAll(role, req.user?.tenant_id || 1);
      res.status(200).json(users);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  getById: async (req, res) => {
    try {
      const rows = await userModel.findById(req.params.id, req.user?.tenant_id || 1);
      if (rows.length === 0) {
        return res.status(404).json({ message: 'Akun tidak ditemukan' });
      }
      res.status(200).json(rows[0]);
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // Staf atau manajer mengupdate profilnya sendiri
  updateProfile: async (req, res) => {
    try {
      const { name, username, email, phone, role_title, jobTitle, photo } = req.body || {};
      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({ message: 'Nama lengkap wajib diisi' });
      }

      const updateData = { name: name.trim() };

      if (username !== undefined) {
        const cleanUsername = typeof username === 'string' ? username.trim() : '';
        if (cleanUsername) {
          updateData.username = cleanUsername;
        }
      }

      if (email !== undefined) {
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!cleanEmail) {
          return res.status(400).json({ message: 'Email tidak valid' });
        }
        const existing = await userModel.findByEmail(cleanEmail);
        if (existing.length > 0 && existing[0].id !== req.user.id) {
          return res.status(409).json({ message: 'Email sudah digunakan akun lain' });
        }
        updateData.email = cleanEmail;
      }

      if (phone !== undefined) {
        updateData.phone = typeof phone === 'string' ? phone.trim() || null : null;
      }

      const nextRoleTitle = role_title !== undefined ? role_title : jobTitle;
      if (nextRoleTitle !== undefined) {
        updateData.role_title = typeof nextRoleTitle === 'string' ? nextRoleTitle.trim() : '';
      }

      if (photo !== undefined) {
        updateData.photo = photo || null;
      }

      await userModel.update(req.user.id, updateData);

      await logAudit({
        user_id: req.user.id,
        action: 'USER_PROFILE_UPDATED',
        table_affected: 'users',
        record_id: req.user.id,
      });

      const users = await userModel.findById(req.user.id);
      res.status(200).json({
        message: 'Profil berhasil diperbarui',
        user: users[0] || { id: req.user.id, ...updateData },
      });
    } catch (err) {
      console.error('[ERROR updateProfile]', err);
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  update: async (req, res) => {
    try {
      const { id } = req.params;
      const { name, username, email, phone, photo, role_title, role_description, team, team_description, warehouse } = req.body || {};

      if (username !== undefined && typeof username === 'string' && username.trim().length > 7) {
        return res.status(400).json({ message: 'Username maksimal 7 karakter' });
      }

      const target = await getStafTarget(id, req.user?.tenant_id || 1);
      if (target.error) {
        return res.status(target.error.status).json({ message: target.error.message });
      }

      await userModel.update(id, {
        name: name !== undefined ? name : target.user.name,
        username: username !== undefined ? (typeof username === 'string' ? username.trim().slice(0, 7) || null : null) : target.user.username,
        email: email !== undefined ? email : target.user.email,
        phone: phone !== undefined ? (typeof phone === 'string' ? phone.trim() || null : null) : target.user.phone,
        photo,
        role_title: role_title !== undefined ? (role_title && role_title.trim() ? role_title.trim() : 'Staf') : (target.user.role_title || 'Staf'),
        role_description: role_description !== undefined ? role_description : target.user.role_description,
        team: team !== undefined ? team : target.user.team,
        team_description: team_description !== undefined ? team_description : target.user.team_description,
        warehouse,
      });

      await logAudit({
        user_id: req.user?.id || null,
        action: 'USER_UPDATED',
        table_affected: 'users',
        record_id: Number(id),
      }).catch(() => {});

      res.status(200).json({ message: 'Data staf berhasil diupdate' });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ message: 'Email sudah dipakai akun lain' });
      }
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  // "Hapus" = nonaktifkan (soft delete)
  remove: async (req, res) => {
    try {
      const { id } = req.params;

      const target = await getStafTarget(id, req.user?.tenant_id || 1);
      if (target.error) {
        return res.status(target.error.status).json({ message: target.error.message });
      }
      if (!target.user.is_active) {
        return res.status(400).json({ message: 'Akun sudah nonaktif' });
      }

      await userModel.setActive(id, false);

      await logAudit({
        user_id: req.user.id,
        action: 'USER_DEACTIVATED',
        table_affected: 'users',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Akun staf berhasil dinonaktifkan' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },

  activate: async (req, res) => {
    try {
      const { id } = req.params;

      const target = await getStafTarget(id, req.user?.tenant_id || 1);
      if (target.error) {
        return res.status(target.error.status).json({ message: target.error.message });
      }
      if (target.user.is_active) {
        return res.status(400).json({ message: 'Akun sudah aktif' });
      }

      await userModel.setActive(id, true);

      await logAudit({
        user_id: req.user.id,
        action: 'USER_ACTIVATED',
        table_affected: 'users',
        record_id: Number(id),
      });

      res.status(200).json({ message: 'Akun staf berhasil diaktifkan kembali' });
    } catch (err) {
      res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
    }
  },
};

module.exports = userController;

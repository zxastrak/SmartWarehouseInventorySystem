const db = require('../config/db');
const { ensureWorkTimeColumns } = require('../utils/ensureWorkTimeColumns');
const { releaseExpiredShiftAssignments } = require('../utils/shiftAssignmentRelease');

const taskModel = {
  // General view — SEMUA staff bisa lihat task operasional aktif & statusnya lengkap dengan nama PIC.
  // Otomatisasi Harian:
  // - Task yang belum selesai (pending / in_progress) SELALU tampil (termasuk tugas kemarin yang belum tuntas).
  // - Task yang sudah selesai (done) hanya tampil di hari ia diselesaikan (CURDATE()). Begitu lewat jam 00:00 (ganti hari),
  //   task selesai kemarin otomatis disembunyikan dari layar harian, namun tetap tersimpan utuh di DB.
  // - Jika options.all === true, seluruh arsip task (termasuk yang selesai hari-hari lalu) akan ditampilkan.
  getAll: async (options = {}) => {
    await ensureWorkTimeColumns();
    await releaseExpiredShiftAssignments();
    const conditions = [];
    const params = [];
    if (options.tenant_id) {
      conditions.push('t.tenant_id = ?');
      params.push(options.tenant_id);
    }
    if (!options.all) {
      conditions.push(`((t.status IN ('pending', 'in_progress')) OR (t.status = 'done' AND DATE(COALESCE(t.completed_at, t.created_at)) = CURDATE()))`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT 
        t.*,
        u.name AS assignee_name,
        u.email AS assignee_email,
        l.location_code AS location_code,
        l.zone AS location_zone,
        p.sku AS sku,
        p.name AS product_name
      FROM tasks t
      LEFT JOIN users u ON u.id = t.current_assignee_id
      LEFT JOIN locations l ON l.id = t.location_id
      LEFT JOIN products p ON p.id = t.related_product_id
      ${whereClause}
      ORDER BY 
        CASE 
          WHEN t.status = 'in_progress' THEN 1
          WHEN t.status = 'pending' THEN 2
          ELSE 3
        END ASC,
        t.created_at DESC
    `;
    const [rows] = await db.query(sql, params);
    return rows;
  },

  getById: async (id, tenantId = null) => {
    const tenantClause = tenantId ? ' AND t.tenant_id = ?' : '';
    const params = tenantId ? [id, tenantId] : [id];
    const sql = `
      SELECT 
        t.*,
        u.name AS assignee_name,
        u.email AS assignee_email,
        l.location_code AS location_code,
        l.zone AS location_zone,
        p.sku AS sku,
        p.name AS product_name
      FROM tasks t
      LEFT JOIN users u ON u.id = t.current_assignee_id
      LEFT JOIN locations l ON l.id = t.location_id
      LEFT JOIN products p ON p.id = t.related_product_id
      WHERE t.id = ?${tenantClause}
    `;
    const [rows] = await db.query(sql, params);
    return rows;
  },

  // Bikin task baru + assignment pertama, atomic
  create: async (taskData) => {
    const { tenant_id = 1, title, description, location_id, related_product_id, current_assignee_id, created_by } = taskData;
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      const insertTaskSql = `INSERT INTO tasks 
        (tenant_id, title, description, location_id, related_product_id, current_assignee_id, created_by, status) 
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`;
      const [result] = await connection.query(insertTaskSql, [tenant_id, title, description, location_id, related_product_id, current_assignee_id, created_by]);

      const insertAssignmentSql = `INSERT INTO task_assignments (task_id, user_id, reason) VALUES (?, ?, 'initial')`;
      await connection.query(insertAssignmentSql, [result.insertId, current_assignee_id]);

      await connection.commit();
      return { taskId: result.insertId };

    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  // INTI fitur backup PIC — reassign, atomic + tersimpan riwayatnya
  reassign: async (taskId, newUserId, reason) => {
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      // Tutup assignment yang lagi aktif (released_at masih NULL)
      await connection.query(
        'UPDATE task_assignments SET released_at = NOW() WHERE task_id = ? AND released_at IS NULL',
        [taskId]
      );

      // Buka assignment baru buat PIC pengganti
      await connection.query(
        'INSERT INTO task_assignments (task_id, user_id, reason) VALUES (?, ?, ?)',
        [taskId, newUserId, reason]
      );

      // Update quick-lookup di tabel tasks
      await connection.query(
        'UPDATE tasks SET current_assignee_id = ? WHERE id = ?',
        [newUserId, taskId]
      );

      await connection.commit();
      return { taskId, newAssignee: newUserId };

    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  },

  // Riwayat siapa aja yang pernah pegang task ini
  getAssignmentHistory: async (taskId) => {
    const sql = 'SELECT * FROM task_assignments WHERE task_id = ? ORDER BY assigned_at ASC';
    const [rows] = await db.query(sql, [taskId]);
    return rows;
  },

  updateStatus: async (id, status) => {
    await ensureWorkTimeColumns();
    const setParts = ['status = ?'];
    if (status === 'in_progress') {
      setParts.push('started_at = COALESCE(started_at, NOW())', 'completed_at = NULL');
    } else if (status === 'done') {
      setParts.push('started_at = COALESCE(started_at, NOW())', 'completed_at = NOW()');
    } else {
      setParts.push('completed_at = NULL');
    }
    const sql = `UPDATE tasks SET ${setParts.join(', ')} WHERE id = ?`;
    const [result] = await db.query(sql, [status, id]);
    return result;
  },

  remove: async (id) => {
    const sql = 'DELETE FROM tasks WHERE id = ?';
    const [result] = await db.query(sql, [id]);
    return result;
  },

  // Notifikasi khusus tugas yang didelegasikan/ditugaskan ke user terkait serta tugas dok
  getNotificationsByUserId: async (userId) => {
    const sql = `
      SELECT t.*, 
             u_assignee.name AS assignee_name,
             creator.name AS creator_name, 
             creator.role AS creator_role, 
             l.location_code AS location_code, 
             l.zone AS location_zone, 
             p.sku AS sku, 
             p.name AS product_name
      FROM tasks t
      LEFT JOIN users u_assignee ON u_assignee.id = t.current_assignee_id
      LEFT JOIN users creator ON creator.id = t.created_by
      LEFT JOIN locations l ON l.id = t.location_id
      LEFT JOIN products p ON p.id = t.related_product_id
      WHERE t.tenant_id = (SELECT tenant_id FROM users WHERE id = ? LIMIT 1)
        AND (
        t.current_assignee_id = ? 
        OR t.current_assignee_id IS NULL 
        OR (t.title LIKE '[TUGAS DOK]%' AND t.status IN ('pending', 'in_progress'))
        OR (t.title LIKE '[PENUGASAN DOK]%' AND t.status IN ('pending', 'in_progress'))
      )
      ORDER BY 
        CASE 
          WHEN t.current_assignee_id = ? AND t.status = 'pending' THEN 1
          WHEN t.current_assignee_id IS NULL AND t.status = 'pending' THEN 2
          WHEN t.current_assignee_id = ? AND t.status = 'in_progress' THEN 3
          WHEN t.status = 'pending' THEN 4
          WHEN t.status = 'in_progress' THEN 5
          ELSE 6 
        END ASC, 
        t.created_at DESC 
      LIMIT 40
    `;
    const [rows] = await db.query(sql, [userId, userId, userId, userId]);
    return rows;
  },
};

module.exports = taskModel;

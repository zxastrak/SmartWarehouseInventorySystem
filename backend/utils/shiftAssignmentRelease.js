const db = require('../config/db');

const ALL_STAFF = 'Semua Staf Lapangan';
const THROTTLE_MS = 30000;

let lastRunAt = 0;
let inFlightPromise = null;

function isOpenStaffName(name) {
  const v = String(name || '').trim().toLowerCase();
  return !v || v.startsWith('semua') || v === 'staf dok' || v === 'staf lapangan' || v === 'staff';
}

function formatLocalDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const yyyy = val.getFullYear();
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function parseShiftWindow(shiftDateVal, startTimeStr, endTimeStr) {
  const dateStr = formatLocalDate(shiftDateVal);
  if (!dateStr || !startTimeStr || !endTimeStr) return null;

  const [sh, sm, ss = 0] = String(startTimeStr).split(':').map(Number);
  const [eh, em, es = 0] = String(endTimeStr).split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return null;

  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(y, m - 1, d, sh, sm, ss, 0);
  const end = new Date(y, m - 1, d, eh, em, es, 0);

  if (end.getTime() <= start.getTime()) {
    end.setDate(end.getDate() + 1);
  }
  return { start, end };
}

/**
 * Melepas penugasan staf yang shift-nya sudah selesai dan tugasnya belum dikerjakan
 * kembali menjadi tugas umum ('Semua Staf Lapangan' / current_assignee_id = NULL).
 */
async function runRelease(now = new Date()) {
  const [shiftRows] = await db.query(
    `SELECT s.user_id, s.shift_date, s.start_time, s.end_time, u.name, u.email
     FROM shifts s
     JOIN users u ON s.user_id = u.id
     WHERE u.role = 'staf'`
  );

  if (!shiftRows || shiftRows.length === 0) return { releasedInbound: 0, releasedOutbound: 0, releasedTasks: 0 };

  const activeUserIds = new Set();
  const latestEndedByUser = new Map();
  const userNameById = new Map();
  const userIdByKey = new Map();

  for (const row of shiftRows) {
    const win = parseShiftWindow(row.shift_date, row.start_time, row.end_time);
    if (!win) continue;

    const uid = Number(row.user_id);
    if (row.name) {
      userNameById.set(uid, row.name);
      userIdByKey.set(String(row.name).trim().toLowerCase(), uid);
    }
    if (row.email) {
      userIdByKey.set(String(row.email).trim().toLowerCase(), uid);
    }

    if (now >= win.start && now <= win.end) {
      activeUserIds.add(uid);
    } else if (win.end < now) {
      const prev = latestEndedByUser.get(uid);
      if (!prev || win.end > prev) {
        latestEndedByUser.set(uid, win.end);
      }
    }
  }

  // Hanya staf yang sedang TIDAK aktif shift sekarang & punya shift yang sudah berakhir
  const expiredShiftEndByUserId = new Map();
  for (const [uid, endDt] of latestEndedByUser.entries()) {
    if (!activeUserIds.has(uid)) {
      expiredShiftEndByUserId.set(uid, endDt);
    }
  }

  if (expiredShiftEndByUserId.size === 0) {
    return { releasedInbound: 0, releasedOutbound: 0, releasedTasks: 0 };
  }

  const getExpiredEndForName = (staffName) => {
    if (isOpenStaffName(staffName)) return null;
    const uid = userIdByKey.get(String(staffName).trim().toLowerCase());
    if (!uid) return null;
    return expiredShiftEndByUserId.get(uid) || null;
  };

  let releasedInbound = 0;
  let releasedOutbound = 0;
  let releasedTasks = 0;

  // 1. Lepas inbound_shipments + inbound_shipment_items yang belum dikerjakan
  const [inbRows] = await db.query(
    `SELECT id, inbound_number, assigned_staff, created_at, updated_at
     FROM inbound_shipments
     WHERE status IN ('Scheduled', 'Arrived', 'Inspect', 'Inspecting')
       AND COALESCE(accepted_units, 0) = 0`
  );

  for (const inb of inbRows) {
    const expiredEnd = getExpiredEndForName(inb.assigned_staff);
    const assignedAt = new Date(inb.updated_at || inb.created_at);
    if (expiredEnd && !Number.isNaN(assignedAt.getTime()) && assignedAt <= expiredEnd) {
      await db.query(
        'UPDATE inbound_shipments SET assigned_staff = ? WHERE id = ?',
        [ALL_STAFF, inb.id]
      );
      releasedInbound++;
    }

    // Cek item-level assignment jika split tasks digunakan
    const [items] = await db.query(
      `SELECT id, assigned_staff, notes
       FROM inbound_shipment_items
       WHERE inbound_shipment_id = ?
         AND COALESCE(accepted_qty, 0) = 0
         AND COALESCE(damaged_qty, 0) = 0`,
      [inb.id]
    );
    for (const it of items) {
      if (String(it.notes || '').includes('Putaway:')) continue;
      const itemExpiredEnd = getExpiredEndForName(it.assigned_staff);
      if (itemExpiredEnd && !Number.isNaN(assignedAt.getTime()) && assignedAt <= itemExpiredEnd) {
        await db.query(
          'UPDATE inbound_shipment_items SET assigned_staff = ? WHERE id = ?',
          [ALL_STAFF, it.id]
        );
      }
    }
  }

  // 2. Lepas outbound_shipments yang belum dikerjakan
  const [outRows] = await db.query(
    `SELECT id, outbound_number, assigned_staff, created_at, updated_at
     FROM outbound_shipments
     WHERE status IN ('Scheduled', 'Picking')
       AND COALESCE(fulfilled_units, 0) = 0`
  );

  for (const out of outRows) {
    const expiredEnd = getExpiredEndForName(out.assigned_staff);
    const assignedAt = new Date(out.updated_at || out.created_at);
    if (expiredEnd && !Number.isNaN(assignedAt.getTime()) && assignedAt <= expiredEnd) {
      await db.query(
        'UPDATE outbound_shipments SET assigned_staff = ? WHERE id = ?',
        [ALL_STAFF, out.id]
      );
      releasedOutbound++;
    }
  }

  // 3. Lepas tasks berstatus 'pending' yang masih terikat ke staf yang shift-nya sudah berakhir
  const [taskRows] = await db.query(
    `SELECT t.id, t.current_assignee_id, t.created_at,
            (SELECT MAX(ta.assigned_at) FROM task_assignments ta WHERE ta.task_id = t.id AND ta.released_at IS NULL) AS last_assigned_at
     FROM tasks t
     JOIN users u ON u.id = t.current_assignee_id
     WHERE t.status = 'pending'
       AND t.current_assignee_id IS NOT NULL
       AND u.role = 'staf'`
  );

  for (const task of taskRows) {
    const expiredEnd = expiredShiftEndByUserId.get(Number(task.current_assignee_id));
    if (!expiredEnd) continue;
    const assignedAt = new Date(task.last_assigned_at || task.created_at);
    if (!Number.isNaN(assignedAt.getTime()) && assignedAt <= expiredEnd) {
      await db.query(
        'UPDATE task_assignments SET released_at = NOW() WHERE task_id = ? AND released_at IS NULL',
        [task.id]
      );
      await db.query(
        'UPDATE tasks SET current_assignee_id = NULL WHERE id = ?',
        [task.id]
      );
      releasedTasks++;
    }
  }

  return { releasedInbound, releasedOutbound, releasedTasks };
}

async function releaseExpiredShiftAssignments({ force = false } = {}) {
  const nowMs = Date.now();
  if (!force && nowMs - lastRunAt < THROTTLE_MS) {
    return null;
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }
  inFlightPromise = runRelease(new Date(nowMs))
    .catch((err) => {
      console.warn('releaseExpiredShiftAssignments warning:', err.message);
      return null;
    })
    .finally(() => {
      lastRunAt = Date.now();
      inFlightPromise = null;
    });

  return inFlightPromise;
}

module.exports = {
  releaseExpiredShiftAssignments,
  parseShiftWindow,
};

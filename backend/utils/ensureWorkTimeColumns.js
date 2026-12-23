const db = require('../config/db');

let _workTimePromise = null;

async function addColumnIfMissing(table, column, definition) {
  const [cols] = await db.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
  if (cols.length === 0) {
    await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

function ensureWorkTimeColumns() {
  if (!_workTimePromise) {
    _workTimePromise = Promise.all([
      addColumnIfMissing('inbound_shipments', 'started_at', 'DATETIME NULL DEFAULT NULL'),
      addColumnIfMissing('inbound_shipments', 'inspection_completed_at', 'DATETIME NULL DEFAULT NULL'),
      addColumnIfMissing('outbound_shipments', 'started_at', 'DATETIME NULL DEFAULT NULL'),
      addColumnIfMissing('outbound_shipments', 'inspection_completed_at', 'DATETIME NULL DEFAULT NULL'),
      addColumnIfMissing('tasks', 'started_at', 'DATETIME NULL DEFAULT NULL'),
    ]).catch((err) => {
      _workTimePromise = null;
      console.warn('ensureWorkTimeColumns warning:', err.message);
    });
  }
  return _workTimePromise;
}

function parseTimestamp(val) {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

module.exports = { ensureWorkTimeColumns, parseTimestamp };

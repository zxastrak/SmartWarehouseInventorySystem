const db = require('./db');

const TENANT_TABLES = [
  'users',
  'warehouses',
  'warehouse_settings',
  'categories',
  'units',
  'locations',
  'suppliers',
  'buyers',
  'products',
  'purchase_orders',
  'inbound_shipments',
  'outbound_shipments',
  'stock_transactions',
  'tasks',
  'shifts',
  'attendance_logs',
  'audit_logs',
  'qr_histories',
  'staff_roles',
  'staff_teams',
  'shift_packages',
];

async function tableExists(tableName) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tableName]
  );
  return (rows[0]?.cnt || 0) > 0;
}

async function columnExists(tableName, colName) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, colName]
  );
  return (rows[0]?.cnt || 0) > 0;
}

async function indexExists(tableName, indexName) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tableName, indexName]
  );
  return (rows[0]?.cnt || 0) > 0;
}

async function ensureCompositeUnique(tableName, oldIndexNames, newIndexName, columnsSql) {
  if (!(await tableExists(tableName))) return;
  for (const oldIdx of oldIndexNames) {
    if (await indexExists(tableName, oldIdx)) {
      await db.query(`ALTER TABLE \`${tableName}\` DROP INDEX \`${oldIdx}\``).catch(() => {});
    }
  }
  if (!(await indexExists(tableName, newIndexName))) {
    await db
      .query(`ALTER TABLE \`${tableName}\` ADD UNIQUE KEY \`${newIndexName}\` (${columnsSql})`)
      .catch(() => {});
  }
}

async function initMultiTenant() {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS tenants (
        id INT(11) NOT NULL AUTO_INCREMENT,
        name VARCHAR(150) NOT NULL,
        code VARCHAR(64) NOT NULL,
        owner_user_id INT(11) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_tenants_code (code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [tRows] = await db.query('SELECT id FROM tenants WHERE id = 1 LIMIT 1');
    if (tRows.length === 0) {
      await db.query(
        "INSERT INTO tenants (id, name, code) VALUES (1, 'Default Workspace', 'DEFAULT')"
      );
    }

    for (const table of TENANT_TABLES) {
      if (!(await tableExists(table))) continue;
      if (!(await columnExists(table, 'tenant_id'))) {
        await db
          .query(`ALTER TABLE \`${table}\` ADD COLUMN tenant_id INT(11) NOT NULL DEFAULT 1`)
          .catch(() => {});
      }
      const idxName = `idx_${table}_tenant`;
      if (!(await indexExists(table, idxName))) {
        await db
          .query(`ALTER TABLE \`${table}\` ADD INDEX \`${idxName}\` (tenant_id)`)
          .catch(() => {});
      }
    }

    await ensureCompositeUnique('products', ['sku'], 'uq_products_tenant_sku', 'tenant_id, sku');
    await ensureCompositeUnique(
      'locations',
      ['location_code'],
      'uq_locations_tenant_code',
      'tenant_id, location_code'
    );
    await ensureCompositeUnique(
      'warehouses',
      ['uq_warehouses_code', 'code'],
      'uq_warehouses_tenant_code',
      'tenant_id, code'
    );
    await ensureCompositeUnique(
      'staff_roles',
      ['name'],
      'uq_staff_roles_tenant_name',
      'tenant_id, name'
    );
    await ensureCompositeUnique(
      'staff_teams',
      ['name'],
      'uq_staff_teams_tenant_name',
      'tenant_id, name'
    );

    if (await tableExists('warehouse_settings')) {
      await db
        .query('ALTER TABLE warehouse_settings MODIFY COLUMN id INT(11) NOT NULL AUTO_INCREMENT')
        .catch(() => {});
      if (!(await indexExists('warehouse_settings', 'uq_warehouse_settings_tenant'))) {
        await db
          .query('ALTER TABLE warehouse_settings ADD UNIQUE KEY uq_warehouse_settings_tenant (tenant_id)')
          .catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[initMultiTenant] warning:', err.message);
  }
}

module.exports = initMultiTenant;

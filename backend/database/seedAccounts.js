/**
 * Idempotent Account Seeder for SUSUNO
 * Usage: node backend/database/seedAccounts.js
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const db = require('../config/db');

let bcrypt;
try {
  bcrypt = require('bcrypt');
} catch {
  bcrypt = require('bcryptjs');
}

const DEFAULT_ACCOUNTS = [
  { username: 'Manajer', email: 'manajer@gmail.com', password: 'Susuno123!', role: 'manager' },
  { username: 'Staf', email: 'staf@gmail.com', password: 'Susuno123!', role: 'staf' },
];

async function seedAccounts() {
  try {
    for (const acc of DEFAULT_ACCOUNTS) {
      const hash = await bcrypt.hash(acc.password, 10);
      const [rows] = await db.query('SELECT id FROM users WHERE email = ?', [acc.email]);
      if (rows.length > 0) {
        await db.query('UPDATE users SET username = ?, password = ?, role = ? WHERE email = ?', [
          acc.username,
          hash,
          acc.role,
          acc.email,
        ]);
        console.log(`[SEED] Updated ${acc.role}: ${acc.email}`);
      } else {
        await db.query('INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, ?)', [
          acc.username,
          acc.email,
          hash,
          acc.role,
        ]);
        console.log(`[SEED] Created ${acc.role}: ${acc.email}`);
      }
    }
    console.log('[SEED] Selesai. Password default: Susuno123!');
    process.exit(0);
  } catch (err) {
    console.error('[SEED ERROR]', err.message);
    process.exit(1);
  }
}

seedAccounts();

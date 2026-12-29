const path = require('path');
const NM = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules';
require(path.join(NM, 'dotenv')).config({ path: 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/.env' });
console.log('ENV', { host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, name: process.env.DB_NAME, hasPw: !!process.env.DB_PASSWORD });
const { Pool } = require('F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules/pg');
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER,
  database: process.env.DB_NAME,
  connectionTimeoutMillis: 5000,
});
(async () => {
  try {
    const c = await pool.connect();
    const r = await c.query('SELECT count(*) AS n FROM users');
    console.log('DB OK', r.rows[0]);
    c.release();
    await pool.end();
    process.exit(0);
  } catch (e) {
    console.error('DB FAIL', e.code, e.message);
    process.exit(2);
  }
})();

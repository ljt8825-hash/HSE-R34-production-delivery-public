const path = require('path');
const NM = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules';
require(path.join(NM, 'dotenv')).config({ path: 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/.env' });
const bcrypt = require(path.join(NM, 'bcryptjs'));
const { Pool } = require(path.join(NM, 'pg'));
const pool = new Pool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, database: process.env.DB_NAME });
(async () => {
  const r = await pool.query("SELECT password_hash FROM users WHERE username='sprint10_admin'");
  const h = r.rows[0].password_hash;
  console.log('hash len', h.length, 'prefix', h.slice(0, 7));
  console.log('verify admin123 =', bcrypt.compareSync('admin123', h));
  await pool.end();
})();

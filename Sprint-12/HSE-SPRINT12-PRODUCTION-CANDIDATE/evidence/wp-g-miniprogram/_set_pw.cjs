const path = require('path');
const NM = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules';
require(path.join(NM, 'dotenv')).config({ path: 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/.env' });
const bcrypt = require(path.join(NM, 'bcryptjs'));
const { Pool } = require(path.join(NM, 'pg'));
const pool = new Pool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, database: process.env.DB_NAME });
(async () => {
  const hash = bcrypt.hashSync('admin123', 10);
  console.log('generated hash len', hash.length, hash);
  const r = await pool.query("UPDATE users SET password_hash=$1, is_active=true, is_locked=false, failed_attempts=0 WHERE username='sprint10_admin'", [hash]);
  console.log('updated', r.rowCount);
  const chk = await pool.query("SELECT password_hash FROM users WHERE username='sprint10_admin'");
  const h2 = chk.rows[0].password_hash;
  console.log('stored len', h2.length, 'verify', bcrypt.compareSync('admin123', h2));
  await pool.end();
})();

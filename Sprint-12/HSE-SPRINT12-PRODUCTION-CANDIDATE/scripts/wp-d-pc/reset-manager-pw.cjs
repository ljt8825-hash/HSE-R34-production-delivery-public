const b = require('F:/hse-sprint12/worktrees/wp-d-pc/server/node_modules/bcryptjs');
const { pool } = require('F:/hse-sprint12/worktrees/wp-d-pc/server/config/db');
(async () => {
  const h = await b.hash('admin123', 10);
  await pool.query('UPDATE users SET password_hash = $1 WHERE username = $2', [h, 'sprint10_manager']);
  const r = await pool.query('SELECT username, left(password_hash,7) p, length(password_hash) l FROM users WHERE username = $1', ['sprint10_manager']);
  console.log(r.rows);
  const ok = await b.compare('admin123', h);
  console.log('verify', ok);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });

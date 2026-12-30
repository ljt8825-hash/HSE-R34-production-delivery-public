// Reset synthetic test passwords to admin123 in isolated DB test_hse_fix01_pc only.
const bcrypt = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/bcryptjs');
const { Pool } = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/pg');

const pool = new Pool({
  host: '127.0.0.1', port: 55432, user: 'postgres', database: 'test_hse_fix01_pc',
});

(async () => {
  const h = await bcrypt.hash('admin123', 10);
  for (const username of ['admin', 'sprint10_admin', 'sprint10_manager']) {
    const r = await pool.query('UPDATE users SET password_hash=$1, is_active=true, is_locked=false, failed_attempts=0 WHERE username=$2', [h, username]);
    console.log(username, 'updated', r.rowCount);
  }
  const rows = await pool.query('SELECT username, role, is_active, length(password_hash) hl FROM users ORDER BY id');
  console.log(rows.rows);
  const ok = await bcrypt.compare('admin123', h);
  console.log('bcrypt verify', ok);
  await pool.end();
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });

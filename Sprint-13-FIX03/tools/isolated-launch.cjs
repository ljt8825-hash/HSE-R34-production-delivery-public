'use strict';
// FIX03 isolated launcher: explicit real PostgreSQL probe before listen. No secrets are stored in this file.
const http = require('http');
const path = require('path');
const worktree = process.env.FIX03_WORKTREE;
const port = Number(process.env.PORT || 15854);
const dbName = process.env.DB_NAME;
const dbPort = Number(process.env.DB_PORT);
if (!worktree || !dbName || !dbPort) { console.error('missing FIX03_WORKTREE/DB_NAME/DB_PORT'); process.exit(1); }
if (!/^test_/.test(dbName)) { console.error('REFUSE_NON_TEST_DATABASE', dbName); process.exit(1); }
const serverDir = path.join(worktree, 'server');
let app, pool, testConnection;
try {
  app = require(path.join(serverDir, 'app.js'));
  ({ pool, testConnection } = require(path.join(serverDir, 'config', 'db.js')));
} catch (e) { console.error('APP_LOAD_FAILED', e && e.message); process.exit(1); }
(async () => {
  try {
    const r = await pool.query('SELECT current_database() db, inet_server_port() port, current_user usr');
    if (r.rows[0].db !== dbName || Number(r.rows[0].port) !== dbPort) throw new Error('IDENTITY_MISMATCH');
    await testConnection();
    const check = await pool.query("SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='pg_sync_outbox'");
    if (check.rowCount !== 1) throw new Error('OUTBOX_TABLE_MISSING');
  } catch (e) { console.error('DB_CONNECT_FAILED', e && e.message); process.exit(1); }
  const server = http.createServer(app);
  server.listen(port, '127.0.0.1', () => console.log(`[fix03-iso] EXPRESS_READY_REALDB http://127.0.0.1:${port} db=${dbName} pid=${process.pid}`));
  const stop = async () => server.close(async () => { await pool.end().catch(() => {}); process.exit(0); });
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch((e) => { console.error('START_FAILED', e && e.message); process.exit(1); });
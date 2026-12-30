'use strict';
// FIX02 isolated launcher: test mode + explicit real PostgreSQL connection probe before listen.
// All secrets are injected at runtime as environment variables; this file contains no secret values.
const http = require('http');
const path = require('path');
const worktree = process.env.FIX02_WORKTREE;
const port = Number(process.env.PORT || 15853);
const dbName = process.env.DB_NAME;
const dbPort = Number(process.env.DB_PORT);
if (!worktree || !dbName || !dbPort) { console.error('missing FIX02_WORKTREE/DB_NAME/DB_PORT'); process.exit(1); }
const serverDir = path.join(worktree, 'server');
let app, pool, testConnection;
try {
  app = require(path.join(serverDir, 'app.js'));
  ({ pool, testConnection } = require(path.join(serverDir, 'config', 'db.js')));
} catch (e) { console.error('APP_LOAD_FAILED', e && e.message); process.exit(1); }
(async () => {
  try {
    const r = await pool.query('SELECT current_database() db, inet_server_port() port');
    if (r.rows[0].db !== dbName || Number(r.rows[0].port) !== dbPort) throw new Error('IDENTITY_MISMATCH');
    await testConnection();
  } catch (e) { console.error('DB_CONNECT_FAILED', e && e.message); process.exit(1); }
  const server = http.createServer(app);
  server.listen(port, '127.0.0.1', () => console.log(`[fix02-iso] EXPRESS_READY_REALDB http://127.0.0.1:${port} db=${dbName} pid=${process.pid}`));
  const stop = async () => server.close(async () => { await pool.end().catch(() => {}); process.exit(0); });
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch((e) => { console.error('START_FAILED', e && e.message); process.exit(1); });
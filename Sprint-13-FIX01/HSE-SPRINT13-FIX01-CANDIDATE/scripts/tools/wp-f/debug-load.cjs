#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const W = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime';
const LOG = 'F:/hse-sprint13-fix01/logs/wp-f/debug-load.log';
const log = (m) => fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${m}\n`);
fs.writeFileSync(LOG, '');

process.env.NODE_ENV = 'test';
process.env.PORT = '15844';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix01_fgate';
process.env.DB_DATABASE = 'test_hse_fix01_fgate';
process.env.DB_PASSWORD = 'x';
process.env.JWT_SECRET = 'sprint11isolatedjwtsecret00000000000000000000000000000000000000';
process.env.JWT_REFRESH_SECRET = 'sprint11isolatedrefreshsecret000000000000000000000000';
process.env.FEISHU_SYNC_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';
process.env.AI_PROVIDER = 'none';
process.env.ATTACHMENT_STORAGE = 'mock';

log('before require app.js');
let app, pool;
try {
  app = require(path.join(W, 'server', 'app.js'));
  ({ pool } = require(path.join(W, 'server', 'config', 'db.js')));
  log('app.js required OK');
} catch (e) {
  log('require failed: ' + (e && e.stack || e));
  process.exit(1);
}

(async () => {
  try {
    const r = await pool.query('SELECT current_database() db, inet_server_port() port');
    log('identity: ' + JSON.stringify(r.rows[0]));
    const http = require('http');
    const server = http.createServer(app);
    server.listen(15844, '127.0.0.1', () => log('listening 15844'));
  } catch (e) {
    log('identity/listen failed: ' + (e && e.stack || e));
    process.exit(1);
  }
})();

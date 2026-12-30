#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const W = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime';
const NM = path.join(W, 'server', 'node_modules');
const LOG = 'F:/hse-sprint13-fix01/logs/wp-f/bisect.log';
fs.writeFileSync(LOG, '');
const log = (m) => fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${m}\n`);

process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '55432'; process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix01_fgate'; process.env.DB_PASSWORD = 'x'; process.env.POSTGRES_PASSWORD = 'x';
process.env.JWT_SECRET = 'sprint11isolatedjwtsecret00000000000000000000000000000000000000';
process.env.JWT_REFRESH_SECRET = 'sprint11isolatedrefreshsecret000000000000000000000000';

const deps = ['express','pg','cors','helmet','jsonwebtoken','bcrypt','bcryptjs','multer','winston','ws','uuid','dotenv','compression','express-rate-limit'];
for (const d of deps) {
  try { require(path.join(NM, d)); log('dep OK ' + d); }
  catch (e) { log('dep FAIL ' + d + ' :: ' + (e && e.message)); }
}
log('third-party done');

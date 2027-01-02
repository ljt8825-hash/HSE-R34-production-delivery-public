'use strict';
process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55437';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_recheck_c_01';
process.env.DB_PASSWORD = 'local-trust-nonempty-placeholder';
const path = require('node:path');
const db = require(path.join('F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/server/config/db'));
const { pool } = db;
(async () => {
  await db.testConnection();
  const r = await pool.query(`SELECT username FROM users WHERE username LIKE 'RECHECKC%' OR username LIKE 'RECHECKCB%'`);
  console.log('runId users:', JSON.stringify(r.rows.map((x) => x.username)));
  const a = await pool.query(`SELECT count(*) n FROM users`);
  console.log('total users:', Number(a.rows[0].n));
  const t = {};
  for (const tname of ['hazards', 'hazard_record', 'rectification_task', 'review_record']) {
    const c = await pool.query(`SELECT count(*) n FROM ${tname}`);
    t[tname] = Number(c.rows[0].n);
  }
  console.log('table counts:', JSON.stringify(t));
  await pool.end();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

/* Seed a RUN_ID-scoped local test admin into the isolated test database only. */
const path = require('path');
const { createRequire } = require('module');
const SERVER = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/server';
const req = createRequire(path.join(SERVER, 'package.json'));
const { Client } = req('pg');
const bcrypt = req('bcryptjs');

const RUN_ID = process.env.RUN_ID || 'PCFE20270102A';
const USERNAME = `${RUN_ID}_admin`.toLowerCase();
const PASSWORD = '[REDACTED_LOCAL_TEST_PASSWORD]';

(async () => {
  const c = new Client({
    host: '127.0.0.1', port: 55437, user: 'postgres', password: '[REDACTED_LOCAL_PG_PLACEHOLDER]', database: process.env.DB_NAME || 'test_pcfe_01',
  });
  await c.connect();
  const hash = await bcrypt.hash(PASSWORD, 10);
  const existing = await c.query('SELECT id FROM public.users WHERE username=$1', [USERNAME]);
  if (existing.rowCount) {
    await c.query('UPDATE public.users SET password_hash=$2, role=\'admin\', is_active=true, is_deleted=false WHERE username=$1', [USERNAME, hash]);
  } else {
    await c.query(
      `INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted)
       VALUES ($1,$2,$3,'admin','安环管理部',true,false)`, [USERNAME, hash, 'PC前端验收管理员']);
  }
  const r = await c.query('SELECT id,username,real_name,role,is_active FROM public.users WHERE username=$1', [USERNAME]);
  console.log(JSON.stringify({ RUN_ID, PASSWORD, user: r.rows[0] }, null, 2));
  await c.end();
})().catch(e => { console.error(e); process.exit(1); });

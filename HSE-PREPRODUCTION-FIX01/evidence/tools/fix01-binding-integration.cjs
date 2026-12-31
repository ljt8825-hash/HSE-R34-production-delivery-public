'use strict';

/**
 * HSE-PREPRODUCTION-02-FIX01 / WP-D real PostgreSQL negative binding checks.
 * Local isolated PostgreSQL + synthetic data only. Never targets production.
 */

const path = require('path');
const { Client } = require(path.join('F:\\hse-preproduction-fix01', 'worktrees', 'code', 'server', 'node_modules', 'pg'));
const bcrypt = require(path.join('F:\\hse-preproduction-fix01', 'worktrees', 'code', 'server', 'node_modules', 'bcryptjs'));

const BASE = 'http://127.0.0.1:5699';
const DB = { host: '127.0.0.1', port: 55432, user: 'postgres', database: 'test_hse_fix01_api_01' };
const APPID = 'wx_local_fix01_mock';
const PASSWORD = 'Fix01Bind!2026Local';
const results = [];

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
}

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
  return { status: res.status, json, text };
}

async function bindWith(code, username) {
  const login = await req('POST', '/api/wechat-auth/login', { code });
  const ticket = login.json && login.json.data && login.json.data.bindTicket;
  const bind = await req('POST', '/api/wechat-auth/bind', { bindTicket: ticket, username, password: PASSWORD });
  return { login, bind, ticket };
}

async function main() {
  const db = new Client(DB);
  await db.connect();
  const hash = bcrypt.hashSync(PASSWORD, 10);
  await db.query('BEGIN');
  await db.query(`DELETE FROM wechat_user_bindings WHERE openid IN ('mock_dup_phone','mock_stale_emp','mock_conflict_phone') OR user_id IN (9106,9107,9108,9109)`);
  await db.query(`DELETE FROM users WHERE id IN (9106,9107,9108,9109)`);
  await db.query(`DELETE FROM employee WHERE id IN (9006,9007,9008,9009)`);

  // A) Two active employees share the same phone; a user exists for one of them.
  await db.query(`INSERT INTO employee (id, employee_code, name, phone, is_deleted) VALUES
    (9006,'E9006','合成重复手机员工A','13900009006',false),
    (9007,'E9007','合成重复手机员工B','13900009006',false)`);
  await db.query(`INSERT INTO users (id, username, password_hash, real_name, role, department, phone, is_active, employee_id)
    VALUES (9106,'dup_phone_user',$1,'合成重复手机账号','employee','安环部','13900009006',true,9006)`, [hash]);

  // B) Active user account whose employee record is soft-deleted.
  await db.query(`INSERT INTO employee (id, employee_code, name, phone, is_deleted) VALUES
    (9008,'E9008','合停用员工','13900009008',true)`);
  await db.query(`INSERT INTO users (id, username, password_hash, real_name, role, department, phone, is_active, employee_id)
    VALUES (9107,'stale_emp_user',$1,'合成离职绑定账号','employee','安环部','13900009008',true,9008)`, [hash]);

  // C) Username account and separate phone-matching account collide for the same phone input.
  await db.query(`INSERT INTO employee (id, employee_code, name, phone, is_deleted) VALUES
    (9009,'E9009','合成冲突手机员工','13900009009',false)`);
  await db.query(`INSERT INTO users (id, username, password_hash, real_name, role, department, phone, is_active, employee_id) VALUES
    (9108,'13900009009',$1,'合成手机号用户名账号','employee','安环部','13900009009',true,NULL),
    (9109,'conflict_phone_user',$1,'合成手机员工账号','employee','安环部',NULL,true,9009)`, [hash]);
  await db.query('COMMIT');

  const dup = await bindWith('mock:dup_phone', '13900009006');
  const dupCount = (await db.query(`SELECT count(*)::int AS n FROM wechat_user_bindings WHERE openid='mock_dup_phone'`)).rows[0].n;
  check('duplicate_employee_phone_rejected_409_no_binding', dup.bind.status === 409 && dupCount === 0, { status: dup.bind.status, bindings: dupCount, message: dup.bind.json && dup.bind.json.message });

  const stale = await bindWith('mock:stale_emp', 'stale_emp_user');
  const staleCount = (await db.query(`SELECT count(*)::int AS n FROM wechat_user_bindings WHERE openid='mock_stale_emp'`)).rows[0].n;
  check('soft_deleted_employee_rejected_409_no_binding', stale.bind.status === 409 && stale.bind.json && stale.bind.json.errorCode === 'EMPLOYEE_DELETED' && staleCount === 0, { status: stale.bind.status, errorCode: stale.bind.json && stale.bind.json.errorCode, bindings: staleCount });

  const conflict = await bindWith('mock:conflict_phone', '13900009009');
  const conflictCount = (await db.query(`SELECT count(*)::int AS n FROM wechat_user_bindings WHERE openid='mock_conflict_phone'`)).rows[0].n;
  check('username_and_phone_account_collision_rejected_409_no_binding', conflict.bind.status === 409 && conflictCount === 0, { status: conflict.bind.status, bindings: conflictCount, message: conflict.bind.json && conflict.bind.json.message });

  await db.end();
  const failed = results.filter((r) => !r.ok);
  console.log(`SUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error('FATAL', e && e.stack ? e.stack : e); process.exitCode = 2; });

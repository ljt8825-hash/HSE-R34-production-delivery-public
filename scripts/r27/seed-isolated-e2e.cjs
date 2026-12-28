/* HSE-R27 isolated E2E fixture. Refuses any database not named test_hse_r27_*. */
'use strict';

const bcrypt = require('bcryptjs');
const { Client } = require('pg');

const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const TEST_PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const WECHAT_APPID = process.env.WX_MINIPROGRAM_APPID || 'wx95fb0d2562b4e5a3';

if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) {
  console.error('REFUSE: seed only allowed on isolated test_hse_r27_* database');
  process.exit(2);
}

const USERS = [
  { username: 'r27_reporter_a', role: 'manager', employeeId: 6693, realName: 'R27测试上报人A', department: 'R27测试属地A' },
  { username: 'r27_worker_a', role: 'grid_inspector', employeeId: 6694, realName: 'R27测试整改人A', department: 'R27测试属地A' },
  { username: 'r27_reviewer_a', role: 'hse_manager', employeeId: 6695, realName: 'R27测试复核人A', department: 'R27安全管理部' },
  { username: 'r27_manager_b', role: 'township_manager', employeeId: 6696, realName: 'R27测试属地B管理员', department: 'R27测试属地B' },
];
const MAPPINGS = [
  { employeeId: 6693, townshipCode: 'R27_TOWN_A' },
  { employeeId: 6694, townshipCode: 'R27_TOWN_A' },
  { employeeId: 6695, townshipCode: 'R27_TOWN_A' },
  { employeeId: 6696, townshipCode: 'R27_TOWN_B' },
];

(async () => {
  const client = new Client({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'hse_app',
    password: process.env.DB_PASSWORD || undefined,
    database: DB_NAME,
  });
  await client.connect();
  try {
    const cur = await client.query('SELECT current_database() AS db');
    if (cur.rows[0].db !== DB_NAME) throw new Error('connected database mismatch');

    const emp = await client.query('SELECT id, is_deleted FROM public.employee WHERE id = ANY($1::bigint[]) ORDER BY id', [USERS.map((u) => u.employeeId)]);
    if (emp.rows.length !== USERS.length || emp.rows.some((r) => r.is_deleted)) throw new Error('required test employees missing or deleted');

    const hash = await bcrypt.hash(TEST_PASSWORD, 4);
    await client.query('BEGIN');

    await client.query(`CREATE TABLE IF NOT EXISTS public.r04_employee_township_mapping (
      employee_id BIGINT NOT NULL,
      township_code VARCHAR(64) NOT NULL,
      project_code VARCHAR(64),
      grid_code VARCHAR(64),
      org_unit_id BIGINT,
      valid_from DATE NOT NULL DEFAULT DATE '2026-01-01',
      valid_to DATE,
      employment_status VARCHAR(20) NOT NULL DEFAULT 'active',
      review_status VARCHAR(20) NOT NULL DEFAULT 'approved',
      record_status VARCHAR(20) NOT NULL DEFAULT 'active'
    )`);
    await client.query('DELETE FROM public.r04_employee_township_mapping WHERE employee_id = ANY($1::bigint[])', [USERS.map((u) => u.employeeId)]);
    for (const m of MAPPINGS) {
      await client.query(
        `INSERT INTO public.r04_employee_township_mapping (employee_id, township_code, project_code, grid_code, valid_from, valid_to, employment_status, review_status, record_status)
         VALUES ($1, $2, 'R27_PROJECT', 'R27_GRID', DATE '2026-01-01', NULL, 'active', 'approved', 'active')`,
        [m.employeeId, m.townshipCode]
      );
    }

    await client.query('DELETE FROM public.wechat_user_bindings WHERE openid = $1 AND appid = $2', ['r27-test-openid-worker', WECHAT_APPID]);
    await client.query('DELETE FROM public.login_attempts WHERE username = ANY($1::text[])', [USERS.map((u) => u.username)]);
    await client.query('DELETE FROM public.users WHERE username = ANY($1::text[])', [USERS.map((u) => u.username)]);

    const userIds = {};
    for (const u of USERS) {
      const r = await client.query(
        `INSERT INTO public.users (username, password_hash, real_name, role, department, phone, is_active, employee_id)
         VALUES ($1, $2, $3, $4, $5, NULL, true, $6) RETURNING id`,
        [u.username, hash, u.realName, u.role, u.department, u.employeeId]
      );
      userIds[u.username] = r.rows[0].id;
    }

    // Miniprogram channel fixture: active binding with bound_at earlier than issued JWT iat
    await client.query(
      `INSERT INTO public.wechat_user_bindings (appid, openid, unionid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
       VALUES ($1, $2, NULL, $3, $4, 'active', 'admin_manual', now() - interval '1 hour', now() - interval '1 hour')`,
      [WECHAT_APPID, 'r27-test-openid-worker', userIds['r27_worker_a'], 6694]
    );

    await client.query('COMMIT');
    console.log(JSON.stringify({ ok: true, database: DB_NAME, users: Object.keys(userIds), userIds, mapping: MAPPINGS, wechatBinding: { appid: WECHAT_APPID, openid: 'r27-test-openid-worker' }, tableForEnv: 'r04_employee_township_mapping' }, null, 2));
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_e) { /* ignore */ }
    console.error('SEED_FAILED:', e && e.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})();

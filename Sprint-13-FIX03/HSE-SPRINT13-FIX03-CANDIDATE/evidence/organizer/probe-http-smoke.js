'use strict';
/**
 * FIX03 organizer HTTP smoke (isolated PG 55435 / test_hse_fix03_wpb, Express 15865),
 * 补齐 WP-A 报告 §7 缺口 1：自动考核关闭态 HTTP 在线层断言。
 */
const path = require('path');
const fs = require('fs');

const SERVER_DIR = process.env.FIX03_SMOKE_SERVER_DIR || 'F:\\hse-sprint13-fix03-gate\\worktrees\\candidate\\server';
const { Pool } = require(path.join(SERVER_DIR, 'node_modules', 'pg'));
const BASE = process.env.HSE_BASE_URL || 'http://127.0.0.1:15865';
const PG = { host: '127.0.0.1', port: 55435, user: 'postgres', database: 'test_hse_fix03_wpb' };
const PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
const OUT = process.env.FIX03_SMOKE_OUT || path.join(__dirname, 'http-smoke-result.json');

const TABLES = ['hse_assessment_deduction', 'hse_assessment_event_log', 'hse_assessment_target',
  'hse_assessment_score', 'hse_assessment_audit_log', 'hse_responsibility_chain', 'sys_operation_log'];

async function http(method, p, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, body: json };
}

async function snapshot(pool) {
  const snap = {};
  for (const t of TABLES) {
    try {
      const c = await pool.query(`SELECT count(*)::bigint AS n FROM ${t}`);
      const h = await pool.query(`SELECT md5(coalesce(string_agg(t::text, E'\n' ORDER BY id), '')) AS h FROM ${t} t`);
      snap[t] = { count: Number(c.rows[0].n), hash: h.rows[0].h };
    } catch (e) {
      snap[t] = { error: String(e.message) };
    }
  }
  return snap;
}

(async () => {
  const pool = new Pool(PG);
  const result = { startedAt: new Date().toISOString(), base: BASE, pg: PG, cases: [], fingerprint: {} };
  let pass = 0, fail = 0;
  function assert(name, cond, detail) {
    result.cases.push({ name, ok: !!cond, detail });
    if (cond) pass++; else fail++;
  }

  // login
  const login = async (username) => {
    const r = await http('POST', '/api/auth/login', null, { username, password: PASSWORD });
    return { status: r.status, token: r.body && r.body.data && r.body.data.token, code: r.body && r.body.code };
  };
  const admin = await login('wpb03_admin');
  const inspector = await login('wpb03_inspector');
  const townA = await login('wpb03_townA');
  const mgrBound = await login('wpb03_mgr_bound');
  const mgrUnbound = await login('wpb03_mgr_unbound');
  assert('login admin', admin.status === 200 && !!admin.token, { status: admin.status, tokenPresent: !!admin.token });
  assert('login inspector', inspector.status === 200 && !!inspector.token, inspector.status);
  assert('login townA', townA.status === 200 && !!townA.token, townA.status);
  assert('login mgrBound', mgrBound.status === 200 && !!mgrBound.token, mgrBound.status);
  assert('login mgrUnbound', mgrUnbound.status === 200 && !!mgrUnbound.token, mgrUnbound.status);

  const t0 = await snapshot(pool);

  // 1) 关闭态 LIVE execute -> 403 AUTO_ASSESSMENT_DISABLED（即使请求体携带伪装参数）
  const ep = '/api/hse/assessment-monthly/scoring/execute';
  const r1 = await http('POST', ep, admin.token, { cycle_id: 1 });
  assert('execute gate-disabled -> 403 AUTO_ASSESSMENT_DISABLED',
    r1.status === 200 && r1.body && r1.body.code === 403 && r1.body.data && r1.body.data.errorCode === 'AUTO_ASSESSMENT_DISABLED', r1);

  const r2 = await http('POST', ep, admin.token, {
    cycle_id: 1, executionMode: 'backfill', execution_mode: 'backfill', backfill: true, historical: true, force: true,
  });
  assert('execute with forged executionMode/backfill params still -> 403 AUTO_ASSESSMENT_DISABLED',
    r2.status === 200 && r2.body && r2.body.code === 403 && r2.body.data && r2.body.data.errorCode === 'AUTO_ASSESSMENT_DISABLED', r2);

  // 2) backfill 受信入口：非白名单角色 403；白名单角色缺业务来源 400；空白来源 400；不存在的周期 404（授权通过后校验）
  const bp = '/api/hse/assessment-monthly/scoring/backfill';
  const r3 = await http('POST', bp, inspector.token, { cycle_id: 1, business_source: 'smoke' });
  assert('backfill inspector -> 403', r3.status === 403, r3);
  const r4 = await http('POST', bp, townA.token, { cycle_id: 1, business_source: 'smoke' });
  assert('backfill township_manager -> 403', r4.status === 403, r4);
  const r5 = await http('POST', bp, admin.token, { cycle_id: 1 });
  assert('backfill admin missing business_source -> 400 BACKFILL_BUSINESS_SOURCE_REQUIRED',
    r5.status === 200 && r5.body && r5.body.code === 400 && r5.body.data && r5.body.data.errorCode === 'BACKFILL_BUSINESS_SOURCE_REQUIRED', r5);
  const r6 = await http('POST', bp, admin.token, { cycle_id: 1, business_source: '   ' });
  assert('backfill admin blank business_source -> 400 BACKFILL_BUSINESS_SOURCE_REQUIRED', r6.status === 200 && r6.body && r6.body.code === 400 && r6.body.data && r6.body.data.errorCode === 'BACKFILL_BUSINESS_SOURCE_REQUIRED', r6);
  const r7 = await http('POST', bp, admin.token, { cycle_id: 999999, business_source: 'FIX03 HTTP smoke 不存在的周期', executionMode: 'live' });
  assert('backfill admin authorized with nonexistent cycle -> 404 (授权通过后周期校验，不泄漏500)',
    r7.status === 200 && r7.body && r7.body.code === 404, r7);
  const r8 = await http('POST', bp, mgrBound.token, { cycle_id: 999999, business_source: 'FIX03 HTTP smoke 绑定监督角色' });
  assert('backfill bound hse_manager -> 404 (route+service allow then cycle missing)', r8.status === 200 && r8.body && r8.body.code === 404, r8);
  const r9 = await http('POST', bp, mgrUnbound.token, { cycle_id: 999999, business_source: 'FIX03 HTTP smoke 未绑定监督角色' });
  assert('backfill unbound hse_manager -> not 200/500 (口径: route/service暂未按组织解析)',
    r9.status === 200 && r9.body && [403, 404].includes(r9.body.code), r9);

  // 3) 未认证请求 401
  const r10 = await http('POST', ep, null, { cycle_id: 1 });
  assert('execute no token -> 401', r10.status === 401, r10);
  const r11 = await http('POST', bp, null, { cycle_id: 1, business_source: 'x' });
  assert('backfill no token -> 401', r11.status === 401, r11);

  const t1 = await snapshot(pool);
  const changes = [];
  for (const t of TABLES) {
    if (JSON.stringify(t0[t]) !== JSON.stringify(t1[t])) changes.push({ table: t, before: t0[t], after: t1[t] });
  }
  result.fingerprint = { t0, t1, changes, noChange: changes.length === 0 };
  assert('rejected HTTP requests caused zero DB writes (assessment tables unchanged)', changes.length === 0, changes);

  result.summary = { assertions: pass + fail, passed: pass, failed: fail, allPass: fail === 0 };
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf8');
  await pool.end();
  console.log(JSON.stringify(result.summary));
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });

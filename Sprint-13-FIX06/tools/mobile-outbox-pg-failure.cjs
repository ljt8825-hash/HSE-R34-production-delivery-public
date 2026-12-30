'use strict';
// FIX05 WP-B 真实隔离 PG 验证：Outbox 写入失败时业务写入同步回滚；并发/重复提交幂等。
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { Pool } = require('F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/pg');
const jwt = require('F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/jsonwebtoken');
const BASE = process.env.FIX05_BASE || 'http://127.0.0.1:15875';
const DB = process.env.FIX05_DB || 'test_hse_fix06_http';
const OUT = process.env.FIX05_OUT || 'F:/hse-sprint13-fix06/evidence/mobile-outbox-pg-failure.json';
const pool = new Pool({ host: '127.0.0.1', port: 55433, user: 'postgres', database: DB });

function req(method, p, token, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const u = new URL(BASE + p);
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname, method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let parsed = b; try { parsed = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: parsed }); });
    });
    r.on('error', reject); r.write(data); r.end();
  });
}

(async () => {
  const stamp = Date.now();
  const clientRequestId = `fix05-rollback-${stamp}`;
  const source = `fix05-tx-rollback-${stamp}`;
  const token = jwt.sign({ id: 2, username: 'sprint10_admin', role: 'admin', realName: 'Sprint10 Admin', type: 'access' }, process.env.FIX05_JWT_SECRET, { expiresIn: '10m', jwtid: crypto.randomUUID() });
  const checks = [];
  const check = (name, ok, detail) => { checks.push({ name, ok: Boolean(ok), detail }); };
  try {
    await pool.query(`CREATE OR REPLACE FUNCTION public.fix05_fail_outbox_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.aggregate_type = 'hazard' AND NEW.payload->>'action' = 'mobile_submit' AND NEW.payload->>'source' = '${source}' THEN
          RAISE EXCEPTION 'fix05 simulated outbox failure' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
      END $$`);
    await pool.query('DROP TRIGGER IF EXISTS trg_fix05_fail_outbox_test ON public.pg_sync_outbox');
    await pool.query('CREATE TRIGGER trg_fix05_fail_outbox_test BEFORE INSERT ON public.pg_sync_outbox FOR EACH ROW EXECUTE FUNCTION public.fix05_fail_outbox_test()');

    const failed = await req('POST', '/api/mobile/v1/hazard/submit', token, { client_request_id: clientRequestId, description: 'FIX05 事务回滚验证：Outbox 失败不得留下业务行', location: '测试路口', source });
    check('outbox_failure_http_500', failed.status === 500, { status: failed.status });
    const h1 = await pool.query('SELECT count(*)::int AS n FROM public.hazards WHERE client_request_id=$1', [clientRequestId]);
    const o1 = await pool.query("SELECT count(*)::int AS n FROM public.pg_sync_outbox WHERE aggregate_type='hazard' AND payload->>'source'=$1", [source]);
    check('hazard_rolled_back_zero_rows', h1.rows[0].n === 0, h1.rows[0]);
    check('outbox_rolled_back_zero_rows', o1.rows[0].n === 0, o1.rows[0]);

    await pool.query('DROP TRIGGER trg_fix05_fail_outbox_test ON public.pg_sync_outbox');
    const ok1 = await req('POST', '/api/mobile/v1/hazard/submit', token, { client_request_id: clientRequestId, description: 'FIX05 重试：Outbox 正常后创建', location: '测试路口', source });
    const ok2 = await req('POST', '/api/mobile/v1/hazard/submit', token, { client_request_id: clientRequestId, description: '重复提交' });
    check('retry_submit_ok', ok1.status === 200 && ok1.body && ok1.body.success === true, { status: ok1.status, id: ok1.body && (ok1.body.hazardId || ok1.body.record_id) });
    check('retry_submit_idempotent', ok2.status === 200 && ok2.body && ok2.body.idempotent === true, { status: ok2.status, idempotent: ok2.body && ok2.body.idempotent });
    const h2 = await pool.query('SELECT count(*)::int AS n FROM public.hazards WHERE client_request_id=$1', [clientRequestId]);
    const o2 = await pool.query("SELECT aggregate_id, array_agg(sync_revision ORDER BY sync_revision) AS revs, count(*)::int AS n FROM public.pg_sync_outbox WHERE aggregate_type='hazard' AND payload->>'source'=$1 GROUP BY aggregate_id", [source]);
    check('hazard_single_row_after_retry', h2.rows[0].n === 1, h2.rows[0]);
    check('outbox_single_rev1_after_retry', o2.rows.length === 1 && o2.rows[0].n === 1 && Number(o2.rows[0].revs[0]) === 1, o2.rows[0] || null);

    const out = { checkedAt: new Date().toISOString(), database: DB, allPass: checks.every((c) => c.ok), checks };
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    if (!out.allPass) process.exitCode = 1;
  } finally {
    await pool.query('DROP TRIGGER IF EXISTS trg_fix05_fail_outbox_test ON public.pg_sync_outbox').catch(() => {});
    await pool.query('DROP FUNCTION IF EXISTS public.fix05_fail_outbox_test()').catch(() => {});
    await pool.end();
  }
})().catch((e) => { console.error('FATAL', e && e.message); process.exit(1); });

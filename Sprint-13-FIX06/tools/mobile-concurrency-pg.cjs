'use strict';

/**
 * FIX06 WP-A 隐患状态机真实 PostgreSQL 并发与异常专项。
 * 不 mock 数据库：使用隔离 PostgreSQL 17 + 真实 Row Lock / 事务 / 触发器 / pg_terminate_backend。
 */
const fs = require('fs');
const path = require('path');
const { Pool } = require('F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/pg');
const svc = require('F:/hse-sprint13-fix06/worktrees/candidate/server/services/mobileV1OpsService');

const DB = process.env.FIX06_DB || 'test_hse_fix06_iso';
const OUT = process.argv[2] || 'F:/hse-sprint13-fix06/evidence/concurrency-pg.json';
const pool = new Pool({ host: '127.0.0.1', port: 55433, user: 'postgres', database: DB });
pool.on('error', () => {});
const interruptPool = new Pool({ host: '127.0.0.1', port: 55433, user: 'postgres', database: DB, max: 1, application_name: 'fix06_interrupt' });
interruptPool.on('error', () => {});

const ADMIN1 = { userId: 1, employeeId: 1, employeeName: 'FIX06 Admin-1', role: 'admin' };
const ADMIN2 = { userId: 2, employeeId: 1, employeeName: 'FIX06 Admin-2', role: 'admin' };
const FIXER = { userId: 1, employeeId: 1, employeeName: 'FIX06 Fixer-E001', role: 'worker' };
const NON_ASSIGNEE = { userId: 9001, employeeId: 2, employeeName: 'FIX06 Worker-E002', role: 'worker' };

let seq = 0;
const results = [];
function assert(cond, message) { if (!cond) throw new Error('ASSERT_FAILED: ' + message); }
function uid(tag) { seq += 1; return `fix06-${tag}-${Date.now()}-${seq}`; }

async function counts(hazardId) {
  const o = await pool.query("SELECT count(*)::int AS n FROM public.pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1", [hazardId]);
  const a = await pool.query("SELECT count(*)::int AS n FROM public.sys_operation_log WHERE module='hazards' AND target_type='hazard' AND target_id=$1", [hazardId]);
  const v = await pool.query('SELECT count(*)::int AS n FROM public.hazard_versions WHERE hazard_id=$1', [hazardId]);
  const h = await pool.query('SELECT id,status,assigned_to_employee_id,assigned_by_employee_id,review_result,rectify_note,is_deleted FROM public.hazards WHERE id=$1', [hazardId]);
  return { outbox: o.rows[0].n, audit: a.rows[0].n, versions: v.rows[0].n, hazard: h.rows[0] };
}

async function submitted(tag) {
  const out = await svc.submitHazard(pool, ADMIN1, { client_request_id: uid(tag), description: `FIX06 ${tag} 并发专项`, location: '测试路口' });
  assert(out.ok && out.data && out.data.record_id, `submit ${tag}: ${JSON.stringify(out)}`);
  return Number(out.data.record_id);
}

async function assign(hid, actor = ADMIN1, code = 'SP10-E001') {
  return svc.assignHazard(pool, actor, { record_id: hid, assignee_code: code, note: 'FIX06 assign' });
}
async function rectify(hid, actor = FIXER) {
  return svc.rectifyHazard(pool, actor, { record_id: hid, note: 'FIX06 rectify', photo_tokens: ['cos://fix06/a.jpg'] });
}
async function review(hid, actor = ADMIN1, action = 'pass', comment = 'FIX06 review') {
  return svc.reviewHazard(pool, actor, { record_id: hid, action, comment });
}

async function setupControl() {
  await pool.query(`CREATE TABLE IF NOT EXISTS public.fix06_test_control (kind text NOT NULL, hazard_id bigint NOT NULL)`);
  await pool.query(`CREATE OR REPLACE FUNCTION public.fix06_outbox_fail_fn() RETURNS trigger AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM public.fix06_test_control c WHERE c.kind='outbox' AND c.hazard_id = NULLIF(NEW.payload->>'hazardId','')::bigint) THEN
        RAISE EXCEPTION 'FIX06_FORCED_OUTBOX_FAILURE';
      END IF;
      IF EXISTS (SELECT 1 FROM public.fix06_test_control c WHERE c.kind='sleep' AND c.hazard_id = NULLIF(NEW.payload->>'hazardId','')::bigint) THEN
        PERFORM pg_sleep(5);
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await pool.query(`CREATE OR REPLACE FUNCTION public.fix06_outbox_commit_fail_fn() RETURNS trigger AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM public.fix06_test_control c WHERE c.kind='commit' AND c.hazard_id = NULLIF(NEW.payload->>'hazardId','')::bigint) THEN
        RAISE EXCEPTION 'FIX06_FORCED_COMMIT_FAILURE';
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await pool.query(`DROP TRIGGER IF EXISTS fix06_outbox_fail_trg ON public.pg_sync_outbox`);
  await pool.query(`CREATE TRIGGER fix06_outbox_fail_trg BEFORE INSERT ON public.pg_sync_outbox FOR EACH ROW EXECUTE FUNCTION public.fix06_outbox_fail_fn()`);
  await pool.query(`DROP TRIGGER IF EXISTS fix06_outbox_commit_fail_trg ON public.pg_sync_outbox`);
  await pool.query(`CREATE CONSTRAINT TRIGGER fix06_outbox_commit_fail_trg AFTER INSERT ON public.pg_sync_outbox DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fix06_outbox_commit_fail_fn()`);
}

async function run(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log('PASS', name);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log('FAIL', name, e.message);
  }
}

(async () => {
  await setupControl();
  await pool.query(`INSERT INTO public.users (id, username, password_hash, real_name, role, department, is_active)
    VALUES (9001, 'fix06_worker', 'x', 'FIX06 Worker', 'worker', '作业班组', true)
    ON CONFLICT (id) DO UPDATE SET role='worker', department='作业班组', is_active=true`);

  await run('A1_two_admins_concurrent_review_same_hazard', async () => {
    const hid = await submitted('review');
    assert((await assign(hid)).ok, 'assign');
    assert((await rectify(hid)).ok, 'rectify');
    const base = await counts(hid);
    const [r1, r2] = await Promise.all([review(hid, ADMIN1, 'pass'), review(hid, ADMIN2, 'pass')]);
    const okCount = [r1, r2].filter((x) => x.ok).length;
    const conflictCount = [r1, r2].filter((x) => !x.ok && x.code === 'INVALID_STATE').length;
    const after = await counts(hid);
    assert(okCount === 1 && conflictCount === 1, `expected one success one 409, got ${JSON.stringify([r1, r2])}`);
    assert(after.hazard.status === 'closed' && after.hazard.review_result === '通过', 'final status closed');
    assert(after.outbox === base.outbox + 1 && after.audit === base.audit + 1 && after.versions === base.versions + 1, 'side effects exactly +1');
    return { status: after.hazard.status, okCount, conflictCount, before: base, after };
  });

  await run('A2_two_admins_concurrent_assign_same_hazard', async () => {
    const hid = await submitted('assign');
    const base = await counts(hid);
    const [r1, r2] = await Promise.all([assign(hid, ADMIN1, 'SP10-E001'), assign(hid, ADMIN2, 'SP10-E002')]);
    const ok = [r1, r2].filter((x) => x.ok);
    const conflict = [r1, r2].filter((x) => !x.ok && x.code === 'INVALID_STATE');
    const after = await counts(hid);
    assert(ok.length === 1 && conflict.length === 1, `expected one success one 409, got ${JSON.stringify([r1, r2])}`);
    const winnerCode = ok[0].data.item.rectifierId;
    const expectedEmp = winnerCode === 'SP10-E001' ? 1 : 2;
    assert(Number(after.hazard.assigned_to_employee_id) === expectedEmp, 'final assignee equals winner');
    assert(after.hazard.status === 'processing', 'status processing');
    assert(after.outbox === base.outbox + 1 && after.audit === base.audit + 1 && after.versions === base.versions + 1, 'side effects exactly +1');
    return { status: after.hazard.status, winnerCode, before: base, after };
  });

  await run('A3_rectify_vs_review_concurrent_race', async () => {
    const hid = await submitted('race');
    assert((await assign(hid)).ok, 'assign');
    const base = await counts(hid);
    const [rr, rv] = await Promise.all([rectify(hid), review(hid, ADMIN1, 'pass')]);
    assert(rr.ok, `rectify should succeed: ${JSON.stringify(rr)}`);
    const after = await counts(hid);
    const okCount = [rr, rv].filter((x) => x.ok).length;
    if (rv.ok) {
      assert(after.hazard.status === 'closed', 'if review won after rectify -> closed');
    } else {
      assert(rv.code === 'INVALID_STATE', 'review before rectify must 409');
      assert(after.hazard.status === 'pending_review', 'rectify only -> pending_review');
    }
    assert(after.outbox === base.outbox + okCount && after.audit === base.audit + okCount && after.versions === base.versions + okCount, 'side effects match success count');
    return { reviewOk: rv.ok, status: after.hazard.status, okCount, before: base, after };
  });

  await run('A4_duplicate_submit_same_client_request_id', async () => {
    const cid = uid('dup');
    const payload = { client_request_id: cid, description: 'FIX06 并发重复提交', location: '测试路口' };
    const [r1, r2] = await Promise.all([svc.submitHazard(pool, ADMIN1, payload), svc.submitHazard(pool, ADMIN1, payload)]);
    assert(r1.ok && r2.ok, `both idempotent ok: ${JSON.stringify([r1, r2])}`);
    const ids = [r1.data.record_id, r2.data.record_id];
    const flags = [r1.data.idempotent, r2.data.idempotent].sort();
    assert(ids[0] === ids[1], 'same hazard id');
    assert(JSON.stringify(flags) === JSON.stringify([false, true]), `idempotent flags ${JSON.stringify(flags)}`);
    const cnt = await pool.query('SELECT count(*)::int AS n FROM public.hazards WHERE client_request_id=$1', [cid]);
    const c = await counts(Number(ids[0]));
    assert(cnt.rows[0].n === 1 && c.outbox === 1 && c.audit === 1 && c.versions === 1, 'exactly one row/outbox/audit/version');
    return { hazardId: ids[0], flags, rowCount: cnt.rows[0].n, counts: c };
  });

  await run('A5_closed_hazard_operations_rejected', async () => {
    const hid = await submitted('closed');
    assert((await assign(hid)).ok, 'assign');
    assert((await rectify(hid)).ok, 'rectify');
    assert((await review(hid, ADMIN1, 'pass')).ok, 'close');
    const base = await counts(hid);
    const [ra, rr, rv] = await Promise.all([assign(hid), rectify(hid), review(hid, ADMIN1, 'pass')]);
    assert(!ra.ok && ra.code === 'INVALID_STATE', 'assign closed 409');
    assert(!rr.ok && rr.code === 'INVALID_STATE', 'rectify closed 409');
    assert(!rv.ok && rv.code === 'INVALID_STATE', 'review closed 409');
    const after = await counts(hid);
    assert(after.hazard.status === 'closed' && after.outbox === base.outbox && after.audit === base.audit && after.versions === base.versions, 'no side effects');
    return { before: base, after, responses: [ra.code, rr.code, rv.code] };
  });

  await run('A6_unauthorized_concurrent_operations_rejected', async () => {
    const hid = await submitted('auth');
    assert((await assign(hid)).ok, 'assign to E001');
    assert((await rectify(hid)).ok, 'rectify');
    const base = await counts(hid);
    const [rReview1, rReview2, rAssign, rRectify] = await Promise.all([
      review(hid, NON_ASSIGNEE, 'pass'),
      review(hid, NON_ASSIGNEE, 'reject', '越权退回'),
      assign(hid, NON_ASSIGNEE, 'SP10-E002'),
      rectify(hid, NON_ASSIGNEE),
    ]);
    for (const r of [rReview1, rReview2, rAssign]) assert(!r.ok && r.status === 403, `expected 403 got ${JSON.stringify(r)}`);
    assert(!rRectify.ok && (rRectify.status === 403 || rRectify.status === 409), `expected unauthorized/state rejection got ${JSON.stringify(rRectify)}`);
    const after = await counts(hid);
    assert(after.hazard.status === 'pending_review' && after.outbox === base.outbox && after.audit === base.audit && after.versions === base.versions, 'no unauthorized writes');
    return { codes: [rReview1.code, rReview2.code, rAssign.code, rRectify.code], before: base, after };
  });

  await run('A7_outbox_failure_rolls_back_all', async () => {
    const hid = await submitted('outboxfail');
    const base = await counts(hid);
    await pool.query("INSERT INTO public.fix06_test_control(kind,hazard_id) VALUES ('outbox',$1)", [hid]);
    let failed = false;
    try { await assign(hid); } catch (e) { failed = /FIX06_FORCED_OUTBOX_FAILURE/.test(e.message); }
    assert(failed, 'assign should fail on outbox trigger');
    const afterFail = await counts(hid);
    assert(afterFail.hazard.status === 'discovered' && afterFail.hazard.assigned_to_employee_id == null, 'hazard unchanged');
    assert(afterFail.outbox === base.outbox && afterFail.audit === base.audit && afterFail.versions === base.versions, 'outbox/audit/version rolled back');
    await pool.query("DELETE FROM public.fix06_test_control WHERE kind='outbox' AND hazard_id=$1", [hid]);
    const retry = await assign(hid);
    assert(retry.ok, 'retry after removing failure');
    const afterRetry = await counts(hid);
    assert(afterRetry.hazard.status === 'processing' && afterRetry.outbox === base.outbox + 1 && afterRetry.audit === base.audit + 1 && afterRetry.versions === base.versions + 1, 'retry commits all');
    return { before: base, afterFail, afterRetry };
  });

  await run('A8_commit_failure_rolls_back_all', async () => {
    const hid = await submitted('commitfail');
    const base = await counts(hid);
    await pool.query("INSERT INTO public.fix06_test_control(kind,hazard_id) VALUES ('commit',$1)", [hid]);
    let failed = false;
    try { await assign(hid); } catch (e) { failed = /FIX06_FORCED_COMMIT_FAILURE/.test(e.message); }
    assert(failed, 'assign should fail at deferred COMMIT trigger');
    const afterFail = await counts(hid);
    assert(afterFail.hazard.status === 'discovered' && afterFail.hazard.assigned_to_employee_id == null, 'hazard rolled back on commit failure');
    assert(afterFail.outbox === base.outbox && afterFail.audit === base.audit && afterFail.versions === base.versions, 'outbox/audit/version rolled back at commit failure');
    await pool.query("DELETE FROM public.fix06_test_control WHERE kind='commit' AND hazard_id=$1", [hid]);
    const retry = await assign(hid);
    assert(retry.ok, 'retry after commit failure');
    return { before: base, afterFail, retryOk: retry.ok };
  });

  await run('A9_db_connection_interrupted_rolls_back_all', async () => {
    const hid = await submitted('conncut');
    const base = await counts(hid);
    await pool.query("INSERT INTO public.fix06_test_control(kind,hazard_id) VALUES ('sleep',$1)", [hid]);
    const op = svc.assignHazard(interruptPool, ADMIN1, { record_id: hid, assignee_code: 'SP10-E001', note: 'FIX06 interrupt' }).then((r) => ({ ok: true, r })).catch((e) => ({ ok: false, err: e.message }));
    let pid = null;
    for (let i = 0; i < 50 && !pid; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const q = await pool.query("SELECT pid FROM pg_stat_activity WHERE application_name='fix06_interrupt' AND state='active'");
      if (q.rows[0]) pid = q.rows[0].pid;
    }
    assert(pid, 'operation backend should be active in trigger sleep');
    await pool.query('SELECT pg_terminate_backend($1)', [pid]);
    const out = await op;
    assert(!out.ok && /terminat|connection|connection terminated|server closed/i.test(out.err || ''), `connection interrupt should reject: ${JSON.stringify(out)}`);
    await pool.query("DELETE FROM public.fix06_test_control WHERE kind='sleep' AND hazard_id=$1", [hid]);
    await new Promise((r) => setTimeout(r, 200));
    const afterFail = await counts(hid);
    assert(afterFail.hazard.status === 'discovered' && afterFail.hazard.assigned_to_employee_id == null, 'hazard unchanged after disconnect');
    assert(afterFail.outbox === base.outbox && afterFail.audit === base.audit && afterFail.versions === base.versions, 'outbox/audit/version rolled back after disconnect');
    return { terminatedPid: pid, error: out.err, before: base, afterFail };
  }, interruptPool);

  await run('A10_old_state_replay_and_transition_conflict', async () => {
    const hid = await submitted('replay');
    assert((await assign(hid)).ok, 'assign');
    assert((await rectify(hid)).ok, 'rectify');
    const pending = await counts(hid);
    const staleAssign = await assign(hid);
    const staleRectify = await rectify(hid);
    assert(staleAssign.code === 'INVALID_STATE' && staleRectify.code === 'INVALID_STATE', 'stale assign/rectify rejected 409');
    const closed = await review(hid, ADMIN1, 'pass');
    assert(closed.ok, 'review pass');
    const afterClose = await counts(hid);
    const replayReview = await review(hid, ADMIN1, 'pass');
    assert(!replayReview.ok && replayReview.code === 'INVALID_STATE', 'replayed review rejected 409');
    const finalC = await counts(hid);
    assert(finalC.hazard.status === 'closed' && finalC.outbox === pending.outbox + 1 && finalC.audit === pending.audit + 1 && finalC.versions === pending.versions + 1, 'only one valid transition committed');
    return { pending, afterClose, final: finalC, replayCode: replayReview.code };
  });

  await run('A11_review_reject_then_state_conflict', async () => {
    const hid = await submitted('reject');
    assert((await assign(hid)).ok, 'assign');
    assert((await rectify(hid)).ok, 'rectify');
    const base = await counts(hid);
    const rej = await review(hid, ADMIN1, 'reject', 'FIX06 退回原因');
    assert(rej.ok, 'reject ok');
    const mid = await counts(hid);
    assert(mid.hazard.status === 'processing' && mid.hazard.review_result === '不通过', 'reject -> processing');
    const replayPass = await review(hid, ADMIN1, 'pass');
    assert(!replayPass.ok && replayPass.code === 'INVALID_STATE', 'stale pass after reject rejected 409');
    const end = await counts(hid);
    assert(end.outbox === base.outbox + 1 && end.audit === base.audit + 1 && end.versions === base.versions + 1 && end.hazard.status === 'processing', 'no side effect from rejected replay');
    return { before: base, mid, end, replayCode: replayPass.code };
  });

  await pool.query('DROP TRIGGER IF EXISTS fix06_outbox_fail_trg ON public.pg_sync_outbox');
  await pool.query('DROP TRIGGER IF EXISTS fix06_outbox_commit_fail_trg ON public.pg_sync_outbox');
  await pool.query('DELETE FROM public.fix06_test_control');
  await pool.end();
  await interruptPool.end();
  const passed = results.filter((r) => r.ok).length;
  const summary = { database: DB, total: results.length, passed, failed: results.length - passed, results };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ total: results.length, passed, failed: results.length - passed }));
  process.exit(results.length === passed ? 0 : 1);
})().catch((e) => { console.error('FATAL', e); process.exit(2); });

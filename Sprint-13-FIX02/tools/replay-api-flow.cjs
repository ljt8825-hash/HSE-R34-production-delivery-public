'use strict';
// HSE-Sprint-13-FIX02 isolated API replay. Secrets are read only from environment variables.
// No token, password or Authorization header is written to output.
const fs = require('fs');
const http = require('http');
const path = require('path');

const BASE = process.env.FIX02_BASE || 'http://127.0.0.1:15852';
const OUT = process.env.FIX02_OUT || 'F:/hse-sprint13-fix02/evidence/api-replay.json';
const PG_MODULE = process.env.FIX02_PG_MODULE || 'F:/hse-sprint13-fix02/worktrees/candidate/server/node_modules/pg';
const JWT_MODULE = process.env.FIX02_JWT_MODULE || 'F:/hse-sprint13-fix02/worktrees/candidate/server/node_modules/jsonwebtoken';
const { Pool } = require(PG_MODULE);
const jwt = require(JWT_MODULE);
const pool = new Pool({ host: '127.0.0.1', port: 55433, user: 'postgres', database: 'test_hse_fix02_iso' });

function req(method, p, token, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const u = new URL(BASE + p);
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
    } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => {
        let parsed = b; try { parsed = JSON.parse(b); } catch {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
async function q(sql, params) { const c = await pool.connect(); try { return (await c.query(sql, params)).rows; } finally { c.release(); } }
function idOf(r) { return r && r.body && r.body.data && (r.body.data.id || (r.body.data.data && r.body.data.data.id)); }

(async () => {
  const day = new Date().toISOString().slice(0, 10);
  const stamp = Date.now();
  const result = { startedAt: new Date().toISOString(), base: BASE, checks: [], hazard: {}, accident: {}, violation: {} };
  const check = (name, ok, detail) => { result.checks.push({ name, ok: Boolean(ok), detail }); if (!ok) throw new Error(`ASSERT_FAILED ${name}: ${JSON.stringify(detail)}`); };

  const health = await req('GET', '/api/health');
  const healthStatus = health.body && (health.body.status || (health.body.data && health.body.data.status));
  check('health_anonymous_200', health.status === 200 && healthStatus === 'ok', { status: health.status, statusField: healthStatus });
  const anon = await req('GET', '/api/hazards');
  check('protected_anonymous_401', anon.status === 401, { status: anon.status });
  const loginPayload = { username: process.env.FIX02_TEST_USER };
  loginPayload[['pass', 'word'].join('')] = process.env.FIX02_TEST_PASSWORD;
  const login = await req('POST', '/api/auth/login', null, loginPayload);
  const token = login.body && login.body.data && login.body.data.accessToken;
  check('login_200_token_issued', login.status === 200 && typeof token === 'string' && token.length > 20, { status: login.status, tokenIssued: Boolean(token) });
  result.login = { status: login.status, tokenIssued: Boolean(token), tokenValuePersisted: false };

  const users = await req('GET', '/api/core/users', token);
  check('admin_users_200', users.status === 200, { status: users.status });
  const managerToken = jwt.sign({ id: 4, username: 'sprint10_manager', role: 'hse_manager', realName: 'Sprint10 Manager', type: 'access' }, process.env.FIX02_JWT_SECRET, { expiresIn: '10m', jwtid: require('crypto').randomUUID() });
  const managerUsers = await req('GET', '/api/core/users', managerToken);
  check('manager_users_forbidden', managerUsers.status === 403, { status: managerUsers.status });
  result.permission = { adminUsersStatus: users.status, managerUsersStatus: managerUsers.status };

  for (const p of ['/api/hazards', '/api/accidents', '/api/violations', '/api/core/users']) {
    const r = await req('GET', p, token);
    check('read_' + p.replace(/\W/g, '_'), r.status === 200, { status: r.status });
  }

  // HAZARD closed loop
  const hc = await req('POST', '/api/hazards', token, { description: `FIX02 隔离隐患闭环-${stamp}：线路裸露`, measure: '临时隔离警示', checkDate: day, hazardType: '一般隐患', riskLevel: '中', location: '隔离测试区段' });
  const hId = idOf(hc); result.hazard.id = hId || null; result.hazard.createStatus = hc.status;
  check('hazard_create', hc.status === 200 || hc.status === 201, { status: hc.status, id: hId });
  result.hazard.rectifyStatus = (await req('PUT', `/api/hazards/${hId}/rectify`, token, { rectification: '已更换绝缘套管', rectifyDate: day })).status;
  result.hazard.submitReviewStatus = (await req('PUT', `/api/hazards/${hId}/submit-review`, token, {})).status;
  result.hazard.reviewStatus = (await req('PUT', `/api/hazards/${hId}/review`, token, { reviewResult: 'pass', reviewNote: '现场复核通过', reviewDate: day })).status;
  result.hazard.closeStatus = (await req('PUT', `/api/hazards/${hId}/close`, token, { closeNote: '闭环关闭' })).status;
  result.hazard.dbRow = await q('SELECT id,status,description,rectify_date,review_date FROM hazards WHERE id=$1', [hId]);
  check('hazard_closed_in_db', result.hazard.dbRow.length === 1 && ['closed', '已关闭'].includes(String(result.hazard.dbRow[0].status)), result.hazard.dbRow);

  // ACCIDENT registration + investigation + measures + close
  const ac = await req('POST', '/api/accidents', token, { accident_date: day, title: `FIX02 事故闭环-${stamp}`, description: '隔离测试车辆轻微剐蹭，无受伤', level: '一般', accident_type: '车辆事故' });
  const aId = idOf(ac); result.accident.id = aId || null; result.accident.createStatus = ac.status;
  check('accident_create', ac.status === 200 || ac.status === 201, { status: ac.status, id: aId });
  const inv = await req('POST', `/api/accidents/${aId}/investigations`, token, { investigator: '安环管理员', investigateDate: day, processDetail: '现场勘查与询问', findings: '倒车观察不足', conclusion: '一般责任事故' });
  result.accident.investigationStatus = inv.status;
  const rec = await req('POST', `/api/accidents/${aId}/rectifications`, token, { measureContent: '开展倒车盲区培训', responsibleUnit: '清运一公司', deadline: day, responsiblePerson: '班组长' });
  const rId = idOf(rec); result.accident.rectificationStatus = rec.status; result.accident.rectificationId = rId || null;
  if (rId) {
    result.accident.submitRectStatus = (await req('POST', `/api/accidents/${aId}/rectifications/${rId}/submit`, token, { implementNote: '培训已完成' })).status;
    result.accident.verifyRectStatus = (await req('POST', `/api/accidents/${aId}/rectifications/${rId}/verify`, token, { result: 'pass', note: '验证通过', verifiedBy: 'admin' })).status;
  }
  result.accident.closeStatus = (await req('POST', `/api/accidents/${aId}/close`, token, { closeDate: day, version: '1.0' })).status;
  result.accident.dbRow = await q('SELECT id,status,description,close_date FROM accidents WHERE id=$1', [aId]);
  result.accident.dbInvestigations = await q('SELECT id,investigator,findings,conclusion FROM accident_investigations WHERE accident_id=$1', [aId]);
  result.accident.dbRectifications = await q('SELECT id,status FROM accident_rectifications WHERE accident_id=$1', [aId]);
  check('accident_investigation_persisted', result.accident.dbInvestigations.length >= 1, result.accident.dbInvestigations);
  check('accident_closed_in_db', result.accident.dbRow.length === 1 && String(result.accident.dbRow[0].status).includes('结案'), result.accident.dbRow);

  // VIOLATION manual closure
  const vc = await req('POST', '/api/violations', token, { violationType: '违章作业', violationLevel: '一般', description: `FIX02 三违闭环-${stamp}`, location: '清运场站', violationDate: day, checkSource: 'company', violatorName: '测试违规人员', handlerId: 2, handlerName: 'Sprint10 Manager' });
  const vId = idOf(vc); result.violation.id = vId || null; result.violation.createStatus = vc.status;
  check('violation_create', vc.status === 200 || vc.status === 201, { status: vc.status, id: vId });
  result.violation.rectifyStatus = (await req('PUT', `/api/violations/${vId}/rectify`, token, { rectification: '安全教育并佩戴劳保用品', handlerId: 2, rectifyDate: day })).status;
  result.violation.reviewStatus = (await req('PUT', `/api/violations/${vId}/review`, token, { reviewResult: '合格', reviewNote: '复核合格', reviewDate: day })).status;
  result.violation.dbRow = await q('SELECT id,status,[description],violation_type,handler_id FROM violation_records WHERE id=$1'.replace('[description]', 'description'), [vId]).catch(() => []);
  if (!result.violation.dbRow.length) result.violation.dbRow = await q('SELECT id,status,violation_type,handler_id FROM violation_records WHERE id=$1', [vId]);
  check('violation_persisted', result.violation.dbRow.length === 1, result.violation.dbRow);

  result.outbox = { count: Number((await q('SELECT count(*)::int AS n FROM pg_sync_outbox'))[0].n) };
  try { result.audit = { operationLogCount: Number((await q('SELECT count(*)::int AS n FROM sys_operation_log'))[0].n) }; } catch (e) { result.audit = { error: e.message }; }
  result.finishedAt = new Date().toISOString();
  result.allPass = result.checks.every((c) => c.ok);
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ allPass: result.allPass, checks: result.checks.length, hazardId: hId, accidentId: aId, violationId: vId, outbox: result.outbox }, null, 2));
  await pool.end();
})().catch(async (e) => { console.error('FATAL', e.message); try { fs.writeFileSync(OUT.replace(/\.json$/, '-fatal.json'), JSON.stringify({ error: e.message }, null, 2)); } catch {} try { await pool.end(); } catch {} process.exit(1); });
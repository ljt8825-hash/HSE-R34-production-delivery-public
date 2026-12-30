// WP-E PC: real Express + PG three-business closure driver (API level, real writes, DB readback).
// Express isolated: 127.0.0.1:15843 ; PG isolated: 127.0.0.1:55432 / test_hse_fix01_pc
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Pool } = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/pg');

const BASE = 'http://127.0.0.1:15843';
const NET = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/net';
const DB = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/db';
fs.mkdirSync(NET, { recursive: true }); fs.mkdirSync(DB, { recursive: true });

const pool = new Pool({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'test_hse_fix01_pc' });

function req(method, p, token, body, raw) {
  return new Promise((resolve, reject) => {
    const data = body ? (raw ? body : JSON.stringify(body)) : null;
    const u = new URL(BASE + p);
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, headers: {
      'Content-Type': raw ? 'multipart/form-data' : 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data && !raw ? { 'Content-Length': Buffer.byteLength(data) } : {}),
    } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => {
        let parsed = b;
        try { parsed = JSON.parse(b); } catch {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

const day = new Date().toISOString().slice(0, 10);
const stamp = Date.now();
const result = { hazard: {}, accident: {}, violation: {}, attachment: {}, dbReadback: {} };

async function login(username, password) {
  const r = await req('POST', '/api/auth/login', null, { username, password });
  if (r.status !== 200 || !r.body.data) throw new Error(`login ${username} status=${r.status} body=${JSON.stringify(r.body).slice(0,200)}`);
  return r.body.data.accessToken;
}

async function dbReadback(sql, params) {
  const c = await pool.connect();
  try { const r = await c.query(sql, params); return r.rows; } finally { c.release(); }
}

(async () => {
  const token = await login('admin', 'admin123');
  result.tokenAcquired = true;

  // ---------- 1) HAZARD 隐患：登记 → 整改 → 提交复核 → 复核通过 → 关闭 ----------
  const h = result.hazard;
  const hCreate = await req('POST', '/api/hazards', token, {
    description: `WP-E FIX01 隐患闭环测试-${stamp}：作业现场电线裸露，需整改。`,
    measure: `WP-E FIX01 临时隔离警示，待整改。`,
    checkDate: day,
    hazardType: '一般隐患',
    riskLevel: '中',
    location: '宁津县城东区段',
  });
  h.create = { status: hCreate.status, body: hCreate.body };
  const hId = hCreate.body?.data?.id || hCreate.body?.data?.id;
  h.id = hId;

  if (hId) {
    h.rectify = (await req('PUT', `/api/hazards/${hId}/rectify`, token, { rectification: '已更换绝缘套管并重新包扎线路', rectifyDate: day })).status;
    h.submitReview = (await req('PUT', `/api/hazards/${hId}/submit-review`, token, {})).status;
    h.review = (await req('PUT', `/api/hazards/${hId}/review`, token, { reviewResult: 'pass', reviewNote: '复核现场已整改到位', reviewDate: day })).status;
    h.close = (await req('PUT', `/api/hazards/${hId}/close`, token, { closeNote: '隐患已闭环关闭' })).status;
    h.dbRow = await dbReadback('SELECT id, description, status, hazard_type, level, location, rectify_date, review_date, updated_at FROM hazards WHERE id=$1', [hId]);
  }

  // ---------- 2) ACCIDENT 事故：登记 → 调查记录 → 整改措施 → 提交 → 验证通过 → 结案 ----------
  const a = result.accident;
  const aCreate = await req('POST', '/api/accidents', token, {
    accident_date: day,
    title: `WP-E FIX01 事故闭环测试-${stamp}：环卫车辆倒车轻微剐蹭。`,
    description: `WP-E FIX01 事故闭环测试-${stamp}：作业车辆倒车轻微剐蹭，无人员受伤。`,
    level: '一般',
    accident_type: '车辆事故',
  });
  a.create = { status: aCreate.status, body: aCreate.body };
  const aId = aCreate.body?.data?.id;
  a.id = aId;

  if (aId) {
    a.investigation = (await req('POST', `/api/accidents/${aId}/investigations`, token, {
      investigator: '安环管理员', investigateDate: day,
      processDetail: '现场勘查、询问当事人、调取作业记录',
      findings: '倒车观察不足，责任明确', conclusion: '属一般责任事故',
    })).status;
    const rect = await req('POST', `/api/accidents/${aId}/rectifications`, token, {
      measureContent: '开展倒车盲区培训，加装倒车影像', responsibleUnit: '清运一公司', deadline: day, responsiblePerson: '班组长',
    });
    a.rectification = { status: rect.status, body: rect.body };
    const rId = rect.body?.data?.id;
    a.rectificationId = rId;
    if (rId) {
      a.submitRect = (await req('POST', `/api/accidents/${aId}/rectifications/${rId}/submit`, token, { implementNote: '培训已完成，影像已加装' })).status;
      a.verifyRect = (await req('POST', `/api/accidents/${aId}/rectifications/${rId}/verify`, token, { result: 'pass', note: '整改验证通过', verifiedBy: 'admin' })).status;
    }
    a.close = (await req('POST', `/api/accidents/${aId}/close`, token, { closeDate: day, version: '1.0' })).status;
    a.dbRow = await dbReadback('SELECT id, description, status, level, accident_type, close_date FROM accidents WHERE id=$1', [aId]);
    a.dbInvestigations = await dbReadback('SELECT id, investigator, investigate_date, findings, conclusion FROM accident_investigations WHERE accident_id=$1 AND is_deleted=false', [aId]);
    a.dbRectifications = await dbReadback('SELECT id, status, measure, responsible_team, verified_by FROM accident_rectifications WHERE accident_id=$1 AND is_deleted=false', [aId]);
  }

  // ---------- 3) VIOLATION 三违：登记 → 整改 → 复核 → 关闭 ----------
  const v = result.violation;
  const vCreate = await req('POST', '/api/violations', token, {
    violationType: '违章作业', violationLevel: '一般', description: `WP-E FIX01 三违闭环测试-${stamp}：未戴安全帽进入作业区。`,
    location: '清运场站', violationDate: day, checkSource: 'company',
    violatorName: '测试违规人员', handlerId: 2, handlerName: 'Sprint10 Manager',
  });
  v.create = { status: vCreate.status, body: vCreate.body };
  const vId = vCreate.body?.data?.id;
  v.id = vId;

  if (vId) {
    v.rectify = (await req('PUT', `/api/violations/${vId}/rectify`, token, { rectification: '已进行安全教育并佩戴劳保用品', handlerId: 2, rectifyDate: day })).status;
    v.review = (await req('PUT', `/api/violations/${vId}/review`, token, { reviewResult: '合格', reviewNote: '复核整改合格', reviewDate: day })).status;
    v.dbRow = await dbReadback('SELECT id, description, status, violation_type, violation_level, handler_id FROM violation_records WHERE id=$1', [vId]);
  }

  fs.writeFileSync(path.join(NET, 'api-closure.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ hId, aId, vId, h: h.create.status, a: a.create.status, v: v.create.status, hClose: h.close, aClose: a.close, vReview: v.review }, null, 2));
  await pool.end();
})().catch((e) => { console.error('FATAL', e.message); fs.writeFileSync(path.join(NET, 'api-closure-fatal.json'), JSON.stringify({ error: e.message, stack: e.stack }, null, 2)); process.exit(1); });

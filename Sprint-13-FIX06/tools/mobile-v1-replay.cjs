'use strict';
// FIX04 WP-C 小程序 Express v1 真实隔离 PG 联调回放。所有凭据只来自环境变量，不写入输出。
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const BASE = process.env.FIX04_BASE || 'http://127.0.0.1:15875';
const OUT = process.env.FIX04_OUT || 'F:/hse-sprint13-fix06/evidence/mobile-v1-replay.json';
const PG_MODULE = process.env.FIX04_PG_MODULE || 'F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/pg';
const JWT_MODULE = process.env.FIX04_JWT_MODULE || 'F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/jsonwebtoken';
const { Pool } = require(PG_MODULE);
const jwt = require(JWT_MODULE);
const pool = new Pool({ host: '127.0.0.1', port: 55433, user: 'postgres', database: process.env.FIX05_DB || 'test_hse_fix06_http' });

function req(method, p, token, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined && body !== null && !(body instanceof FormData) ? JSON.stringify(body) : null;
    const u = new URL(BASE + p);
    const headers = {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    };
    let payload = null;
    if (body instanceof FormData) {
      // Node 22 FormData -> multipart 手工序列化，避免额外依赖
      const boundary = '----fix04' + crypto.randomBytes(8).toString('hex');
      const parts = [];
      for (const [k, v] of body.entries()) {
        if (typeof v === 'string') {
          parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
        } else {
          parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${v.name || 'file.png'}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n`));
          parts.push(Buffer.from(v.arrayBuffer ? awaitBuffer(v) : v));
          parts.push(Buffer.from('\r\n'));
        }
      }
      parts.push(Buffer.from(`--${boundary}--\r\n`));
      payload = Buffer.concat(parts);
      headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
      headers['Content-Length'] = payload.length;
    } else if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
      payload = Buffer.from(data);
    }
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, headers }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => { let parsed = b; try { parsed = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: parsed }); });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}
function awaitBuffer(blob) { return Buffer.from(blob.arrayBuffer ? new Uint8Array() : []); }
async function toBuffer(blob) { return Buffer.from(await blob.arrayBuffer()); }
async function multipart(pathname, token, fields, file) {
  return new Promise((resolve, reject) => {
    const boundary = '----fix04' + crypto.randomBytes(8).toString('hex');
    const chunks = [];
    for (const [k, v] of Object.entries(fields)) chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
    chunks.push(file.buffer);
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
    const payload = Buffer.concat(chunks);
    const u = new URL(BASE + pathname);
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname, method: 'POST', headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': payload.length,
    } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let parsed = b; try { parsed = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: parsed }); }); });
    r.on('error', reject); r.write(payload); r.end();
  });
}
async function q(sql, params) { const c = await pool.connect(); try { return (await c.query(sql, params)).rows; } finally { c.release(); } }
function payloadData(r) { return r && r.body && (r.body.data || r.body); }

(async () => {
  const stamp = Date.now();
  const result = { startedAt: new Date().toISOString(), base: BASE, checks: [], hazard: {}, attachment: {} };
  const check = (name, ok, detail) => { result.checks.push({ name, ok: Boolean(ok), detail }); if (!ok) throw new Error(`ASSERT_FAILED ${name}: ${JSON.stringify(detail)}`); };
  const health = await req('GET', '/api/health');
  check('health_200_ok', health.status === 200 && (health.body?.data?.status === 'ok' || health.body?.status === 'ok'), { status: health.status });
  const anon = await req('GET', '/api/mobile/v1/me');
  check('mobile_me_anonymous_401', anon.status === 401, { status: anon.status });
  const token = jwt.sign({ id: 2, username: 'sprint10_admin', role: 'admin', realName: 'Sprint10 Admin', type: 'access' }, process.env.FIX04_JWT_SECRET, { expiresIn: '10m', jwtid: crypto.randomUUID() });
  const me = await req('GET', '/api/mobile/v1/me', token);
  check('mobile_me_200', me.status === 200 && (me.body?.success === true || me.body?.code === 0), { status: me.status });
  for (const p of ['/api/mobile/v1/roster', '/api/mobile/v1/org/subordinates', '/api/mobile/v1/hazard/list', '/api/mobile/v1/hazard/todos', '/api/mobile/v1/patrol/meta', '/api/mobile/v1/summary', '/api/mobile/v1/inbox']) {
    const r = await req('GET', p, token);
    check('get_' + p.replace(/\W/g, '_'), r.status === 200 && r.body && (r.body.success === true || r.body.code === 0), { status: r.status, code: r.body && r.body.code });
  }
  const tr = await req('POST', '/api/mobile/v1/training/list', token, {});
  check('training_list_200', tr.status === 200 && (tr.body?.success === true || tr.body?.code === 0), { status: tr.status, code: tr.body && tr.body.code });
  // 附件上传（mock 存储，验证 Multer/DB 元数据/授权接口）
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
  const up = await multipart('/api/mobile/v1/attachments', token, { slot: 'scene' }, { name: 'fix04-test.png', type: 'image/png', buffer: png });
  const attId = up.body?.data?.attachmentId || up.body?.data?.id;
  result.attachment = { status: up.status, attachmentId: attId || null };
  check('attachment_upload_201', up.status === 201 && up.body?.success === true && Boolean(attId), { status: up.status, bodyKeys: up.body && Object.keys(up.body) });
  const attUrl = await req('GET', `/api/mobile/v1/attachments/${attId}/url`, token);
  check('attachment_url_200', attUrl.status === 200 && attUrl.body?.success === true, { status: attUrl.status });

  // 隐患全流程（小程序 submit -> assign -> rectify -> review），真实 PG + 同事务 Outbox
  const submit = await req('POST', '/api/mobile/v1/hazard/submit', token, {
    client_request_id: `fix04-mobile-${stamp}`,
    description: `FIX04 小程序隐患闭环-${stamp}：井盖破损`,
    location: '福宁大街 12 号',
    township: '城关街道',
    category: '设施隐患',
    level: '一般隐患',
    source: '小程序上报',
  });
  const submitData = submit.body?.data || {};
  const hazardId = submitData.hazardId || submitData.record_id || submitData.item?.id || submitData.id;
  result.hazard.id = hazardId || null;
  check('mobile_hazard_submit_200', submit.status === 200 && Boolean(hazardId), { status: submit.status, code: submit.body && submit.body.code, id: hazardId });
  const dup = await req('POST', '/api/mobile/v1/hazard/submit', token, { client_request_id: `fix04-mobile-${stamp}`, description: '重复提交' });
  check('mobile_hazard_idempotent', dup.status === 200 && dup.body?.idempotent === true, { status: dup.status, idempotent: dup.body && dup.body.idempotent });
  const outboxAfterSubmit = await q("SELECT id, aggregate_id, sync_revision, event_type, status, payload FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 ORDER BY id", [Number(hazardId)]);
  result.hazard.outboxAfterSubmit = outboxAfterSubmit;
  check('mobile_hazard_outbox_submit_rev1', outboxAfterSubmit.length === 1 && Number(outboxAfterSubmit[0].sync_revision) === 1 && outboxAfterSubmit[0].status === 'pending', outboxAfterSubmit);

  const assign = await req('POST', '/api/mobile/v1/hazard/assign', token, { record_id: String(hazardId), assignee_id: '1', note: '请班组立即整改', deadline: new Date().toISOString().slice(0, 10) });
  check('mobile_hazard_assign_200', assign.status === 200 && (assign.body?.success === true || assign.body?.code === 0), { status: assign.status, code: assign.body && assign.body.code });
  const rectify = await req('POST', '/api/mobile/v1/hazard/rectify', token, { record_id: String(hazardId), note: '已更换破损井盖', photo_tokens: ['fix04-mobile-photo-token'] });
  check('mobile_hazard_rectify_200', rectify.status === 200 && (rectify.body?.success === true || rectify.body?.code === 0), { status: rectify.status, code: rectify.body && rectify.body.code });
  const review = await req('POST', '/api/mobile/v1/hazard/review', token, { record_id: String(hazardId), action: 'pass', comment: '现场复查通过' });
  check('mobile_hazard_review_200', review.status === 200 && (review.body?.success === true || review.body?.code === 0), { status: review.status, code: review.body && review.body.code });
  const dbRow = await q('SELECT id, status, description, submitter_user_id, assigned_to_employee_id FROM hazards WHERE id=$1', [Number(hazardId)]);
  result.hazard.dbRow = dbRow;
  check('mobile_hazard_closed_in_db', dbRow.length === 1 && ['closed', '已关闭'].includes(String(dbRow[0].status)), dbRow);
  const outboxAll = await q("SELECT id, aggregate_id, sync_revision, event_type, status, payload FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 ORDER BY id", [Number(hazardId)]);
  result.hazard.outboxAll = outboxAll;
  const revs = outboxAll.map((x) => Number(x.sync_revision));
  check('mobile_hazard_outbox_rev_chain_1_to_4', outboxAll.length === 4 && revs.join(',') === '1,2,3,4' && outboxAll.every((x) => x.status === 'pending' && x.event_type === 'upsert'), outboxAll);
  result.auditCount = Number((await q("SELECT count(*)::int AS n FROM sys_operation_log"))[0].n);
  result.finishedAt = new Date().toISOString();
  result.allPass = result.checks.every((c) => c.ok);
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ allPass: result.allPass, checks: result.checks.length, hazardId, outboxRevisions: revs, attachmentId: attId }, null, 2));
  await pool.end();
})().catch(async (e) => {
  console.error('FATAL', e.message);
  try { fs.writeFileSync(OUT.replace(/\.json$/, '-fatal.json'), JSON.stringify({ error: e.message }, null, 2)); } catch {}
  try { await pool.end(); } catch {}
  process.exit(1);
});
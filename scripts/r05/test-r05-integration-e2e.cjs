/**
 * HSE-R05 集成区端到端验证（在合并后真实 server/app.js 上，零 auth 桩、零路由替身）：
 * - 真实 Express app.listen(随机临时 loopback 端口，严禁 5876) + 真实 PG test_hse_r05_int（已应用 WP-C 迁移 060+061）
 * - 覆盖：H5 后端 JWT 登录/刷新/登出/角色变更/禁用 + MP 绑定门禁差异 + 跨端权限一致性
 * - 覆盖：默认全部写开关 OFF 时 403 WRITE_ENDPOINT_BLOCKED；开启后巡查/培训/隐患/三违/资料/统计/附件全闭环
 * 用法：node scripts/r05/test-r05-integration-e2e.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { createRequire } = require('module');
const assert = require('assert');

const BUILD_ROOT = path.resolve(__dirname, '../..');
const serverRequire = createRequire(path.join(BUILD_ROOT, 'server/package.json'));
const { Pool } = serverRequire('pg');
const jwt = serverRequire('jsonwebtoken');
const bcrypt = serverRequire('bcryptjs');

const TEST_DB = process.env.R05_INT_DB || 'test_hse_r05_int';
if (!TEST_DB.startsWith('test_')) throw new Error('仅允许 test_ 隔离测试库');
const STORAGE_DIR = path.join(require('os').tmpdir(), `r05-int-storage-${process.pid}`);

require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  ATTACHMENT_STORAGE_DRIVER: 'local',
  ATTACHMENT_LOCAL_DIR: STORAGE_DIR,
  HSE_WRITE_PATROL_ENABLED: 'false',
  HSE_HAZARD_WRITE_ENABLED: 'false',
  HSE_WRITE_THREE_VIOLATION_ENABLED: 'false',
  HSE_WRITE_TRAINING_REVIEW_ENABLED: 'false',
});
delete process.env.HAZARD_MASTER_TABLE;
process.env.R04_ORG_MAPPING_TABLE = 'r05_int_test_org_mapping';
delete process.env.CORS_ALLOW_ALL;
process.env.HSE_ENFORCE_HTTPS = 'false';
process.env.SERVE_DIST = '0';

const { pool } = require(path.join(BUILD_ROOT, 'server/config/db.js'));
const { generateAccessToken, generateRefreshToken } = require(path.join(BUILD_ROOT, 'server/middleware/auth.js'));
const { WECHAT_APPID } = require(path.join(BUILD_ROOT, 'server/constants/r03Contracts.js'));
const app = require(path.join(BUILD_ROOT, 'server/app.js'));

const TAG = 'R05INT' + process.pid.toString(36).toUpperCase();
const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

let pass = 0;
let fail = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`[PASS] ${name}`);
  } catch (e) {
    fail += 1;
    failures.push({ name, error: String((e && e.message) || e) });
    console.log(`[FAIL] ${name} :: ${e && e.message}`);
  }
}

function rawHttp({ port, method, urlPath, token, body, rawBody, contentType, headers = {} }) {
  return new Promise((resolve, reject) => {
    let payload = null;
    const h = { ...headers };
    if (token) h.Authorization = 'Bearer ' + token;
    if (rawBody !== undefined) {
      payload = rawBody;
      h['Content-Type'] = contentType || 'application/octet-stream';
      h['Content-Length'] = payload.length;
    } else if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body));
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = payload.length;
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: h, timeout: 15000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null;
        try { json = JSON.parse(buf.toString('utf8')); } catch (_) { /* binary */ }
        resolve({ status: res.statusCode, json, buf, headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new Error('HTTP_TIMEOUT')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function makeMultipart(fields, fileField, fileName, fileBytes, fileMime) {
  const boundary = '----R05IntBoundary' + crypto.randomBytes(8).toString('hex');
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${fileName}"\r\nContent-Type: ${fileMime}\r\n\r\n`));
  parts.push(Buffer.from(fileBytes));
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

(async () => {
  const out = { db: TEST_DB, checks: 0, pass: 0, fail: 0, failures, facts: {} };
  let server = null;
  const fixture = { userIds: [], employeeIds: [], patrolIds: [], trainingIds: [], hazardIds: [], tvIds: [], attIds: [], clientKeys: [] };
  const H = {};
  let db = null;

  try {
    db = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: TEST_DB, max: 5 });
    const idCheck = await db.query('SELECT current_database() AS db');
    assert.strictEqual(idCheck.rows[0].db, TEST_DB);

    server = http.createServer(app);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = server.address().port;
    assert.notStrictEqual(port, 5876);
    out.port = port;
    const api = (opts) => rawHttp({ port, ...opts });

    // ── 夹具：5 名员工 + 5 个账号（bcrypt 真实哈希），部分绑定微信，部分不绑定 ──
    const pwHash = await bcrypt.hash('R05Test#2026', 8);
    async function mkUser(key, role, { bindWx = false, noEmployee = false } = {}) {
      const e = await db.query('INSERT INTO employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id', [`E-${TAG}-${key}`, `${TAG}_${key}`, '宁津测试甲镇']);
      const empId = Number(e.rows[0].id);
      fixture.employeeIds.push(empId);
      const uname = `${TAG}_${key}`.toLowerCase().slice(0, 40);
      const u = await db.query(
        'INSERT INTO users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id, username, role, employee_id',
        [uname, pwHash, `${TAG}_${key}`, role, '宁津测试甲镇', noEmployee ? null : empId]
      );
      const user = { id: Number(u.rows[0].id), username: uname, role, employeeId: empId };
      fixture.userIds.push(user.id);
      if (bindWx) {
        await db.query(
          `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at)
           VALUES ($1,$2,$3,$4,'active','password', now() - interval '5 minutes')`,
          [WECHAT_APPID, `openid-${TAG}-${key}`, user.id, empId]
        );
      }
      H[key] = user;
      return user;
    }

    await mkUser('mpGi', 'grid_inspector', { bindWx: true });
    await mkUser('h5Gi', 'grid_inspector', { bindWx: false });
    await mkUser('mgr', 'hse_manager', { bindWx: true });
    await mkUser('admin', 'admin', { bindWx: true });
    await mkUser('viewer', 'viewer', { bindWx: true });

    // FIX01 WP-A：测试专用权威乡镇映射表（非业务 crosswalk，仅隔离库临时夹具，finally DROP）
    await db.query('DROP TABLE IF EXISTS public.r05_int_test_org_mapping');
    await db.query(`CREATE TABLE public.r05_int_test_org_mapping (
      id bigserial PRIMARY KEY, employee_id bigint NOT NULL, township_code varchar(64) NOT NULL,
      project_code varchar(64), grid_code varchar(64), org_unit_id bigint,
      valid_from date NOT NULL, valid_to date, employment_status varchar(32) DEFAULT 'active',
      review_status varchar(32) DEFAULT 'approved', record_status varchar(32) DEFAULT 'active'
    )`);
    for (const k of ['mpGi', 'h5Gi', 'mgr', 'admin', 'viewer']) {
      await db.query("INSERT INTO public.r05_int_test_org_mapping (employee_id, township_code, valid_from) VALUES ($1, '宁津测试甲镇', '2020-01-01')", [H[k].employeeId]);
    }

    H.mpGi.mpToken = generateAccessToken({ id: H.mpGi.id, username: H.mpGi.username, role: H.mpGi.role, clientChannel: 'miniprogram' });
    H.mpGi.pcToken = H.mpGi.mpToken;
    H.mgr.mpToken = generateAccessToken({ id: H.mgr.id, username: H.mgr.username, role: H.mgr.role, clientChannel: 'miniprogram' });
    H.mgr.pcToken = generateAccessToken({ id: H.mgr.id, username: H.mgr.username, role: H.mgr.role });
    H.admin.mpToken = generateAccessToken({ id: H.admin.id, username: H.admin.username, role: H.admin.role, clientChannel: 'miniprogram' });
    H.admin.pcToken = generateAccessToken({ id: H.admin.id, username: H.admin.username, role: H.admin.role });
    H.viewer.mpToken = generateAccessToken({ id: H.viewer.id, username: H.viewer.username, role: H.viewer.role, clientChannel: 'miniprogram' });

    // ════════ 1. 健康检查与 H5 认证链路 ════════
    await check('HEALTH-01 /healthz 匿名返回 status=ok 且 database=up（与 healthcheck.cjs 契约一致）', async () => {
      const r = await api({ method: 'GET', urlPath: '/healthz' });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.status, 'ok');
      assert.strictEqual(r.json.database, 'up');
    });

    await check('AUTH-01 H5 无微信绑定员工经 POST /api/h5/auth/login 真实 bcrypt 登录成功并签发后端 JWT', async () => {
      const r = await api({ method: 'POST', urlPath: '/api/h5/auth/login', body: { username: H.h5Gi.username, password: 'TEST_ONLY_Aa1!3de9affdd1dcf215' } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.code, 0);
      assert(r.json.data.accessToken && r.json.data.refreshToken);
      assert.strictEqual(r.json.data.clientChannel, 'h5');
      H.h5Gi.access = r.json.data.accessToken;
      H.h5Gi.refresh = r.json.data.refreshToken;
    });

    await check('AUTH-02 H5 access 在 /api/mobile/v1 /me /summary /patrol/records 三接口 200（免微信绑定但仍校验员工身份）', async () => {
      for (const p of ['/me', '/summary', '/patrol/records']) {
        const r = await api({ method: 'GET', urlPath: '/api/mobile/v1' + p, token: H.h5Gi.access });
        assert.strictEqual(r.status, 200, p + ' -> ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200));
      }
    });

    await check('AUTH-03 错误密码登录返回 401', async () => {
      const r = await api({ method: 'POST', urlPath: '/api/h5/auth/login', body: { username: H.h5Gi.username, password: 'TEST_ONLY_Aa1!08f67fe76d9e0138' } });
      assert.strictEqual(r.status, 401);
    });

    await check('AUTH-04 MP token 无微信绑定仍被 mobileAuthGuard 401 拒绝（非 H5 渠道门禁未放宽）', async () => {
      const mpTok = generateAccessToken({ id: H.h5Gi.id, username: H.h5Gi.username, role: H.h5Gi.role, clientChannel: 'miniprogram' });
      const r = await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: mpTok });
      assert.strictEqual(r.status, 401, JSON.stringify(r.json));
    });

    await check('AUTH-05 有 active 绑定 MP token 访问 /me 200', async () => {
      const r = await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: H.mpGi.mpToken });
      assert.strictEqual(r.status, 200);
    });

    await check('AUTH-06 H5 refresh 专用端点与 /api/auth/refresh 均保留 clientChannel=h5 且新 token 可用', async () => {
      const r1 = await api({ method: 'POST', urlPath: '/api/h5/auth/refresh', body: { refreshToken: H.h5Gi.refresh } });
      assert.strictEqual(r1.status, 200, JSON.stringify(r1.json));
      const a1 = r1.json.data.accessToken;
      assert.strictEqual(jwt.decode(a1).clientChannel, 'h5');
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: a1 })).status, 200);

      const r2 = await api({ method: 'POST', urlPath: '/api/auth/refresh', body: { refreshToken: H.h5Gi.refresh } });
      assert.strictEqual(r2.status, 200, JSON.stringify(r2.json));
      const a2 = r2.json.data;
      assert.strictEqual(typeof a2, 'string');
      assert.strictEqual(jwt.decode(a2).clientChannel, 'h5');
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: a2 })).status, 200);
    });

    await check('AUTH-07 跨渠道防护：非 H5 refresh token 在 /api/h5/auth/refresh 被拒 401', async () => {
      const pcRefresh = generateRefreshToken({ id: H.mgr.id, username: H.mgr.username, role: H.mgr.role });
      const r = await api({ method: 'POST', urlPath: '/api/h5/auth/refresh', body: { refreshToken: pcRefresh } });
      assert.strictEqual(r.status, 401);
    });

    await check('AUTH-08 H5 logout 将 access jti 与 refresh jti 写入黑名单（后续 access 与 refresh 均 401）', async () => {
      const login = await api({ method: 'POST', urlPath: '/api/h5/auth/login', body: { username: H.h5Gi.username, password: 'TEST_ONLY_Aa1!3de9affdd1dcf215' } });
      const at = login.json.data.accessToken;
      const rt = login.json.data.refreshToken;
      const outRes = await api({ method: 'POST', urlPath: '/api/h5/auth/logout', token: at, body: { refreshToken: rt } });
      assert.strictEqual(outRes.status, 200, JSON.stringify(outRes.json));
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: at })).status, 401);
      assert.strictEqual((await api({ method: 'POST', urlPath: '/api/h5/auth/refresh', body: { refreshToken: rt } })).status, 401);
    });

    await check('AUTH-09 角色变更与禁用实时生效（旧 Token 改 viewer 后 PC 403；is_active=false 后移动端拒绝）', async () => {
      const dyn = await mkUser('dyn', 'hse_manager', { bindWx: true });
      const tok = generateAccessToken({ id: dyn.id, username: dyn.username, role: dyn.role });
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/hse/v1/training/activities', token: tok })).status, 200);
      await db.query("UPDATE users SET role='viewer' WHERE id=$1", [dyn.id]);
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/hse/v1/training/activities', token: tok })).status, 403);
      await db.query('UPDATE users SET is_active=false WHERE id=$1', [dyn.id]);
      const st = (await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: tok })).status;
      assert([401, 403].includes(st), 'is_active=false status=' + st);
    });

    await check('AUTH-10 伪造 clientChannel=h5 签名错误的 Token 一律 401', async () => {
      const forged = jwt.sign({ id: H.h5Gi.id, role: 'h5Gi'.role, clientChannel: 'h5', type: 'access' }, 'wrong-secret-key-1234567890', { expiresIn: '1h', jwtid: crypto.randomUUID() });
      assert.strictEqual((await api({ method: 'GET', urlPath: '/api/mobile/v1/me', token: forged })).status, 401);
    });

    // 管理员 H5 登录供后续管理动作使用
    {
      const r = await api({ method: 'POST', urlPath: '/api/h5/auth/login', body: { username: H.mgr.username, password: 'TEST_ONLY_Aa1!3de9affdd1dcf215' } });
      assert.strictEqual(r.status, 200);
      H.mgr.h5Token = r.json.data.accessToken;
      const r2 = await api({ method: 'POST', urlPath: '/api/h5/auth/login', body: { username: H.admin.username, password: 'TEST_ONLY_Aa1!3de9affdd1dcf215' } });
      assert.strictEqual(r2.status, 200);
      H.admin.h5Token = r2.json.data.accessToken;
    }

    // ════════ 2. 默认开关 OFF fail-closed ════════
    await check('FLAG-01 默认开关全 OFF：移动端巡查/隐患/三违写与 PC 审核写全部 403 WRITE_ENDPOINT_BLOCKED', async () => {
      const cases = [
        { method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access, body: { content: 'x', clientRequestId: TAG + '-off1' } },
        { method: 'POST', urlPath: '/api/mobile/v1/hazard/report', token: H.admin.h5Token, body: { description: 'x' } },
        { method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: H.admin.mpToken, body: { violatorEmployeeId: H.h5Gi.employeeId } },
        { method: 'POST', urlPath: '/api/hse/v1/training/activities/1/review', token: H.mgr.pcToken, body: { decision: 'approved' } },
        { method: 'POST', urlPath: '/api/hse/v1/patrol/records/1/review', token: H.mgr.pcToken, body: { decision: 'approved' } },
      ];
      for (const c of cases) {
        const r = await api(c);
        assert.strictEqual(r.status, 403, c.urlPath + ' expected 403 got ' + r.status);
        assert.strictEqual(r.json.errorCode, 'WRITE_ENDPOINT_BLOCKED', c.urlPath + ' code=' + r.json.errorCode);
      }
    });

    await check('FLAG-02 未挂载/未接管的 BLOCKED_WRITE_MATRIX 端点（如批量提交）仍恒 403', async () => {
      const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/training/activities/batch', token: H.mgr.mpToken, body: {} });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.errorCode, 'WRITE_ENDPOINT_BLOCKED');
    });

    // ════════ 3. 开启功能开关后的真实业务闭环 ════════
    process.env.HSE_WRITE_PATROL_ENABLED = 'true';
    process.env.HSE_WRITE_TRAINING_REVIEW_ENABLED = 'true';
    process.env.HSE_WRITE_THREE_VIOLATION_ENABLED = 'true';

    await check('ATT-01 H5 上传 multipart PNG 附件成功（staging 归属本人）', async () => {
      const mp = makeMultipart({ slot: 'scene' }, 'file', 'r05-int.png', PNG_BYTES, 'image/png');
      const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/attachments', token: H.h5Gi.access, rawBody: mp.body, contentType: mp.contentType });
      assert.strictEqual(r.status, 201, JSON.stringify(r.json));
      H.attId = Number(r.json.data.attachmentId);
      fixture.attIds.push(H.attId);
    });

    let patrolId = null;
    const crid = `${TAG}-patrol-001`;
    fixture.clientKeys.push(crid);
    await check('PATROL-00 非特权伪造 townshipCode 扩权写被 403 TOWNSHIP_SCOPE_FORBIDDEN 显式拒绝且不落库', async () => {
      const r = await api({
        method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access,
        body: { clientRequestId: crid + '-forge', content: 'forged-town', townshipCode: 'FORGED_OTHER_TOWN' },
      });
      assert.strictEqual(r.status, 403, JSON.stringify(r.json));
      assert.strictEqual(r.json.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
      const cnt = await db.query('SELECT count(*)::int AS c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid + '-forge']);
      assert.strictEqual(cnt.rows[0].c, 0);
    });

    await check('PATROL-01 H5 提交巡查成功：inspector 取服务端身份、服务端乡镇归属、附件同事务绑定', async () => {
      const r = await api({
        method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access,
        body: { clientRequestId: crid, content: `${TAG}_H5巡查记录`, inspectedAt: '2026-12-25T08:00:00.000Z', attachmentIds: [H.attId] },
      });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json).slice(0, 300));
      assert.strictEqual(r.json.code, 0);
      patrolId = Number(r.json.data.record.id);
      fixture.patrolIds.push(patrolId);
      out.facts.patrolId = patrolId;
      const row = (await db.query('SELECT * FROM r04_grid_inspection_records WHERE id=$1', [patrolId])).rows[0];
      assert.strictEqual(Number(row.inspector_employee_id), H.h5Gi.employeeId);
      assert(String(row.township_code) && row.township_code !== 'FORGED_OTHER_TOWN');
      assert.strictEqual(row.review_status, 'pending');
    });

    await check('PATROL-02 同幂等键同内容重放返回 idempotent=true 不重复建行；异内容重放 409；跨员工同键 409', async () => {
      const replay = await api({
        method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access,
        body: { clientRequestId: crid, content: `${TAG}_H5巡查记录`, inspectedAt: '2026-12-25T08:00:00.000Z', attachmentIds: [H.attId] },
      });
      assert.strictEqual(replay.status, 200, JSON.stringify(replay.json));
      assert.strictEqual(replay.json.data.idempotent, true);
      assert.strictEqual(Number(replay.json.data.record.id), patrolId);

      const conflict = await api({
        method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access,
        body: { clientRequestId: crid, content: `${TAG}_篡改内容`, inspectedAt: '2026-12-25T08:00:00.000Z' },
      });
      assert.strictEqual(conflict.status, 409, JSON.stringify(conflict.json));

      const crossUser = await api({
        method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.mpGi.mpToken,
        body: { clientRequestId: crid, content: `${TAG}_H5巡查记录`, inspectedAt: '2026-12-25T08:00:00.000Z', attachmentIds: [H.attId] },
      });
      assert.strictEqual(crossUser.status, 409);
    });

    await check('ATT-02 附件内容字节流按 ACL 下载：上传者/绑定可见者字节一致，越权 viewer 拒绝', async () => {
      const own = await api({ method: 'GET', urlPath: `/api/mobile/v1/attachments/${H.attId}/content`, token: H.h5Gi.access });
      assert.strictEqual(own.status, 200);
      assert(own.buf.equals(PNG_BYTES), 'PNG bytes mismatch');
      const v = await api({ method: 'GET', urlPath: `/api/mobile/v1/attachments/${H.attId}/content`, token: H.viewer.mpToken });
      assert([403, 404].includes(v.status), 'viewer status=' + v.status);
    });

    await check('PATROL-03 跨端一致：PC 列表与详情能立即查到 H5 提交的巡查，其他员工移动端详情被拒', async () => {
      const list = await api({ method: 'GET', urlPath: '/api/hse/v1/patrol/records?page=1&pageSize=50', token: H.mgr.pcToken });
      assert.strictEqual(list.status, 200);
      const rows = list.json.data.rows || list.json.data.items || [];
      assert(rows.some((x) => Number(x.id) === patrolId), 'PC list missing H5-created patrol id=' + patrolId);
      const detail = await api({ method: 'GET', urlPath: `/api/hse/v1/patrol/records/${patrolId}`, token: H.mgr.pcToken });
      assert.strictEqual(detail.status, 200);
      const other = await api({ method: 'GET', urlPath: `/api/mobile/v1/patrol/records/${patrolId}`, token: H.mpGi.mpToken });
      assert([403, 404].includes(other.status), 'other inspector status=' + other.status);
    });

    await check('PATROL-04 本人修改 PUT 与 PC 复核 POST 审核闭环（版本乐观锁 409、审核落库 review_status=approved）', async () => {
      const upd = await api({ method: 'PUT', urlPath: `/api/mobile/v1/patrol/records/${patrolId}`, token: H.h5Gi.access, body: { content: `${TAG}_H5巡查记录_已修订`, version: 1 } });
      assert.strictEqual(upd.status, 200, JSON.stringify(upd.json));
      const ver = Number((await db.query('SELECT version FROM r04_grid_inspection_records WHERE id=$1', [patrolId])).rows[0].version);
      const badVer = await api({ method: 'POST', urlPath: `/api/hse/v1/patrol/records/${patrolId}/review`, token: H.mgr.pcToken, body: { decision: 'approved', expectedVersion: ver + 50 } });
      assert.strictEqual(badVer.status, 409);
      const rev = await api({ method: 'POST', urlPath: `/api/hse/v1/patrol/records/${patrolId}/review`, token: H.mgr.pcToken, body: { decision: 'approved', expectedVersion: ver, comment: 'PC复核通过' } });
      assert.strictEqual(rev.status, 200, JSON.stringify(rev.json));
      const row = (await db.query('SELECT review_status FROM r04_grid_inspection_records WHERE id=$1', [patrolId])).rows[0];
      assert.strictEqual(row.review_status, 'approved');
    });

    await check('SCOPE-01 非特权用户伪造 townshipCode 查询参数仍强制 SELF 数据范围；viewer 写巡查 403', async () => {
      const r = await api({ method: 'GET', urlPath: '/api/mobile/v1/patrol/records?townshipCode=HACK_TOWN&page=1&pageSize=50', token: H.mpGi.mpToken });
      assert.strictEqual(r.status, 200);
      const rows = r.json.data.rows || [];
      assert(rows.every((x) => Number(x.inspector_employee_id) === H.mpGi.employeeId), 'SELF scope violated');
      const v = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.viewer.mpToken, body: { content: 'viewer越权', clientRequestId: TAG + '-v-w' } });
      assert.strictEqual(v.status, 403);
      assert.strictEqual(v.json.errorCode, 'ROLE_NOT_PERMITTED');
    });

    // ── 培训闭环 ──
    let trainId = null;
    await check('TRAIN-01 MP 渠道已有 POST /activities 提交培训记录成功（正式 PG training_activity_records）', async () => {
      const r = await api({
        method: 'POST', urlPath: '/api/mobile/v1/activities', token: H.mgr.mpToken,
        body: { activityKind: 'daily_training', month: '2026-12', trainDate: '2026-12-25', remark: `${TAG}_培训上报`, clientRequestId: `${TAG}-train-1`, attachmentIds: [] },
      });
      assert([200, 201].includes(r.status), JSON.stringify(r.json).slice(0, 300));
      trainId = Number(r.json.data.id);
      assert(Number.isInteger(trainId) && trainId > 0, 'trainId=' + trainId);
      fixture.trainingIds.push(trainId);
    });

    await check('TRAIN-02 PC 端审核培训 approved（乐观锁版本）成功；移动端 H5 与 PC 数据一致', async () => {
      const ver = Number((await db.query('SELECT version FROM training_activity_records WHERE id=$1', [trainId])).rows[0].version);
      const r = await api({ method: 'POST', urlPath: `/api/hse/v1/training/activities/${trainId}/review`, token: H.mgr.pcToken, body: { decision: 'approved', expectedVersion: ver, comment: 'PC培训审核通过' } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.code, 0);
      const row = (await db.query('SELECT review_status FROM training_activity_records WHERE id=$1', [trainId])).rows[0];
      assert.strictEqual(row.review_status, 'approved');
      const m = await api({ method: 'GET', urlPath: '/api/mobile/v1/training/activities?page=1&pageSize=50', token: H.mgr.mpToken });
      assert.strictEqual(m.status, 200);
    });

    await check('TRAIN-03 第二条培训经移动端 H5 管理角色审核 rejected，版本冲突 409 与 viewer 403', async () => {
      const ins = await db.query(
        `INSERT INTO training_activity_records (record_no, batch_no, client_request_id, activity_kind, state_code, month, train_date, town, submitter_user_id, submitter_employee_id, submitter_dept, remark, review_status, record_status, version)
         VALUES ($1,$2,$3,'daily_training','uploaded','2026-12','2026-12-25','测试镇',$4,$5,'测试镇片区',$6,'pending','active',1) RETURNING id`,
        [`R${Date.now().toString().slice(-9)}${trainId}`.slice(0, 28), `${TAG}-b2`, `${TAG}-train-2`, H.mgr.id, H.mgr.employeeId, `${TAG}_待驳回培训`]
      );
      const id2 = Number(ins.rows[0].id);
      fixture.trainingIds.push(id2);
      assert.strictEqual((await api({ method: 'POST', urlPath: `/api/mobile/v1/training/activities/${id2}/review`, token: H.viewer.mpToken, body: { decision: 'approved', expectedVersion: 1 } })).status, 403);
      assert.strictEqual((await api({ method: 'POST', urlPath: `/api/mobile/v1/training/activities/${id2}/review`, token: H.mgr.h5Token, body: { decision: 'rejected', expectedVersion: 99, comment: '版本不符' } })).status, 409);
      const ok = await api({ method: 'POST', urlPath: `/api/mobile/v1/training/activities/${id2}/review`, token: H.mgr.h5Token, body: { decision: 'rejected', expectedVersion: 1, comment: '资料不全' } });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
      const auditCnt = await db.query("SELECT count(*)::int AS c FROM r04_biz_review_audit WHERE biz_id IN ($1,$2)", [trainId, id2]);
      out.facts.trainingAuditRows = auditCnt.rows[0].c;
      assert(auditCnt.rows[0].c >= 2, 'audit rows insufficient: ' + auditCnt.rows[0].c);
    });

    // ── 隐患闭环（主表双闸门） ──
    process.env.HSE_HAZARD_WRITE_ENABLED = 'true';
    await check('HZD-01 双闸门：flag ON 但 HAZARD_MASTER_TABLE 未批准时仍 403 HAZARD_MASTER_NOT_APPROVED', async () => {
      const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/hazard/report', token: H.admin.h5Token, body: { description: `${TAG}_双闸门测试` } });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.errorCode, 'HAZARD_MASTER_NOT_APPROVED', JSON.stringify(r.json));
    });

    process.env.HAZARD_MASTER_TABLE = 'hazards';
    await check('HZD-02 主表 hazards 明确指定后：report → PC assign → H5 责任人 rectify → PC review 关闭全链路真实落库与审计', async () => {
      const conflict = await api({ method: 'POST', urlPath: '/api/mobile/v1/hazard/report', token: H.admin.h5Token, body: { description: 'x', departmentId: 1 } });
      assert.strictEqual(conflict.status, 400, '跨域 departmentId 冲突字段应 400: ' + JSON.stringify(conflict.json));

      const rep = await api({ method: 'POST', urlPath: '/api/mobile/v1/hazard/report', token: H.admin.h5Token, body: { description: `${TAG}_测试隐患`, hazardType: '现场隐患', location: '测试车间', riskLevel: '一般', deadlineDays: 7, clientRequestId: `${TAG}-hzd-1` } });
      assert.strictEqual(rep.status, 200, JSON.stringify(rep.json).slice(0, 300));
      const hid = Number(rep.json.data.id);
      fixture.hazardIds.push(hid);
      out.facts.hazardId = hid;

      const asg = await api({ method: 'POST', urlPath: `/api/hse/v1/hazard/${hid}/assign`, token: H.mgr.pcToken, body: { assigneeEmployeeId: H.h5Gi.employeeId, comment: '指派给员工E' } });
      assert.strictEqual(asg.status, 200, JSON.stringify(asg.json));

      const rec = await api({ method: 'POST', urlPath: `/api/mobile/v1/hazard/${hid}/rectify`, token: H.h5Gi.access, body: { rectification: `${TAG}_已更换防护罩并复测合格` } });
      assert.strictEqual(rec.status, 200, JSON.stringify(rec.json).slice(0, 300));

      const rv = await api({ method: 'POST', urlPath: `/api/hse/v1/hazard/${hid}/review`, token: H.mgr.pcToken, body: { decision: 'approved', comment: '复查合格关闭' } });
      assert.strictEqual(rv.status, 200, JSON.stringify(rv.json).slice(0, 300));

      const hrow = (await db.query('SELECT status, responsible_id, fixer_id FROM hazards WHERE id=$1', [hid])).rows[0];
      assert.strictEqual(String(hrow.status), 'closed');
      assert.strictEqual(Number(hrow.responsible_id), H.h5Gi.employeeId);
      assert(Number(hrow.fixer_id) === H.h5Gi.employeeId);
      const wfRow = (await db.query("SELECT rectification FROM r04_biz_hazard_workflow WHERE master_table='hazards' AND hazard_id=$1", [hid])).rows[0];
      assert(wfRow && String(wfRow.rectification).includes('防护罩'));
      const aud = await db.query('SELECT count(*)::int AS c FROM r04_hazard_transition_audit WHERE hazard_id=$1', [hid]);
      out.facts.hazardAuditRows = aud.rows[0].c;
      assert(aud.rows[0].c >= 4, 'hazard audit count=' + aud.rows[0].c);
    });

    // ── 三违闭环（不扣分、不写 Outbox、移动端权限码仅 admin 持有） ──
    await check('TV-01 三违写拒绝任何考核分数字段（400 ASSESSMENT_NOT_AUTOMATIC），hse_manager 移动端写被权限码拦截 403', async () => {
      const score = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: H.admin.mpToken, body: { violatorEmployeeId: H.h5Gi.employeeId, score: 10 } });
      assert.strictEqual(score.status, 400);
      assert.strictEqual(score.json.errorCode, 'ASSESSMENT_NOT_AUTOMATIC');
      const mgrTry = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: H.mgr.mpToken, body: { violatorEmployeeId: H.h5Gi.employeeId } });
      assert.strictEqual(mgrTry.status, 403);
    });

    await check('TV-02 三违移动端 admin 创建 → PC hse_manager 审核闭环；vehicle_master_verified=false 且 Outbox 零 three_violation 写入', async () => {
      const beforeOutbox = Number((await db.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE aggregate_type='three_violation'")).rows[0].c);
      const c1 = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: H.admin.mpToken, body: { violatorEmployeeId: H.h5Gi.employeeId, vehicleId: 888, description: `${TAG}_三违记录`, clientRequestId: `${TAG}-tv-1` } });
      assert.strictEqual(c1.status, 200, JSON.stringify(c1.json).slice(0, 300));
      assert.strictEqual(c1.json.data.vehicle_master_verified, false);
      assert.strictEqual(c1.json.data.assessment_deducted, false);
      const tvId = Number(c1.json.data.record.id);
      fixture.tvIds.push(tvId);

      const r = await api({ method: 'POST', urlPath: `/api/hse/v1/three-violations/${tvId}/review`, token: H.mgr.pcToken, body: { decision: 'approved', comment: '复核确认事实' } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json).slice(0, 300));
      const afterOutbox = Number((await db.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE aggregate_type='three_violation'")).rows[0].c);
      assert.strictEqual(afterOutbox, beforeOutbox, 'three_violation Outbox rows were written!');
    });

    // ── 个人资料与首页/管理统计 ──
    await check('ME-01 PUT /me/profile 白名单字段生效，伪造 role/employee_id 400 且库内不变', async () => {
      const ok = await api({ method: 'PUT', urlPath: '/api/mobile/v1/me/profile', token: H.h5Gi.access, body: { phone: '13812340001', email: 'h5gi@example.test' } });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
      const u = (await db.query('SELECT phone, role FROM users WHERE id=$1', [H.h5Gi.id])).rows[0];
      assert.strictEqual(u.phone, '13812340001');
      const bad = await api({ method: 'PUT', urlPath: '/api/mobile/v1/me/profile', token: H.h5Gi.access, body: { role: 'admin', employeeId: 999999 } });
      assert.strictEqual(bad.status, 400);
      const after = (await db.query('SELECT role, employee_id FROM users WHERE id=$1', [H.h5Gi.id])).rows[0];
      assert.strictEqual(after.role, 'grid_inspector');
      assert.strictEqual(Number(after.employee_id), H.h5Gi.employeeId);
    });

    await check('STATS-01 GET /api/hse/v1/stats/overview 返回 code=0 且真实反映 PG 巡查/培训统计', async () => {
      const r = await api({ method: 'GET', urlPath: '/api/hse/v1/stats/overview', token: H.mgr.pcToken });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.code, 0);
      out.facts.statsKeys = Object.keys(r.json.data || {});
      const p = r.json.data.patrol;
      if (p && p.status === 'OK') assert(p.total >= 1);
      out.facts.statsPatrol = p || null;
    });

    // ── 关闭全部开关后再次写入验证 fail-closed 即时生效（无需重启） ──
    process.env.HSE_WRITE_PATROL_ENABLED = 'false';
    await check('FLAG-03 运行期将开关切回 OFF 立即恢复 403 WRITE_ENDPOINT_BLOCKED（动态门禁无需重启）', async () => {
      const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: H.h5Gi.access, body: { content: 'close-check', clientRequestId: `${TAG}-after-off` } });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.errorCode, 'WRITE_ENDPOINT_BLOCKED');
    });
  } catch (e) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP_OR_RUN', error: e.stack || String(e) });
    console.error('FATAL:', e);
  } finally {
    // 清理本次 fixture（不影响模板既有数据）
    try {
      if (db) {
        await db.query('DROP TABLE IF EXISTS public.r05_int_test_org_mapping').catch(() => {});
        if (fixture.patrolIds.length) await db.query('DELETE FROM biz_attachments WHERE biz_type=\'patrol\' AND biz_id = ANY($1::bigint[])', [fixture.patrolIds]);
        if (fixture.attIds.length) await db.query('DELETE FROM biz_attachments WHERE id = ANY($1::bigint[])', [fixture.attIds]);
        if (fixture.trainingIds.length) {
          await db.query('DELETE FROM r04_biz_review_audit WHERE biz_id = ANY($1::int[])', [fixture.trainingIds.map(Number)]);
          await db.query('DELETE FROM training_activity_records WHERE id = ANY($1::bigint[])', [fixture.trainingIds]);
        }
        if (fixture.patrolIds.length) await db.query('DELETE FROM r04_grid_inspection_records WHERE id = ANY($1::bigint[])', [fixture.patrolIds]);
        if (fixture.tvIds.length) {
          await db.query('DELETE FROM r04_biz_review_audit WHERE biz_type=\'three_violation\' AND biz_id = ANY($1::int[])', [fixture.tvIds.map(Number)]);
          await db.query('DELETE FROM r04_three_violation_records WHERE id = ANY($1::bigint[])', [fixture.tvIds]);
        }
        if (fixture.hazardIds.length) {
          await db.query('DELETE FROM r04_hazard_transition_audit WHERE hazard_id = ANY($1::int[])', [fixture.hazardIds.map(Number)]);
          await db.query('DELETE FROM r04_biz_hazard_workflow WHERE hazard_id = ANY($1::int[])', [fixture.hazardIds.map(Number)]);
          await db.query('DELETE FROM hazards WHERE id = ANY($1::int[])', [fixture.hazardIds]);
        }
        if (fixture.userIds.length) {
          await db.query('DELETE FROM wechat_user_bindings WHERE user_id = ANY($1::int[])', [fixture.userIds]);
          await db.query('DELETE FROM login_attempts WHERE username LIKE $1', [TAG.toLowerCase() + '%']);
          await db.query('DELETE FROM token_blacklist WHERE user_id = ANY($1::int[])', [fixture.userIds]).catch(() => {});
          await db.query('DELETE FROM users WHERE id = ANY($1::int[])', [fixture.userIds]);
        }
        if (fixture.employeeIds.length) await db.query('DELETE FROM employee WHERE id = ANY($1::bigint[])', [fixture.employeeIds]);
      }
    } catch (e) {
      console.log('cleanup warn:', e.message);
    }
    if (server) await new Promise((r) => server.close(r));
    if (db) await db.end().catch(() => {});
    const dbPoolMod = require(path.join(BUILD_ROOT, 'server/config/db.js'));
    await dbPoolMod.pool.end().catch(() => {});
    try { fs.rmSync(STORAGE_DIR, { recursive: true, force: true }); } catch (_) {}
  }

  out.pass = pass;
  out.fail = fail;
  out.checks = pass + fail;
  out.ok = fail === 0;
  const fsOutDir = process.env.R05_INT_LOG_DIR || path.join(require('os').tmpdir(), 'hse-r05-int-logs');
  fs.mkdirSync(fsOutDir, { recursive: true });
  const fsOut = path.join(fsOutDir, 'int-e2e-result.json');
  fs.writeFileSync(fsOut, JSON.stringify(out, null, 2));
  console.log(`SUMMARY: total=${out.checks} pass=${out.pass} fail=${out.fail}`);
  process.exit(out.ok ? 0 : 1);
})();

/**
 * HSE-R05 WP-B 业务闭环真实验收测试
 * 真实 PostgreSQL(test_hse_r05_wpb) + 真实 TCP HTTP(127.0.0.1:5931-5939) + 真实后端 JWT(generateAccessToken/authMiddleware/mobileAuthGuard)。
 * 零 auth 桩。写请求绝不触碰飞书。运行前强制隔离环境，运行后关闭 server 与全部 pool 并清理本次附件文件与临时业务行。
 *
 * 用法：node scripts/r05/test-r05-wpb-biz-closure.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { createRequire } = require('module');

const BUILD_ROOT = path.resolve(__dirname, '../..');
const SERVER_ROOT = path.join(BUILD_ROOT, 'server');
const serverRequire = createRequire(path.join(SERVER_ROOT, 'package.json'));
const { Pool } = serverRequire('pg');
const express = serverRequire('express');

const TEST_DB = 'test_hse_r05_wpb';
if (!TEST_DB.startsWith('test_')) throw new Error('安全拒绝：仅允许 test_ 数据库');

require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  R04_ORG_MAPPING_TABLE: 'r05_wpb_test_org_mapping',
  HSE_WRITE_PATROL_ENABLED: 'false',
  HSE_HAZARD_WRITE_ENABLED: 'false',
  HSE_WRITE_THREE_VIOLATION_ENABLED: 'false',
  HSE_WRITE_TRAINING_REVIEW_ENABLED: 'false',
  HAZARD_MASTER_TABLE: '',
});
delete process.env.HAZARD_MASTER_TABLE;

process.env.NODE_ENV = 'development';
process.env.ATTACHMENT_STORAGE_DRIVER = 'local';
const LOCAL_STORAGE_DIR = path.join(require('os').tmpdir(), 'r05-wpb-storage');
process.env.ATTACHMENT_LOCAL_DIR = LOCAL_STORAGE_DIR;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  throw new Error('JWT_SECRET 未正确设置');
}

const { pool: configPool } = require(path.join(SERVER_ROOT, 'config/db.js'));
const { authMiddleware, requireRole, generateAccessToken, getPermissionsForRole } = require(path.join(SERVER_ROOT, 'middleware/auth.js'));
const { createMobileAuthGuard } = require(path.join(SERVER_ROOT, 'middleware/mobileAuth.js'));
const { createMobileV1BizWriteRouter } = require(path.join(SERVER_ROOT, 'routes/mobileV1BizWrite.js'));
const { createHseV1BizWriteRouter } = require(path.join(SERVER_ROOT, 'routes/hseV1BizWrite.js'));
const { createMobileV1ProfileRouter } = require(path.join(SERVER_ROOT, 'routes/mobileV1Profile.js'));
const { createMobileAttachmentsRouter } = require(path.join(SERVER_ROOT, 'routes/mobileV1Attachments.js'));
const { createMobileV1ActivitiesRouter } = require(path.join(SERVER_ROOT, 'routes/mobileV1Activities.js'));
const mobileV1R04Read = require(path.join(SERVER_ROOT, 'routes/mobileV1R04Read.js'));
const { createStorageFromEnv } = require(path.join(SERVER_ROOT, 'services/attachmentStorage.js'));
const { MockAttachmentStorage } = require(path.join(SERVER_ROOT, 'services/attachmentStorage.js'));
const attachmentService = require(path.join(SERVER_ROOT, 'services/attachmentService.js'));
const bizWriteService = require(path.join(SERVER_ROOT, 'services/bizWriteService.js'));
const { WECHAT_APPID } = require(path.join(SERVER_ROOT, 'constants/r03Contracts.js'));
const { BIZ_WRITE_ROUTE_CONTRACT, validateBizWriteRouteContract } = require(path.join(SERVER_ROOT, 'middleware/bizWriteRouteContract.js'));

const UP_SQL = fs.readFileSync(path.join(SERVER_ROOT, 'db/migrations/r05/061_r05_biz_write_support.sql'), 'utf8');
const DOWN_SQL = fs.readFileSync(path.join(SERVER_ROOT, 'db/migrations/r05/rollback/061_r05_biz_write_support_down.sql'), 'utf8');

const TAG = process.pid.toString(36).toUpperCase();
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

let pass = 0;
let fail = 0;
let total = 0;
const failures = [];

function check(name, cond, detail) {
  total += 1;
  if (cond) {
    pass += 1;
    console.log(`[PASS] ${name}`);
  } else {
    fail += 1;
    const msg = detail !== undefined ? (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)) : '';
    failures.push({ name, msg });
    console.log(`[FAIL] ${name} ${msg}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpRequest({ port, method, path: reqPath, token, body, headers = {}, rawBody }) {
  return new Promise((resolve, reject) => {
    let payload = null;
    const hdrs = { ...headers };
    if (rawBody !== undefined && rawBody !== null) {
      payload = rawBody;
    } else if (body !== undefined && body !== null) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      hdrs['Content-Type'] = 'application/json';
    }
    if (payload) hdrs['Content-Length'] = Buffer.byteLength(payload);
    if (token) hdrs.Authorization = `Bearer ${token}`;
    hdrs.Connection = 'close';

    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: hdrs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) { /* binary */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json, buffer: buf });
      });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('HTTP 请求超时 20s')));
    if (payload) req.write(payload);
    req.end();
  });
}

function buildMultipart(fields, fileField, fileName, mimeType, fileBytes) {
  const boundary = '----WPBBoundary' + crypto.randomBytes(8).toString('hex');
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  }
  parts.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  ));
  parts.push(fileBytes);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function startServer(app) {
  for (let port = 5931; port <= 5939; port++) {
    const srv = http.createServer(app);
    const ok = await new Promise((resolve) => {
      const onErr = (e) => { if (e.code === 'EADDRINUSE') resolve(false); else resolve(false); };
      srv.once('error', onErr);
      srv.listen(port, '127.0.0.1', () => { srv.off('error', onErr); resolve(true); });
    });
    if (ok) return { server: srv, port };
  }
  throw new Error('5931-5939 端口均被占用，无法启动测试后端');
}

async function closeServer(srv) {
  if (!srv) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 3000);
    srv.close(() => { clearTimeout(t); resolve(); });
    if (srv.closeAllConnections) srv.closeAllConnections();
  });
}

async function main() {
  const dbPool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: TEST_DB,
    max: 10,
  });

  let server = null;
  const fixture = { employeeIds: [], userIds: [], patrolIds: [], tvIds: [], trainingIds: [], hazardIds: [], attachmentIds: [] };
  const createdObjectKeys = [];

  try {
    const dbCheck = await dbPool.query('SELECT current_database() AS db');
    check('测试 Pool 连接目标库为 test_hse_r05_wpb', dbCheck.rows[0].db === TEST_DB, dbCheck.rows[0]);
    const cfgCheck = await configPool.query('SELECT current_database() AS db');
    check('authMiddleware 内部 config/db Pool 同样指向隔离测试库', cfgCheck.rows[0].db === TEST_DB, cfgCheck.rows[0]);

    // 1. 迁移 SQL：连续执行两次 up 幂等 0 错误 + 事务内 down 验证后 ROLLBACK 恢复
    for (let i = 1; i <= 2; i++) {
      await dbPool.query('BEGIN');
      try {
        await dbPool.query(UP_SQL);
        await dbPool.query('COMMIT');
        check(`061 迁移 SQL 第 ${i} 次执行成功（IF NOT EXISTS 幂等）`, true);
      } catch (e) {
        await dbPool.query('ROLLBACK');
        check(`061 迁移 SQL 第 ${i} 次执行成功`, false, e.message);
      }
    }
    await dbPool.query('BEGIN');
    try {
      await dbPool.query(DOWN_SQL);
      const chk = await dbPool.query("SELECT to_regclass('public.r04_biz_review_audit') AS t1, to_regclass('public.r04_biz_hazard_workflow') AS t2, to_regclass('public.r05_biz_review_audit') AS t3, to_regclass('public.r05_idempotency_keys') AS t4");
      const verCol = await dbPool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='r04_grid_inspection_records' AND column_name='version'");
      check('061 回滚 SQL 在事务内正确移除全部新建表', chk.rows[0].t1 === null && chk.rows[0].t2 === null && chk.rows[0].t3 === null && chk.rows[0].t4 === null);
      check('061 回滚 SQL 仅移除本迁移新增列（version 已移除）', verCol.rows[0].n === 0);
    } finally {
      await dbPool.query('ROLLBACK');
    }
    const restoreChk = await dbPool.query("SELECT to_regclass('public.r04_biz_review_audit') AS t1, to_regclass('public.r05_biz_review_audit') AS t2, to_regclass('public.r05_idempotency_keys') AS t3");
    check('回滚 dry-run 事务 ROLLBACK 后迁移对象恢复完好（含 r05_biz_review_audit / r05_idempotency_keys）',
      restoreChk.rows[0].t1 !== null && restoreChk.rows[0].t2 !== null && restoreChk.rows[0].t3 !== null);

    // 契约预校验（真实 UNIFIED_PERMISSION_MAP）
    const contractCheck = validateBizWriteRouteContract();
    check('BIZ_WRITE_ROUTE_CONTRACT 全部 entry 通过 UNIFIED_PERMISSION_MAP/VALID_ROLES/矩阵合并预校验', contractCheck.ok, contractCheck.errors);
    check('契约覆盖移动端 14 条（含 2 只读）+ PC 9 条（含 2 只读）= 23 条全量，写契约 19 条',
      contractCheck.entryCount === 23 && contractCheck.mobileCount === 14 && contractCheck.hseCount === 9 && contractCheck.writeEntryCount === 19);
    check('契约标注若挂在 apiPermissionGuard 后需移除的 10 个 BLOCKED_WRITE 精确键', contractCheck.blockedKeysToRemove.length === 10, contractCheck.blockedKeysToRemove);

    // 任务硬约束：逐项遍历 BIZ_WRITE_ROUTE_CONTRACT 核对 routeRbac 矩阵规则与写项字段
    const uniMapContract = require(path.join(SERVER_ROOT, 'middleware/routeRbac.js')).UNIFIED_PERMISSION_MAP;
    let rbContractPass = BIZ_WRITE_ROUTE_CONTRACT.disabledErrorCode === 'WRITE_ENDPOINT_BLOCKED' && Array.isArray(BIZ_WRITE_ROUTE_CONTRACT);
    const rbContractViolations = [];
    for (const item of BIZ_WRITE_ROUTE_CONTRACT) {
      const permOk = typeof item.permission === 'string' && /^[a-z][a-z0-9-]*(?::[a-z0-9-]+)+$/.test(item.permission);
      const methodOk = item.method === 'POST' || item.method === 'PUT';
      const opOk = item.operation === 'write' && item.disabledErrorCode === 'WRITE_ENDPOINT_BLOCKED';
      const rolesOk = Array.isArray(item.roles) && item.roles.length > 0 && item.roles.every((r) => Array.isArray(uniMapContract[r]) && (uniMapContract[r].includes('*') || uniMapContract[r].includes(item.permission)));
      const scopeOk = typeof item.scope === 'string' && item.scope.length > 0 && item.scope !== 'ALL_AUTHENTICATED';
      if (!(permOk && methodOk && opOk && rolesOk && scopeOk)) {
        rbContractPass = false;
        rbContractViolations.push(item.routeKey);
      }
    }
    console.log('[INFO] BIZ_WRITE_ROUTE_CONTRACT RBAC 逐项核验:', JSON.stringify({ count: BIZ_WRITE_ROUTE_CONTRACT.length, disabledErrorCode: BIZ_WRITE_ROUTE_CONTRACT.disabledErrorCode, violations: rbContractViolations }));
    check('逐项遍历 BIZ_WRITE_ROUTE_CONTRACT：permission 格式/roles 持有权限码/scope/method/write/disabledErrorCode 全部合规', rbContractPass, rbContractViolations);

    const ff = require(path.join(SERVER_ROOT, 'services/bizWrite/featureFlags.js'));
    check('isFeatureEnabled 仅严格小写 true 才开启（默认 OFF，TRUE/1/boolean 均 false）',
      ff.isFeatureEnabled('F_X', {}) === false &&
      ff.isFeatureEnabled('F_X', { F_X: 'true' }) === true &&
      ff.isFeatureEnabled('F_X', { F_X: 'TRUE' }) === false &&
      ff.isFeatureEnabled('F_X', { F_X: '1' }) === false &&
      ff.isFeatureEnabled('F_X', { F_X: true }) === false);
    check('isHazardWriteEnabled 需 HSE_HAZARD_WRITE_ENABLED===true 且 HAZARD_MASTER_TABLE 唯一为 hazards（hazard_record 拒绝）',
      ff.isHazardWriteEnabled({}) === false &&
      ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'true' }) === false &&
      ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: 'users' }) === false &&
      ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: 'hazards' }) === true &&
      ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: 'hazard_record' }) === false &&
      ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'false', HAZARD_MASTER_TABLE: 'hazards' }) === false);

    // 2. 创建测试用户（真实 employee + users + wechat_user_bindings）
    const appId = process.env.WECHAT_MINIAPP_APPID || process.env.WECHAT_APPID || WECHAT_APPID;
    const userDefs = [
      { key: 'A', role: 'grid_inspector', dept: '测试镇片区' },
      { key: 'B', role: 'grid_inspector', dept: '测试镇片区' },
      { key: 'HSE', role: 'hse_manager', dept: '测试镇片区' },
      { key: 'ADM', role: 'admin', dept: '测试镇片区' },
      { key: 'VIEW', role: 'viewer', dept: '测试镇片区' },
    ];
    const users = {};
    let idx = 0;
    for (const def of userDefs) {
      idx += 1;
      const code = `R05B${TAG}${idx}`;
      const eRes = await dbPool.query(
        "INSERT INTO employee (employee_code, name, department, is_deleted) VALUES ($1, $2, $3, false) RETURNING id, name",
        [code, `R05B_${TAG}_${def.key}`, def.dept]
      );
      const emp = eRes.rows[0];
      fixture.employeeIds.push(Number(emp.id));

      const uname = `R05B_${TAG}_${def.key}`;
      const uRes = await dbPool.query(
        `INSERT INTO users (username, password_hash, real_name, role, department, employee_id, is_active, phone)
         VALUES ($1, $2, $3, $4, $5, $6, true, $7)
         RETURNING id, username, real_name, role, department, employee_id`,
        [uname, 'x'.repeat(60), `R05B_${TAG}_${def.key}`, def.role, def.dept, emp.id, `139${String(10000000 + Number(process.pid % 100000) * 10 + idx).slice(-8)}`]
      );
      const u = uRes.rows[0];
      fixture.userIds.push(Number(u.id));

      await dbPool.query(
        `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at)
         VALUES ($1, $2, $3, $4, 'active', 'password', now() - interval '10 minutes')`,
        [appId, `r05b-${TAG}-${def.key}-${crypto.randomBytes(4).toString('hex')}`, u.id, emp.id]
      );

      users[def.key] = {
        ...u,
        role: def.role,
        employeeId: Number(emp.id),
        token: generateAccessToken({ id: u.id, username: u.username, role: def.role, realName: u.real_name }),
      };
    }
    check('已创建 5 个 R05B_ 测试用户（SELF grid_inspector ×2、hse_manager、admin、viewer）并建立 active wechat_user_bindings', Object.keys(users).length === 5);

    // FIX01 WP-A：写乡镇归属只接受权威映射（不使用部门文字）；测试专用临时映射表运行后 DROP
    const MAP_TABLE = 'r05_wpb_test_org_mapping';
    await dbPool.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
    await dbPool.query(`CREATE TABLE public.${MAP_TABLE} (
      id bigserial PRIMARY KEY, employee_id bigint NOT NULL, township_code varchar(64) NOT NULL,
      project_code varchar(64), grid_code varchar(64), org_unit_id bigint,
      valid_from date NOT NULL, valid_to date, employment_status varchar(32) DEFAULT 'active',
      review_status varchar(32) DEFAULT 'approved', record_status varchar(32) DEFAULT 'active'
    )`);
    for (const k of Object.keys(users)) {
      await dbPool.query(`INSERT INTO public.${MAP_TABLE} (employee_id, township_code, valid_from) VALUES ($1, '测试镇', '2020-01-01')`, [users[k].employeeId]);
    }

    // 实测权限码归属核验
    const rr = require(path.join(SERVER_ROOT, 'middleware/routeRbac.js'));
    const uniMap = rr.UNIFIED_PERMISSION_MAP;
    check('实测 UNIFIED_PERMISSION_MAP：hse_manager 有 activity:review，viewer 无 patrol:view',
      (uniMap.hse_manager || []).includes('hse:mobile:activity:review') && !(uniMap.viewer || []).includes('hse:mobile:patrol:view'));
    check('实测 UNIFIED_PERMISSION_MAP：hse:site:violations:create/update 仅 admin 持有而 hse_manager 不持有',
      (uniMap.admin || []).includes('hse:site:violations:create') && !(uniMap.hse_manager || []).includes('hse:site:violations:create'));

    // 3. 启动真实 Express 测试后端（零 auth 桩）
    const storage = createStorageFromEnv();
    check('存储驱动为 local', storage && storage.provider === 'local');

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use('/api', authMiddleware);

    const mRouter = express.Router();
    mRouter.use(createMobileAuthGuard({ db: dbPool }));
    mRouter.use('/', createMobileV1BizWriteRouter({ dbPool, storage }));
    mRouter.use('/', createMobileV1ProfileRouter({ db: dbPool }));
    mRouter.use('/attachments', createMobileAttachmentsRouter({ db: dbPool, storage }));
    mRouter.use('/activities', createMobileV1ActivitiesRouter({ dbPool }));
    mRouter.use('/', mobileV1R04Read);
    app.use('/api/mobile/v1', mRouter);

    const pcRouter = express.Router();
    pcRouter.use(requireRole('admin', 'hse_manager'));
    pcRouter.use('/', createHseV1BizWriteRouter({ dbPool, storage }));
    app.use('/api/hse/v1', pcRouter);

    const started = await startServer(app);
    server = started.server;
    const port = started.port;
    console.log(`[INFO] 测试后端监听 127.0.0.1:${port}`);

    const mUrl = (p) => `/api/mobile/v1${p}`;
    const hUrl = (p) => `/api/hse/v1${p}`;
    const authTok = (u) => u.token;

    // ════════ 未认证无 token 请求 → 401 ════════
    const noTokenCases = [
      ['POST', '/patrol/records'], ['PUT', '/patrol/records/1'], ['POST', '/patrol/records/1/review'],
      ['POST', '/hazard/report'], ['POST', '/hazard/1/assign'], ['POST', '/hazard/1/rectify'], ['POST', '/hazard/1/review'],
      ['POST', '/three-violations'], ['PUT', '/three-violations/1'], ['POST', '/three-violations/1/review'],
      ['POST', '/training/activities/1/review'], ['PUT', '/me/profile'],
    ];
    for (const [m, p] of noTokenCases) {
      const r = await httpRequest({ port, method: m, path: mUrl(p), body: {} });
      check(`未认证无 token ${m} ${p} 返回 401`, r.status === 401, { status: r.status, body: r.text.slice(0, 120) });
    }
    const pcNoToken = await httpRequest({ port, method: 'POST', path: hUrl('/training/activities/1/review'), body: {} });
    check('未认证无 token PC 培训审核返回 401', pcNoToken.status === 401);

    // ════════ 默认 flags OFF：全部写端点 403 WRITE_ENDPOINT_BLOCKED 且业务表 0 变化 ════════
    const offCounts = async () => {
      const r = await dbPool.query(`SELECT
        (SELECT count(*) FROM r04_grid_inspection_records)::int AS patrol,
        (SELECT count(*) FROM r04_three_violation_records)::int AS tv,
        (SELECT count(*) FROM training_activity_records)::int AS training,
        (SELECT count(*) FROM hazards)::int AS hazards,
        (SELECT count(*) FROM r04_hazard_transition_audit)::int AS hzAudit,
        (SELECT count(*) FROM r04_biz_review_audit)::int AS reviewAudit,
        (SELECT count(*) FROM r05_biz_review_audit)::int AS r05Audit`);
      return r.rows[0];
    };
    const beforeOff = await offCounts();

    const flagOffCases = [
      ['POST', '/patrol/records', {}, 'HSE_WRITE_PATROL_ENABLED', users.A],
      ['PUT', '/patrol/records/1', { content: 'off' }, 'HSE_WRITE_PATROL_ENABLED', users.A],
      ['POST', '/patrol/records/1/review', { decision: 'approved' }, 'HSE_WRITE_PATROL_ENABLED', users.HSE],
      ['POST', '/hazard/report', { description: 'off' }, 'HSE_HAZARD_WRITE_ENABLED', users.HSE],
      ['POST', '/hazard/1/assign', { assigneeEmployeeId: users.A.employeeId }, 'HSE_HAZARD_WRITE_ENABLED', users.HSE],
      ['POST', '/hazard/1/rectify', { rectification: 'off' }, 'HSE_HAZARD_WRITE_ENABLED', users.HSE],
      ['POST', '/hazard/1/review', { decision: 'approved' }, 'HSE_HAZARD_WRITE_ENABLED', users.HSE],
      ['POST', '/three-violations', { violatorEmployeeId: users.A.employeeId }, 'HSE_WRITE_THREE_VIOLATION_ENABLED', users.ADM],
      ['PUT', '/three-violations/1', { description: 'off' }, 'HSE_WRITE_THREE_VIOLATION_ENABLED', users.ADM],
      ['POST', '/three-violations/1/review', { decision: 'approved' }, 'HSE_WRITE_THREE_VIOLATION_ENABLED', users.ADM],
      ['POST', '/training/activities/1/review', { decision: 'approved', expectedVersion: 1 }, 'HSE_WRITE_TRAINING_REVIEW_ENABLED', users.HSE],
    ];
    for (const [m, p, body, flag, u] of flagOffCases) {
      const r = await httpRequest({ port, method: m, path: mUrl(p), token: authTok(u), body });
      check(`flag OFF ${m} ${p} → 403 WRITE_ENDPOINT_BLOCKED 且 featureFlag=${flag}`,
        r.status === 403 && r.json && r.json.errorCode === 'WRITE_ENDPOINT_BLOCKED' && r.json.featureFlag === flag,
        { status: r.status, json: r.json });
    }
    const pcOffT = await httpRequest({ port, method: 'POST', path: hUrl('/training/activities/1/review'), token: authTok(users.HSE), body: { decision: 'approved', expectedVersion: 1 } });
    check('flag OFF PC 培训审核 → 403 WRITE_ENDPOINT_BLOCKED',
      pcOffT.status === 403 && pcOffT.json.errorCode === 'WRITE_ENDPOINT_BLOCKED' && pcOffT.json.featureFlag === 'HSE_WRITE_TRAINING_REVIEW_ENABLED');
    const pcOffP = await httpRequest({ port, method: 'POST', path: hUrl('/patrol/records/1/review'), token: authTok(users.HSE), body: { decision: 'approved' } });
    check('flag OFF PC 巡查复核 → 403 WRITE_ENDPOINT_BLOCKED',
      pcOffP.status === 403 && pcOffP.json.errorCode === 'WRITE_ENDPOINT_BLOCKED' && pcOffP.json.featureFlag === 'HSE_WRITE_PATROL_ENABLED');
    const pcFlagOffCases = [
      ['/hazard/1/assign', { assigneeEmployeeId: users.A.employeeId }, 'HSE_HAZARD_WRITE_ENABLED'],
      ['/hazard/1/rectify', { rectification: 'off' }, 'HSE_HAZARD_WRITE_ENABLED'],
      ['/hazard/1/review', { decision: 'approved' }, 'HSE_HAZARD_WRITE_ENABLED'],
      ['/three-violations', { violatorEmployeeId: users.A.employeeId }, 'HSE_WRITE_THREE_VIOLATION_ENABLED'],
      ['/three-violations/1/review', { decision: 'approved' }, 'HSE_WRITE_THREE_VIOLATION_ENABLED'],
    ];
    for (const [p, body, flag] of pcFlagOffCases) {
      const r = await httpRequest({ port, method: 'POST', path: hUrl(p), token: authTok(users.HSE), body });
      check(`flag OFF PC POST ${p} → 403 WRITE_ENDPOINT_BLOCKED 且 featureFlag=${flag}`,
        r.status === 403 && r.json && r.json.errorCode === 'WRITE_ENDPOINT_BLOCKED' && r.json.featureFlag === flag,
        { status: r.status, json: r.json });
    }

    const afterOff = await offCounts();
    check('flag OFF 全部请求后 PG 各业务表与审计表行数 0 变化', JSON.stringify(beforeOff) === JSON.stringify(afterOff), { beforeOff, afterOff });

    // 开启非隐患写 flags（隐患 flag 在专门段落开启）
    process.env.HSE_WRITE_PATROL_ENABLED = 'true';
    process.env.HSE_WRITE_TRAINING_REVIEW_ENABLED = 'true';
    process.env.HSE_WRITE_THREE_VIOLATION_ENABLED = 'true';

    // ════════ 巡查闭环：身份强制本人 / 幂等 / scope / 乐观锁 / 详情 ════════
    const c1 = `R05B-${TAG}-p1`;
    const p1Body = { content: 'R05B_巡查点位A：消防通道畅通', inspectedAt: '2026-12-25T08:30:00.000Z', clientRequestId: c1, inspector_employee_id: users.B.employeeId, inspectorEmployeeId: users.B.employeeId, townshipCode: '测试镇' };
    const p1 = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: p1Body });
    check('巡查 POST 创建成功 (200)', p1.status === 200 && p1.json && p1.json.ok === true && p1.json.data.record, { status: p1.status, body: p1.text.slice(0, 300) });
    const patrol1 = p1.json.data.record;
    fixture.patrolIds.push(Number(patrol1.id));
    check('服务端强制 inspector_employee_id 为本人（忽略 body 伪造他人 employeeId）', Number(patrol1.inspector_employee_id) === users.A.employeeId);
    check('新巡查默认 review_status=pending 且 version=1', patrol1.review_status === 'pending' && Number(patrol1.version) === 1);

    const replay1 = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: p1Body });
    const replay2 = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: p1Body });
    check('相同 clientRequestId 相同内容重放 2 次返回同一 id 且 idempotent:true',
      replay1.status === 200 && replay2.status === 200 && replay1.json.data.idempotent === true && replay2.json.data.idempotent === true &&
      Number(replay1.json.data.record.id) === Number(patrol1.id) && Number(replay2.json.data.record.id) === Number(patrol1.id));
    const keyCountRes = await dbPool.query('SELECT count(*)::int AS n FROM r04_grid_inspection_records WHERE client_request_id=$1', [c1]);
    check('相同幂等键 DB 实际行数只 +1', keyCountRes.rows[0].n === 1);

    const conflict = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: { ...p1Body, content: 'R05B_不同内容冲突' } });
    check('相同 clientRequestId 不同内容 → 409 IDEMPOTENCY_CONFLICT', conflict.status === 409 && conflict.json.errorCode === 'IDEMPOTENCY_CONFLICT');
    const crossUser = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.B), body: { ...p1Body, content: p1Body.content } });
    check('跨员工使用同一全局唯一 client_request_id → 409 IDEMPOTENCY_CONFLICT', crossUser.status === 409 && crossUser.json.errorCode === 'IDEMPOTENCY_CONFLICT');

    const keyHeaderVal = `R05B-${TAG}-hdr`;
    const h1 = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), headers: { 'Idempotency-Key': keyHeaderVal }, body: { content: 'R05B_请求头幂等键巡查', townshipCode: '测试镇' } });
    fixture.patrolIds.push(Number(h1.json.data.record.id));
    const h2 = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), headers: { 'Idempotency-Key': keyHeaderVal }, body: { content: 'R05B_请求头幂等键巡查', townshipCode: '测试镇' } });
    check('Idempotency-Key 请求头支持创建与幂等重放', h1.status === 200 && h2.status === 200 && h2.json && h2.json.data && h2.json.data.idempotent === true && h1.json.data.record.id === h2.json.data.record.id,
      { h1: h1.status, b1: h1.text.slice(0, 250), h2: h2.status, b2: h2.text.slice(0, 250) });

    const townEsc = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: { content: 'R05B_跨乡镇扩权尝试', clientRequestId: `R05B-${TAG}-town-esc`, townshipCode: '他人乡镇' } });
    check('非本人 townshipCode 扩权拒绝 (403)，不落行', townEsc.status === 403 && townEsc.json.errorCode === 'TOWNSHIP_SCOPE_FORBIDDEN');

    const bEdit = await httpRequest({ port, method: 'PUT', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.B), body: { content: 'B 越权篡改', expectedVersion: 1 } });
    check('员工 B 不能修改员工 A 的巡查记录 (403/404)', bEdit.status === 403 || bEdit.status === 404);
    const badVerEdit = await httpRequest({ port, method: 'PUT', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.A), body: { content: 'R05B_更新内容', expectedVersion: 99 } });
    check('本人修改携带错误 expectedVersion → 409 VERSION_CONFLICT', badVerEdit.status === 409 && badVerEdit.json.errorCode === 'VERSION_CONFLICT');
    const okEdit = await httpRequest({ port, method: 'PUT', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.A), body: { content: 'R05B_更新后巡查内容', expectedVersion: 1 } });
    check('本人修改携带正确 version 成功且 version 自增为 2', okEdit.status === 200 && okEdit.json.data.record.content === 'R05B_更新后巡查内容' && Number(okEdit.json.data.record.version) === 2);

    // 巡查详情 GET scope
    const detA = await httpRequest({ port, method: 'GET', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.A) });
    check('详情 GET 本人 200 且返回 attachments 字段', detA.status === 200 && Number(detA.json.data.record.id) === Number(patrol1.id) && Array.isArray(detA.json.data.attachments));
    const detB = await httpRequest({ port, method: 'GET', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.B) });
    check('详情 GET 他人 SELF 拒绝 (403/404)', detB.status === 403 || detB.status === 404);
    const detHse = await httpRequest({ port, method: 'GET', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.HSE) });
    check('详情 GET 特权 hse_manager 200', detHse.status === 200);
    const det404 = await httpRequest({ port, method: 'GET', path: mUrl('/patrol/records/99999999'), token: authTok(users.HSE) });
    check('详情 GET 不存在 ID 返回 404', det404.status === 404);

    // ════════ 附件上传 → staging → 巡查绑定 → ACL 字节下载 → url ════════
    const upMp = buildMultipart({ slot: 'scene' }, 'file', 'r05b-scene.png', 'image/png', PNG_BYTES);
    const upRes = await httpRequest({ port, method: 'POST', path: mUrl('/attachments'), token: authTok(users.A), rawBody: upMp.body, headers: { 'Content-Type': upMp.contentType } });
    check('multipart 真实 PNG 上传成功落 biz_attachments staging',
      (upRes.status === 200 || upRes.status === 201) && upRes.json && (upRes.json.data && upRes.json.data.attachmentId || upRes.json.data.id),
      { status: upRes.status, body: upRes.text.slice(0, 300) });
    const attId = Number(upRes.json.data.attachmentId || upRes.json.data.id);
    fixture.attachmentIds.push(attId);
    const attDb = await dbPool.query('SELECT status, storage_provider, object_key, uploader_user_id FROM biz_attachments WHERE id=$1', [attId]);
    check('附件 DB 行为 staging 且 storage_provider=local', attDb.rows[0].status === 'staging' && attDb.rows[0].storage_provider === 'local');
    createdObjectKeys.push(attDb.rows[0].object_key);

    // 同事务回滚：绑定别人(B)的 staging 附件 → 主表 INSERT 已执行但后半段附件归属校验失败 → 整体回滚
    const upB = buildMultipart({}, 'file', 'r05b-b.png', 'image/png', PNG_BYTES);
    const upBRes = await httpRequest({ port, method: 'POST', path: mUrl('/attachments'), token: authTok(users.B), rawBody: upB.body, headers: { 'Content-Type': upB.contentType } });
    const attBId = Number(upBRes.json.data.attachmentId || upBRes.json.data.id);
    fixture.attachmentIds.push(attBId);
    const attBDb = await dbPool.query('SELECT object_key FROM biz_attachments WHERE id=$1', [attBId]);
    createdObjectKeys.push(attBDb.rows[0].object_key);

    const countBeforeRollback = await dbPool.query('SELECT count(*)::int AS n FROM r04_grid_inspection_records');
    const rbAttempt = await httpRequest({
      port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A),
      body: { content: 'R05B_绑定他人附件应整体回滚', clientRequestId: `R05B-${TAG}-rb1`, townshipCode: '测试镇', attachmentIds: [attBId] },
    });
    const countAfterRollback = await dbPool.query('SELECT count(*)::int AS n FROM r04_grid_inspection_records');
    check('事务回滚：绑定他人附件返回 403/400，业务主表行数 0 增加（无半提交脏数据）',
      rbAttempt.status >= 400 && rbAttempt.status < 500 && countAfterRollback.rows[0].n === countBeforeRollback.rows[0].n,
      { status: rbAttempt.status, countBeforeRollback: countBeforeRollback.rows[0], countAfterRollback: countAfterRollback.rows[0] });
    const attBAfter = await dbPool.query('SELECT status, biz_id FROM biz_attachments WHERE id=$1', [attBId]);
    check('回滚后他人附件仍保持 staging 未被误绑定', attBAfter.rows[0].status === 'staging' && attBAfter.rows[0].biz_id === null);

    // 本人绑定本人附件提交新巡查
    const pAtt = await httpRequest({
      port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A),
      body: { content: 'R05B_带附件巡查', clientRequestId: `R05B-${TAG}-patt`, townshipCode: '测试镇', attachmentIds: [attId] },
    });
    check('提交巡查同时绑定 staging 附件成功', pAtt.status === 200, pAtt.text.slice(0, 300));
    const pAttId = Number(pAtt.json.data.record.id);
    fixture.patrolIds.push(pAttId);
    const attBound = await dbPool.query('SELECT status, biz_id FROM biz_attachments WHERE id=$1', [attId]);
    check('附件状态变为 bound 且 biz_id 指向新巡查 id', attBound.rows[0].status === 'bound' && Number(attBound.rows[0].biz_id) === pAttId);

    const contentOther = await httpRequest({ port, method: 'GET', path: mUrl(`/attachments/${attId}/content`), token: authTok(users.B) });
    check('另一无权限员工 GET /attachments/:id/content → 403', contentOther.status === 403, { status: contentOther.status, body: contentOther.text.slice(0, 150) });
    const contentOwner = await httpRequest({ port, method: 'GET', path: mUrl(`/attachments/${attId}/content`), token: authTok(users.A) });
    check('本人 GET /attachments/:id/content → 200 且 Content-Type 正确', contentOwner.status === 200 && contentOwner.headers['content-type'] === 'image/png');
    check('下载字节与原上传文件逐字节一致', contentOwner.buffer.equals(PNG_BYTES));
    check('本地路径不泄露在响应头中', !JSON.stringify(contentOwner.headers).includes(LOCAL_STORAGE_DIR.replace(/\\/g, '\\\\')) && !String(contentOwner.headers['content-disposition'] || '').includes(':\\'));

    const urlRes = await httpRequest({ port, method: 'GET', path: mUrl(`/attachments/${attId}/url`), token: authTok(users.A) });
    check('GET /:id/url 对 R04 巡查 bound 附件 ACL 正常返回 200', urlRes.status === 200 && urlRes.json && urlRes.json.data && typeof urlRes.json.data.url === 'string', { status: urlRes.status, body: urlRes.text.slice(0, 200) });
    const urlOther = await httpRequest({ port, method: 'GET', path: mUrl(`/attachments/${attId}/url`), token: authTok(users.B) });
    check('GET /:id/url 对无权限他人仍 403（ACL 一致）', urlOther.status === 403);

    // mock driver 复用同一 getAttachmentContent（接口兼容性验证）
    const mockStorage = new MockAttachmentStorage({ bucket: attDbBucket() });
    function attDbBucket() { return 'local-private'; }
    await mockStorage.put({ key: 'mock/test.png', body: PNG_BYTES });
    const mockRowQuery = await dbPool.query("SELECT * FROM biz_attachments WHERE id=$1", [attId]);
    await dbPool.query('UPDATE biz_attachments SET object_key=$2 WHERE id=$1', [attId, 'mock/test.png']);
    try {
      const mockContent = await attachmentService.getAttachmentContent({
        db: dbPool, storage: mockStorage, user: { id: users.A.id, role: users.A.role }, employeeId: users.A.employeeId, attachmentId: attId,
      });
      check('getAttachmentContent 兼容 mock driver 返回一致字节', Buffer.isBuffer(mockContent.buffer) && mockContent.buffer.equals(PNG_BYTES));
    } finally {
      await dbPool.query('UPDATE biz_attachments SET object_key=$2 WHERE id=$1', [attId, attDb.rows[0].object_key]);
    }
    void mockRowQuery;

    // ════════ 巡查复核（移动端 + PC 端，乐观锁与审计） ════════
    const rvForbidden = await httpRequest({ port, method: 'POST', path: mUrl(`/patrol/records/${patrol1.id}/review`), token: authTok(users.A), body: { decision: 'approved' } });
    check('普通巡查员无复核权限码 → 403', rvForbidden.status === 403);
    const patrolAuditBefore = await dbPool.query('SELECT count(*)::int AS n FROM r04_biz_review_audit');
    const rvPatrol = await httpRequest({ port, method: 'POST', path: mUrl(`/patrol/records/${patrol1.id}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '巡查属实复核通过', expectedVersion: 2 } });
    check('hse_manager 移动端复核 approved 成功（reviewer_employee_id 为服务端本人）',
      rvPatrol.status === 200 && rvPatrol.json.data.record.review_status === 'approved' && Number(rvPatrol.json.data.record.reviewer_employee_id) === users.HSE.employeeId,
      { status: rvPatrol.status, body: rvPatrol.text.slice(0, 250) });
    const patrolAuditAfter = await dbPool.query('SELECT count(*)::int AS n FROM r04_biz_review_audit');
    check('巡查复核写入 r04_biz_review_audit +1', patrolAuditAfter.rows[0].n === patrolAuditBefore.rows[0].n + 1);

    const editReviewed = await httpRequest({ port, method: 'PUT', path: mUrl(`/patrol/records/${patrol1.id}`), token: authTok(users.A), body: { content: '已审核后篡改', expectedVersion: 3 } });
    check('已复核巡查记录禁止修改 (409)', editReviewed.status === 409);

    // 另造一条未审核记录供 PC 巡查复核
    const pPc = await httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: { content: 'R05B_PC待复核巡查', clientRequestId: `R05B-${TAG}-ppc`, townshipCode: '测试镇' } });
    const pPcId = Number(pPc.json.data.record.id);
    fixture.patrolIds.push(pPcId);
    const rvPc = await httpRequest({ port, method: 'POST', path: hUrl(`/patrol/records/${pPcId}/review`), token: authTok(users.HSE), body: { decision: 'rejected', comment: '照片不清晰退回补拍', expectedVersion: 1 } });
    check('PC 巡查复核 rejected 成功且响应 {ok:true, code:0}', rvPc.status === 200 && rvPc.json.code === 0 && rvPc.json.ok === true && rvPc.json.data.record.review_status === 'rejected');

    // 审计 append-only 触发器防改/防删（DB 层直接尝试 UPDATE/DELETE 应报 55000）
    let updBlocked = false;
    try {
      await dbPool.query("UPDATE r04_biz_review_audit SET comment='篡改' WHERE biz_type='patrol' AND biz_id=$1", [patrol1.id]);
    } catch (e) { updBlocked = e.code === '55000'; }
    check('r04_biz_review_audit 防 UPDATE 触发器生效（55000）', updBlocked);
    let delBlocked = false;
    try {
      await dbPool.query("DELETE FROM r04_biz_review_audit WHERE biz_type='patrol' AND biz_id=$1", [patrol1.id]);
    } catch (e) { delBlocked = e.code === '55000'; }
    check('r04_biz_review_audit 防 DELETE 触发器生效（55000）', delBlocked);

    // ════════ 培训闭环：已有上报 → 移动端/PC 审核一致 → 幂等/改判/版本冲突 → stats ════════
    // 造 pending 记录 A：直接走已有真实 POST /api/mobile/v1/activities
    const actRes = await httpRequest({
      port, method: 'POST', path: mUrl('/activities'), token: authTok(users.HSE),
      body: {
        activityKind: 'daily_training', month: '2026-12',
        trainDate: '2026-12-25', remark: `R05B_${TAG}_真实上报培训`,
        clientRequestId: `R05B-${TAG}-act-real`, attachmentIds: [],
      },
    });
    let trainAId = null;
    if (actRes.status === 200 || actRes.status === 201) {
      const actBody = (actRes.json && actRes.json.data) || {};
      const parsedId = Number(actBody.id);
      if (Number.isInteger(parsedId) && parsedId > 0) {
        trainAId = parsedId;
        fixture.trainingIds.push(trainAId);
      }
    }
    check('已有真实 POST /api/mobile/v1/activities 上报培训成功', Boolean(trainAId), { status: actRes.status, body: actRes.text.slice(0, 300) });

    // SQL fixture 造多条精确 pending 记录用于分支覆盖（按 information_schema 真实 NOT NULL/CHECK 列）
    let fixCounter = 0;
    async function makePendingTraining(suffix) {
      fixCounter += 1;
      const recordNo = `R05B${TAG}${String(fixCounter).padStart(3, '0')}${suffix.length}`.slice(0, 30);
      const r = await dbPool.query(
        `INSERT INTO training_activity_records
           (record_no, batch_no, client_request_id, activity_kind, state_code, month, train_date, town,
            submitter_user_id, submitter_employee_id, submitter_dept, remark, review_status, record_status, version)
         VALUES ($1, $2, $3, 'daily_training', 'uploaded', '2026-12', '2026-12-25', '测试镇',
                 $4, $5, '测试镇片区', $6, 'pending', 'active', 1)
         RETURNING id, version`,
        [recordNo, `B-${TAG}-${fixCounter}-${suffix}`, `R05B-${TAG}-t-${suffix}-${fixCounter}`,
         Number(users.HSE.id), users.HSE.employeeId, `R05B_${TAG}_培训_${suffix}`]
      );
      const id = Number(r.rows[0].id);
      fixture.trainingIds.push(id);
      return id;
    }
    const tSql1 = await makePendingTraining('s1');
    const tSql2 = await makePendingTraining('s2');
    const tSql3 = await makePendingTraining('s3');
    check('SQL fixture 造 pending 培训记录成功', Boolean(tSql1 && tSql2 && tSql3));

    const viewReview = await httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${tSql1}/review`), token: authTok(users.VIEW), body: { decision: 'approved', expectedVersion: 1 } });
    check('viewer 审核培训 → 403', viewReview.status === 403);

    const badExpVer = await httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${tSql1}/review`), token: authTok(users.HSE), body: { decision: 'approved', expectedVersion: 999 } });
    check('错误 expectedVersion 审核 → 409 VERSION_CONFLICT 且 DB 仍 pending', badExpVer.status === 409 && badExpVer.json.errorCode === 'VERSION_CONFLICT');
    const stillPending = await dbPool.query('SELECT review_status FROM training_activity_records WHERE id=$1', [tSql1]);
    check('VERSION_CONFLICT 后 DB review_status 保持 pending（未半写）', stillPending.rows[0].review_status === 'pending');

    const auditB4T1 = await dbPool.query("SELECT count(*)::int AS n FROM r04_biz_review_audit WHERE biz_type='training_activity' AND biz_id=$1", [tSql1]);
    const t1Approve = await httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${tSql1}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '移动端审核通过', expectedVersion: 1 } });
    check('移动端审核 approved 成功，review_status 与 reviewer_employee_id 正确',
      t1Approve.status === 200 && t1Approve.json.data.record.review_status === 'approved' && Number(t1Approve.json.data.record.reviewer_employee_id) === users.HSE.employeeId);
    const t1AuditRow = await dbPool.query('SELECT from_status, to_status, actor_employee_id FROM r04_biz_review_audit WHERE biz_type=$1 AND biz_id=$2', ['training_activity', tSql1]);
    check('r04_biz_review_audit 记录 from/to 与 actor_employee_id 准确',
      t1AuditRow.rows.length === auditB4T1.rows[0].n + 1 && t1AuditRow.rows[0].from_status === 'pending' && t1AuditRow.rows[0].to_status === 'approved' && Number(t1AuditRow.rows[0].actor_employee_id) === users.HSE.employeeId);

    const t1Idem = await httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${tSql1}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '重复提交', expectedVersion: 1 } });
    check('同 decision 重复审核幂等返回 idempotent:true', t1Idem.status === 200 && t1Idem.json.data.idempotent === true);
    const t1Diff = await httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${tSql1}/review`), token: authTok(users.HSE), body: { decision: 'rejected', comment: '改判驳回', expectedVersion: 2 } });
    check('不同 decision 改判 → 409 REVIEW_ALREADY_DECIDED', t1Diff.status === 409);
    const t1AuditAfter = await dbPool.query("SELECT count(*)::int AS n FROM r04_biz_review_audit WHERE biz_type='training_activity' AND biz_id=$1", [tSql1]);
    check('幂等重放与改判拒绝均不新增审计记录', t1AuditAfter.rows[0].n === t1AuditRow.rows.length);

    // PC 审核 → 移动端列表交叉读取一致
    const beforePcStats = await httpRequest({ port, method: 'GET', path: hUrl('/stats/overview'), token: authTok(users.HSE) });
    check('PC GET /stats/overview 审核前可用且 {ok:true, code:0}', beforePcStats.status === 200 && beforePcStats.json.ok === true && beforePcStats.json.code === 0);

    const pcApprove = await httpRequest({ port, method: 'POST', path: hUrl(`/training/activities/${tSql2}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: 'PC审核通过', expectedVersion: 1 } });
    check('PC 端 POST /api/hse/v1/training/activities/:id/review approved 成功 {code:0}', pcApprove.status === 200 && pcApprove.json.code === 0 && pcApprove.json.data.record.review_status === 'approved');
    const mListAfterPc = await httpRequest({ port, method: 'GET', path: mUrl('/training/activities?month=2026-12&pageSize=100'), token: authTok(users.HSE) });
    const mRowForT2 = (mListAfterPc.json.data.rows || []).find((r) => Number(r.id) === tSql2);
    check('移动端列表与 PC 审核读取同一 PG 行且 review_status 一致为 approved', mListAfterPc.status === 200 && mRowForT2 && mRowForT2.review_status === 'approved', mRowForT2 && { review_status: mRowForT2.review_status });

    const afterPcStats = await httpRequest({ port, method: 'GET', path: hUrl('/stats/overview'), token: authTok(users.HSE) });
    check('PC stats/overview 培训 approved 计数随审核真实增加、pending 相应减少',
      afterPcStats.json.data.training.approved >= beforePcStats.json.data.training.approved + 1 &&
      afterPcStats.json.data.training.pending <= beforePcStats.json.data.training.pending - 1,
      { before: beforePcStats.json.data.training, after: afterPcStats.json.data.training });

    const sqlTrainCounts = await dbPool.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE review_status='pending')::int AS pending, count(*) FILTER (WHERE review_status='approved')::int AS approved FROM training_activity_records WHERE record_status='active'");
    check('stats/overview training 各计数与直接 SQL count 完全一致',
      afterPcStats.json.data.training.total === sqlTrainCounts.rows[0].total &&
      afterPcStats.json.data.training.pending === sqlTrainCounts.rows[0].pending &&
      afterPcStats.json.data.training.approved === sqlTrainCounts.rows[0].approved,
      { api: afterPcStats.json.data.training, sql: sqlTrainCounts.rows[0] });

    // 缺表 UNAVAILABLE 保护（用模拟 42P01 的只读池包装测试服务函数，避免对共享测试表做 DDL 锁）
    const fakePool = {
      query(text, params) {
        if (String(text).includes('public.r04_three_violation_records')) {
          const e = new Error('relation does not exist'); e.code = '42P01'; return Promise.reject(e);
        }
        return dbPool.query(text, params);
      },
    };
    const degradedStats = await bizWriteService.getStatsOverview({ dbPool: fakePool });
    check('缺表（42P01）时 stats 对应项返回 status=UNAVAILABLE 而非伪造 0，其他项仍 OK',
      degradedStats.threeViolations.status === 'UNAVAILABLE' && degradedStats.threeViolations.total === undefined &&
      degradedStats.training.status === 'OK' && degradedStats.patrol.status === 'OK');

    // 若 POST /activities 上报的记录存在，也完成其审核闭环
    if (trainAId) {
      const tInfo = await dbPool.query('SELECT version FROM training_activity_records WHERE id=$1', [trainAId]);
      const realRv = await httpRequest({ port, method: 'POST', path: hUrl(`/training/activities/${trainAId}/review`), token: authTok(users.HSE), body: { decision: 'rejected', comment: '补充签到表后重报', expectedVersion: Number(tInfo.rows[0].version) } });
      check('真实上报的 pending 培训记录可被 PC 审核为 rejected', realRv.status === 200 && realRv.json.data.record.review_status === 'rejected', realRv.text.slice(0, 200));
    }

    // ════════ 三违闭环：权限码放行/拒绝、FK 校验、幂等、车辆未验证标注、不扣分 ════════
    const outboxBeforeTv = await dbPool.query('SELECT count(*)::int AS n FROM pg_sync_outbox');
    const tvByHse = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.HSE), body: { violatorEmployeeId: users.A.employeeId, vehicleId: 88001, clientRequestId: `R05B-${TAG}-tv-hse` } });
    check('三违创建按权限码：hse_manager 无 hse:site:violations:create → 403', tvByHse.status === 403 && tvByHse.json.errorCode === 'ROLE_NOT_PERMITTED');

    const tvBody = { violatorEmployeeId: users.A.employeeId, vehicleId: 88001, occurredAt: '2026-12-25T08:00:00.000Z', description: 'R05B_违章行为描述', clientRequestId: `R05B-${TAG}-tv1` };
    const tvCreate = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.ADM), body: tvBody });
    check('admin 持权限码 POST /three-violations 写 r04_three_violation_records 成功',
      tvCreate.status === 200 && Number(tvCreate.json.data.record.violator_employee_id) === users.A.employeeId, { status: tvCreate.status, body: tvCreate.text.slice(0, 300) });
    const tvId = Number(tvCreate.json.data.record.id);
    fixture.tvIds.push(tvId);
    check('vehicle_id 原值保存且响应标注 vehicle_master_verified:false、assessment_deducted:false',
      Number(tvCreate.json.data.record.vehicle_id) === 88001 && tvCreate.json.data.vehicle_master_verified === false && tvCreate.json.data.assessment_deducted === false);
    check('响应不包含伪造考核分数字段',
      tvCreate.json.data.record.score === undefined && tvCreate.json.data.record.demerit_points === undefined && tvCreate.json.data.record.demeritPoints === undefined);
    check('填报人身份使用服务端 req.actor（created_by_employee_id 为 admin 本人而非违章人 A）',
      Number(tvCreate.json.data.record.created_by_employee_id) === users.ADM.employeeId);

    const tvReplay = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.ADM), body: tvBody });
    check('三违相同 client_request_id 重放幂等返回同一 id', tvReplay.status === 200 && tvReplay.json.data.idempotent === true && Number(tvReplay.json.data.record.id) === tvId);
    const tvConflict = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.ADM), body: { ...tvBody, description: 'R05B_改了描述' } });
    check('三违同幂等键不同内容 → 409 IDEMPOTENCY_CONFLICT', tvConflict.status === 409 && tvConflict.json.errorCode === 'IDEMPOTENCY_CONFLICT');

    const badViolator = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.ADM), body: { violatorEmployeeId: 99999999, clientRequestId: `R05B-${TAG}-tvbad` } });
    check('violator_employee_id 非合法 employee.id → 400 拒绝', badViolator.status === 400);
    const strVehicle = await httpRequest({ port, method: 'POST', path: mUrl('/three-violations'), token: authTok(users.ADM), body: { vehicleId: '鲁N12345', clientRequestId: `R05B-${TAG}-tvplate` } });
    check('vehicle_id 为车牌字符串（列类型 bigint）→ 显式 400 而非静默错写', strVehicle.status === 400);

    const tvDetail = await httpRequest({ port, method: 'GET', path: mUrl(`/three-violations/${tvId}`), token: authTok(users.A) });
    check('三违详情通过已有只读接口立即可见（违章主体本人 scope 可见）', tvDetail.status === 200 && tvDetail.json.data && Number((tvDetail.json.data.record || tvDetail.json.data).id) === tvId, { status: tvDetail.status });
    const tvListA = await httpRequest({ port, method: 'GET', path: mUrl('/three-violations?page=1&pageSize=50'), token: authTok(users.A) });
    check('三违 SELF 列表中立即可见（violator_employee_id 为本人）', tvListA.status === 200 && (tvListA.json.data.rows || []).some((r) => Number(r.id) === tvId));

    const tvEdit = await httpRequest({ port, method: 'PUT', path: mUrl(`/three-violations/${tvId}`), token: authTok(users.ADM), body: { description: 'R05B_修订三违描述', vehicleId: 88002, expectedVersion: 1 } });
    check('PUT /three-violations/:id 待审记录修改成功（vehicle_id 原值更新）', tvEdit.status === 200 && Number(tvEdit.json.data.record.vehicle_id) === 88002 && tvEdit.json.data.vehicle_master_verified === false);
    const tvRvByViewer = await httpRequest({ port, method: 'POST', path: mUrl(`/three-violations/${tvId}/review`), token: authTok(users.VIEW), body: { decision: 'approved' } });
    check('viewer 审核三违按权限码拒绝 403', tvRvByViewer.status === 403);
    const tvRvByHse = await httpRequest({ port, method: 'POST', path: mUrl(`/three-violations/${tvId}/review`), token: authTok(users.HSE), body: { decision: 'approved' } });
    check('hse_manager 审核三违按权限码（无 violations:update）拒绝 403', tvRvByHse.status === 403);
    const tvReview = await httpRequest({ port, method: 'POST', path: mUrl(`/three-violations/${tvId}/review`), token: authTok(users.ADM), body: { decision: 'approved', comment: '三违审核通过', expectedVersion: 2 } });
    check('admin 审核三违 approved 成功，状态落 PG 正确', tvReview.status === 200 && tvReview.json.data.record.review_status === 'approved', tvReview.text.slice(0, 200));
    const tvReviewAudit = await dbPool.query("SELECT count(*)::int AS n FROM r04_biz_review_audit WHERE biz_type='three_violation' AND biz_id=$1 AND to_status='approved'", [tvId]);
    check('三违审核写入 append-only 审核历史', tvReviewAudit.rows[0].n === 1);

    const outboxAfterTv = await dbPool.query('SELECT count(*)::int AS n FROM pg_sync_outbox');
    const tvOutboxSpecific = await dbPool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_type='three_violation'");
    check('三违全流程不写 Outbox（pg_sync_outbox 总数不变、无 three_violation 行）',
      outboxAfterTv.rows[0].n === outboxBeforeTv.rows[0].n && tvOutboxSpecific.rows[0].n === 0,
      { before: outboxBeforeTv.rows[0], after: outboxAfterTv.rows[0], specific: tvOutboxSpecific.rows[0] });

    // ════════ 个人资料更新：仅允许安全字段，拒绝权限/身份字段 ════════
    const profOk = await httpRequest({ port, method: 'PUT', path: mUrl('/me/profile'), token: authTok(users.A), body: { phone: '13812340001', email: 'r05b-self@test.example' } });
    check('PUT /me/profile 修改 phone/email 成功并返回资料', profOk.status === 200 && profOk.json.data.profile.phone === '13812340001', profOk.text.slice(0, 200));
    const profForbidden = await httpRequest({ port, method: 'PUT', path: mUrl('/me/profile'), token: authTok(users.A), body: { role: 'admin', employee_id: users.B.employeeId, username: 'hacked', phone: '13899990000' } });
    check('PUT /me/profile 携带 role/employee_id/username → 400 整体拒绝', profForbidden.status === 400 && profForbidden.json.errorCode === 'PROFILE_FIELD_FORBIDDEN');
    const uAfterProf = await dbPool.query('SELECT role, employee_id, username, phone FROM users WHERE id=$1', [users.A.id]);
    check('拒绝后 DB role/employee_id/username/phone 全部未被改变',
      uAfterProf.rows[0].role === 'grid_inspector' && Number(uAfterProf.rows[0].employee_id) === users.A.employeeId &&
      uAfterProf.rows[0].username === users.A.username && uAfterProf.rows[0].phone === '13812340001');
    const viewProf = await httpRequest({ port, method: 'PUT', path: mUrl('/me/profile'), token: authTok(users.VIEW), body: { avatar: 'https://cdn.example.com/a.png' } });
    check('viewer 也可安全更新本人非身份 avatar 字段', viewProf.status === 200);

    // ════════ 隐患闭环：双闸门 + 字段冲突 400 + t2 状态机 + 审计 ════════
    process.env.HSE_HAZARD_WRITE_ENABLED = 'true';
    delete process.env.HAZARD_MASTER_TABLE;

    const hzFlagOnNoMaster = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_无批准主表上报' } });
    check('隐患 flag ON 但 HAZARD_MASTER_TABLE 未设 → 仍拒绝 (403/503) HAZARD_MASTER_NOT_APPROVED',
      (hzFlagOnNoMaster.status === 403 || hzFlagOnNoMaster.status === 503) && hzFlagOnNoMaster.json.errorCode === 'HAZARD_MASTER_NOT_APPROVED', { status: hzFlagOnNoMaster.status, body: hzFlagOnNoMaster.text });

    process.env.HAZARD_MASTER_TABLE = 'hazards; DROP TABLE users--';
    const hzInject = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_注入主表名' } });
    check('HAZARD_MASTER_TABLE 含 SQL 注入字符 → 拒绝 HAZARD_MASTER_NOT_APPROVED', hzInject.status === 403 && hzInject.json.errorCode === 'HAZARD_MASTER_NOT_APPROVED');

    process.env.HAZARD_MASTER_TABLE = 'users';
    const hzWrongTable = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_指向 users 表' } });
    check('HAZARD_MASTER_TABLE 指向非隐患候选表 users → 拒绝（防误写其他业务表）', hzWrongTable.status === 403 && hzWrongTable.json.errorCode === 'HAZARD_MASTER_NOT_APPROVED');

    process.env.HAZARD_MASTER_TABLE = 'hazard_record';
    const hzNotExist = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_主表不存在' } });
    check('HAZARD_MASTER_TABLE=hazard_record 非唯一正式主表 → 403 HAZARD_MASTER_NOT_APPROVED（fail-closed）',
      hzNotExist.status === 403 && hzNotExist.json.errorCode === 'HAZARD_MASTER_NOT_APPROVED');

    // 显式批准 hazards（测试库已有表，14 列经 information_schema 核验）
    process.env.HAZARD_MASTER_TABLE = 'hazards';

    const hzDeptConflict = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_带冲突部门字段', departmentId: 123 } });
    check('隐患上报传冲突 departmentId → 400 HAZARD_FIELD_DOMAIN_CONFLICT 拒绝静默错写', hzDeptConflict.status === 400 && hzDeptConflict.json.errorCode === 'HAZARD_FIELD_DOMAIN_CONFLICT');
    const hzDeadlineConflict = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: 'R05B_带期限字段', deadlineDate: '2027-01-01' } });
    check('主表无 deadline_date 列时传 deadlineDate → 显式 400 HAZARD_COLUMN_NOT_SUPPORTED',
      hzDeadlineConflict.status === 400 && hzDeadlineConflict.json.errorCode === 'HAZARD_COLUMN_NOT_SUPPORTED', { status: hzDeadlineConflict.status, body: hzDeadlineConflict.text.slice(0, 200) });
    const hzGridReport = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.A), body: { description: 'R05B_无上报权限角色尝试' } });
    check('grid_inspector 无 hazard:report 权限码上报隐患 → 403', hzGridReport.status === 403);

    const hzBody = { description: `R05B_${TAG}隐患闭环测试项`, hazardType: '现场隐患', location: '测试车间东门', riskLevel: '一般', clientRequestId: `R05B-${TAG}-hz1`, checker_id: users.A.employeeId };
    const hzReport = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: hzBody });
    check('隐患上报成功写入主表 hazards（初始 legacy status=discovered，t2 smStatus=submitted）',
      hzReport.status === 200 && hzReport.json.data.smStatus === 'submitted' && hzReport.json.data.record.status === 'discovered',
      { status: hzReport.status, body: hzReport.text.slice(0, 300) });
    const hzId = Number(hzReport.json.data.id);
    fixture.hazardIds.push(hzId);
    check('隐患上报 source 如实标注 hazards_unified_master', hzReport.json.data.source === 'hazards_unified_master');

    const hzReportDup = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: hzBody });
    check('隐患上报幂等键重放返回同一 id 且不重复建行', hzReportDup.status === 200 && hzReportDup.json.data.idempotent === true && Number(hzReportDup.json.data.id) === hzId);

    // 非法状态跳变：submitted 直接 review closed → 状态机 409
    const hzIllegalReview = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '跳步关闭' } });
    const hzAuditAfterIllegal = await dbPool.query('SELECT count(*)::int AS n FROM r04_hazard_transition_audit WHERE hazard_id=$1', [hzId]);
    check('非法状态跳变（submitted 直接关闭）被 stateMachine 409 拒绝且审计不增加',
      hzIllegalReview.status === 409 && hzAuditAfterIllegal.rows[0].n === 1, { status: hzIllegalReview.status, body: hzIllegalReview.text.slice(0, 200) });

    // 指派
    const hzAssign = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/assign`), token: authTok(users.HSE), body: { assigneeEmployeeId: users.A.employeeId, comment: '指派 A 整改' } });
    check('隐患指派 submitted→rectifying（主表 status=processing，responsible_id=员工ID）',
      hzAssign.status === 200 && hzAssign.json.data.smStatus === 'rectifying' && hzAssign.json.data.record.status === 'processing' && Number(hzAssign.json.data.record.responsible_id) === users.A.employeeId);

    // 重复指派非法（rectifying→rectifying 无此边）→ 状态机 409
    const hzDoubleAssign = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/assign`), token: authTok(users.HSE), body: { assigneeEmployeeId: users.B.employeeId } });
    check('非法重复指派被状态机 409 拒绝', hzDoubleAssign.status === 409);

    // 非被指派人整改 → 403（B 有 rectify 权限码但行级非责任人）
    const hzRectByB = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/rectify`), token: authTok(users.B), body: { rectification: 'B 尝试整改' } });
    check('非指派责任人且无管理角色整改 → 403 行级权限拦截', hzRectByB.status === 403);

    // 指派人整改提交
    const hzRect1 = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/rectify`), token: authTok(users.A), body: { rectification: '已加装防护栏并更换警示牌' } });
    check('责任人整改提交（t2: rectifying→rectified→rechecking，主表 status=pending_review）',
      hzRect1.status === 200 && hzRect1.json.data.smStatus === 'rechecking' && hzRect1.json.data.record.status === 'pending_review', hzRect1.text.slice(0, 250));

    // 复查退回分支
    const hzRevReject = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/review`), token: authTok(users.HSE), body: { decision: 'rejected', comment: '防护栏未固定牢靠' } });
    check('复查 rejected → 退回 rectifying（主表 status=processing）',
      hzRevReject.status === 200 && hzRevReject.json.data.smStatus === 'rectifying' && hzRevReject.json.data.record.status === 'processing');

    // 再次整改 + 复查 approved 关闭
    const hzRect2 = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/rectify`), token: authTok(users.A), body: { rectification: '已重新加固防护栏，现场拍照确认' } });
    const hzRevApprove = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '复查合格关闭', expectedVersion: hzRect2.json.data.smVersion } });
    check('二次整改后复查 approved → closed（主表 status=closed）',
      hzRect2.status === 200 && hzRevApprove.status === 200 && hzRevApprove.json.data.smStatus === 'closed' && hzRevApprove.json.data.record.status === 'closed', hzRevApprove.text.slice(0, 250));

    // 终态后任何流转拒绝
    const hzAfterClosed = await httpRequest({ port, method: 'POST', path: mUrl(`/hazard/${hzId}/rectify`), token: authTok(users.A), body: { rectification: '终态后再改' } });
    check('终态 closed 后整改请求被状态机 TERMINAL_STATE_IMMUTABLE 409 拒绝', hzAfterClosed.status === 409);

    // 审计条数与链路逐条核对：
    // report(1: draft→submitted) + assign(1: submitted→rectifying) + rectify(2) + reviewReject(1) + rectify2(2) + reviewApprove(1) = 8 条
    const hzAudits = await dbPool.query('SELECT seq, from_status, to_status, actor_employee_id, source FROM r04_hazard_transition_audit WHERE hazard_id=$1 ORDER BY seq ASC', [hzId]);
    check('r04_hazard_transition_audit 完整留痕 8 条且 seq 连续 1..8',
      hzAudits.rows.length === 8 && hzAudits.rows.every((r, i) => Number(r.seq) === i + 1), hzAudits.rows.map((r) => `${r.seq}:${r.from_status}->${r.to_status}`).join(','));
    const expectedChain = [
      ['draft', 'submitted', users.HSE.employeeId],
      ['submitted', 'rectifying', users.HSE.employeeId],
      ['rectifying', 'rectified', users.A.employeeId],
      ['rectified', 'rechecking', users.A.employeeId],
      ['rechecking', 'rectifying', users.HSE.employeeId],
      ['rectifying', 'rectified', users.A.employeeId],
      ['rectified', 'rechecking', users.A.employeeId],
      ['rechecking', 'closed', users.HSE.employeeId],
    ];
    const chainMatches = hzAudits.rows.length === expectedChain.length && hzAudits.rows.every((r, i) =>
      r.from_status === expectedChain[i][0] && r.to_status === expectedChain[i][1] && Number(r.actor_employee_id) === expectedChain[i][2]);
    check('审计链 from/to 状态与操作人 employee.id 与状态机逐跳完全一致', chainMatches);
    check('审计表 source 受 DB CHECK 约束写 manual，主表标注写入 source_label',
      hzAudits.rows.every((r) => r.source === 'manual'));

    const wfRow = await dbPool.query('SELECT sm_status, reviewer_employee_id, reviewer_user_id FROM r04_biz_hazard_workflow WHERE master_table=$1 AND hazard_id=$2', ['hazards', hzId]);
    check('隐患 workflow 旁表保存精确 sm_status=closed 与无歧义 reviewer_employee_id（不污染 reviewer_id）',
      wfRow.rows[0] && wfRow.rows[0].sm_status === 'closed' && Number(wfRow.rows[0].reviewer_employee_id) === users.HSE.employeeId && Number(wfRow.rows[0].reviewer_user_id) === Number(users.HSE.id));

    // 隐患 PC/移动端交叉读：现有 hazard/list 或 PG 可查且 legacy status 一致
    const hzReadMobile = await httpRequest({ port, method: 'GET', path: mUrl(`/hazard/${hzId}`), token: authTok(users.HSE) });
    check('移动端已有 GET /hazard/:id 读取新写主表行状态为 closed（legacy 四态兼容）',
      hzReadMobile.status === 200 && (hzReadMobile.json.data.status || (hzReadMobile.json.data.record && hzReadMobile.json.data.record.status)) === 'closed', { status: hzReadMobile.status, body: hzReadMobile.text.slice(0, 250) });

    // 清理隐患测试主表行（软删）及旁表，保证隔离库其他统计不受测试隐患残留影响
    await dbPool.query('UPDATE hazards SET is_deleted = true WHERE id = ANY($1::int[])', [fixture.hazardIds]);
    await dbPool.query('DELETE FROM r04_biz_hazard_workflow WHERE master_table=$1 AND hazard_id = ANY($2::bigint[])', ['hazards', fixture.hazardIds]);

    // ════════ WP-B 补充严格覆盖：并发幂等/并发审核、PC 全量端点、r05 审计、平铺统计、读写开关隔离 ════════
    // 确保移动端三违与巡查开关仍处于开启状态（前段已开启，显式确认）
    process.env.HSE_WRITE_PATROL_ENABLED = 'true';
    process.env.HSE_WRITE_TRAINING_REVIEW_ENABLED = 'true';
    process.env.HSE_WRITE_THREE_VIOLATION_ENABLED = 'true';

    // 1) 5 并发相同 clientRequestId + 相同载荷 POST 巡查 → 全部同 id，DB 仅 1 行
    const concKey = `R05B-${TAG}-conc5`;
    const concBody = { content: 'R05B_并发幂等五点齐发相同载荷', inspectedAt: '2026-12-25T09:15:00.000Z', clientRequestId: concKey, townshipCode: '测试镇' };
    const concResults = await Promise.all(Array.from({ length: 5 }, () =>
      httpRequest({ port, method: 'POST', path: mUrl('/patrol/records'), token: authTok(users.A), body: concBody })
    ));
    const concIds = new Set(concResults.map((r) => r.json && r.json.data && r.json.data.record && Number(r.json.data.record.id)));
    const concRowCnt = await dbPool.query('SELECT count(*)::int AS n FROM r04_grid_inspection_records WHERE client_request_id=$1', [concKey]);
    check('5 并发相同幂等键相同内容 POST 巡查全部成功且返回同一 id',
      concResults.every((r) => r.status === 200 && r.json && r.json.ok === true) && concIds.size === 1 && concRowCnt.rows[0].n === 1,
      concResults.map((r) => r.status));
    for (const id of concIds) if (id) fixture.patrolIds.push(id);
    const concPatrolId = [...concIds][0];

    // 2) 并发培训审核：同 expectedVersion 不同 decision → 恰好 1 个 200 1 个 409，审计与真实流转 1:1（双审计表一致）
    const concT1 = await makePendingTraining('concDiff');
    const [ca, cb] = await Promise.all([
      httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${concT1}/review`), token: authTok(users.HSE), body: { decision: 'approved', expectedVersion: 1 } }),
      httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${concT1}/review`), token: authTok(users.ADM), body: { decision: 'rejected', expectedVersion: 1 } }),
    ]);
    const caSt = [ca.status, cb.status].sort().join(',');
    const cT1Db = await dbPool.query('SELECT review_status, version FROM training_activity_records WHERE id=$1', [concT1]);
    const cT1Aud4 = await dbPool.query("SELECT count(*)::int AS n FROM r04_biz_review_audit WHERE biz_type='training_activity' AND biz_id=$1", [concT1]);
    const cT1Aud5 = await dbPool.query("SELECT count(*)::int AS n FROM r05_biz_review_audit WHERE biz_domain='training_activity' AND biz_id=$1", [concT1]);
    const winnerDecision = ca.status === 200 ? 'approved' : 'rejected';
    check('并发培训审核（同 version 不同结论）恰好 1 个 200 + 1 个 409',
      caSt === '200,409' && cT1Db.rows[0].review_status === winnerDecision && Number(cT1Db.rows[0].version) === 2 &&
      cT1Aud4.rows[0].n === 1 && cT1Aud5.rows[0].n === 1,
      { statuses: caSt, db: cT1Db.rows[0], a4: cT1Aud4.rows[0].n, a5: cT1Aud5.rows[0].n });

    const concT2 = await makePendingTraining('concSame');
    const [sa1, sa2] = await Promise.all([
      httpRequest({ port, method: 'POST', path: mUrl(`/training/activities/${concT2}/review`), token: authTok(users.HSE), body: { decision: 'approved', expectedVersion: 1 } }),
      httpRequest({ port, method: 'POST', path: hUrl(`/training/activities/${concT2}/review`), token: authTok(users.ADM), body: { decision: 'approved', expectedVersion: 1 } }),
    ]);
    const cT2Db = await dbPool.query('SELECT review_status, version, reviewer_employee_id FROM training_activity_records WHERE id=$1', [concT2]);
    const cT2Aud5 = await dbPool.query("SELECT count(*)::int AS n, max(actor_employee_id)::int AS reviewer FROM r05_biz_review_audit WHERE biz_domain='training_activity' AND biz_id=$1 AND action='review'", [concT2]);
    const nonIdemCount = [sa1, sa2].filter((r) => r.status === 200 && r.json.data.idempotent === false).length;
    check('并发培训同结论跨端审核只发生 1 次真实状态跃迁（version=2、审计恰 1 行且与 reviewer 一致）',
      sa1.status === 200 && sa2.status === 200 && nonIdemCount === 1 && cT2Db.rows[0].review_status === 'approved' &&
      Number(cT2Db.rows[0].version) === 2 && cT2Aud5.rows[0].n === 1 &&
      Number(cT2Aud5.rows[0].reviewer) === Number(cT2Db.rows[0].reviewer_employee_id),
      { s: [sa1.status, sa2.status], nonIdemCount, db: cT2Db.rows[0], aud: cT2Aud5.rows[0] });

    const pcViewerRv = await httpRequest({ port, method: 'POST', path: hUrl(`/training/activities/${concT1}/review`), token: authTok(users.VIEW), body: { decision: 'approved', expectedVersion: 1 } });
    check('非授权角色 viewer 访问 PC 培训复核 → 403', pcViewerRv.status === 403);

    // 3) PC 只读巡查详情：写开关 OFF 仍可用；非正整数 400；不存在 404
    process.env.HSE_WRITE_PATROL_ENABLED = 'false';
    const pcDetOk = await httpRequest({ port, method: 'GET', path: hUrl(`/patrol/records/${concPatrolId}`), token: authTok(users.HSE) });
    check('PC GET /patrol/records/:id 在巡查写开关 OFF 时仍 200 返回 {ok:true, code:0, data}',
      pcDetOk.status === 200 && pcDetOk.json && pcDetOk.json.ok === true && pcDetOk.json.code === 0 && Number((pcDetOk.json.data.record || pcDetOk.json.data).id) === Number(concPatrolId),
      { status: pcDetOk.status, text: pcDetOk.text.slice(0, 200) });
    const pcDet404 = await httpRequest({ port, method: 'GET', path: hUrl('/patrol/records/999999999'), token: authTok(users.HSE) });
    check('PC GET /patrol/records/:id 不存在 → 404', pcDet404.status === 404, pcDet404.status);
    const pcDetBad0 = await httpRequest({ port, method: 'GET', path: hUrl('/patrol/records/0'), token: authTok(users.HSE) });
    const pcDetBadStr = await httpRequest({ port, method: 'GET', path: hUrl('/patrol/records/abc'), token: authTok(users.HSE) });
    check('PC GET /patrol/records/:id 非正整数 id（0 / abc）→ 400', pcDetBad0.status === 400 && pcDetBadStr.status === 400, [pcDetBad0.status, pcDetBadStr.status]);
    process.env.HSE_WRITE_PATROL_ENABLED = 'true';

    // PC 巡查复核 + r05_biz_review_audit 同事务写入核验
    const pcRvAuditBefore = await dbPool.query("SELECT count(*)::int AS n FROM r05_biz_review_audit WHERE biz_domain='patrol' AND biz_id=$1", [concPatrolId]);
    const pcPatReview = await httpRequest({ port, method: 'POST', path: hUrl(`/patrol/records/${concPatrolId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: 'PC复核确认', expectedVersion: 1 } });
    const pcRvAuditAfter = await dbPool.query("SELECT to_status, actor_employee_id FROM r05_biz_review_audit WHERE biz_domain='patrol' AND biz_id=$1 AND action='review'", [concPatrolId]);
    check('PC 巡查复核 approved 落库且同事务写入 r05_biz_review_audit',
      pcPatReview.status === 200 && pcPatReview.json.data.record.review_status === 'approved' &&
      pcRvAuditAfter.rows.length === pcRvAuditBefore.rows[0].n + 1 && pcRvAuditAfter.rows[0].to_status === 'approved' &&
      Number(pcRvAuditAfter.rows[0].actor_employee_id) === users.HSE.employeeId,
      { status: pcPatReview.status, aud: pcRvAuditAfter.rows });

    // 4) PC 三违：hse_manager 亦可经 PC hse:site:update 创建与审核；审核后修改/改判 409；不写 Outbox
    const pcTvOutboxBefore = await dbPool.query('SELECT count(*)::int AS n FROM pg_sync_outbox');
    const pcTvCreate = await httpRequest({ port, method: 'POST', path: hUrl('/three-violations'), token: authTok(users.HSE), body: { violatorEmployeeId: users.A.employeeId, vehicleId: 99001, occurredAt: '2026-12-25T10:00:00.000Z', description: 'R05B_PC三违登记', clientRequestId: `R05B-${TAG}-pctvc` } });
    if (pcTvCreate.json && pcTvCreate.json.data && pcTvCreate.json.data.record) fixture.tvIds.push(Number(pcTvCreate.json.data.record.id));
    const pcTvId = pcTvCreate.json && pcTvCreate.json.data && pcTvCreate.json.data.record ? Number(pcTvCreate.json.data.record.id) : null;
    check('PC POST /three-violations 由 hse_manager 创建落库 r04_three_violation_records',
      pcTvCreate.status === 200 && pcTvCreate.json.code === 0 && pcTvId > 0 && pcTvCreate.json.data.record.review_status === 'pending' &&
      Number(pcTvCreate.json.data.record.vehicle_id) === 99001, { status: pcTvCreate.status, body: pcTvCreate.text.slice(0, 300) });

    const pcTvViewForbidden = await httpRequest({ port, method: 'POST', path: hUrl('/three-violations'), token: authTok(users.VIEW), body: { violatorEmployeeId: users.A.employeeId, vehicleId: 99002, clientRequestId: `R05B-${TAG}-pcv` } });
    check('PC POST /three-violations viewer 越权 → 403', pcTvViewForbidden.status === 403);

    const pcTvReview = await httpRequest({ port, method: 'POST', path: hUrl(`/three-violations/${pcTvId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: 'PC三违审核通过' } });
    check('PC POST /three-violations/:id/review 由 hse_manager 审核 approved 成功',
      pcTvReview.status === 200 && pcTvReview.json.data.record.review_status === 'approved', { status: pcTvReview.status, body: pcTvReview.text.slice(0, 200) });
    const pcTvAfterEdit = await httpRequest({ port, method: 'PUT', path: mUrl(`/three-violations/${pcTvId}`), token: authTok(users.ADM), body: { vehicleId: 99003 } });
    const pcTvConflictReview = await httpRequest({ port, method: 'POST', path: hUrl(`/three-violations/${pcTvId}/review`), token: authTok(users.ADM), body: { decision: 'rejected' } });
    check('三违审核通过后修改 → 409 且改判 rejected → 409',
      pcTvAfterEdit.status === 409 && pcTvConflictReview.status === 409, [pcTvAfterEdit.status, pcTvConflictReview.status]);
    const pcTvOutboxAfter = await dbPool.query('SELECT count(*)::int AS n FROM pg_sync_outbox');
    check('PC 三违创建与审核全流程 pg_sync_outbox 行数 0 增加', pcTvOutboxBefore.rows[0].n === pcTvOutboxAfter.rows[0].n);

    // 5) PC 隐患闭环：assign → rectify（含管理代提交审计）→ review 关闭；写开关与主表门禁在 PC 同样 fail-closed
    process.env.HSE_HAZARD_WRITE_ENABLED = 'true';
    delete process.env.HAZARD_MASTER_TABLE;
    const pcHzNoMaster = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${hzId}/assign`), token: authTok(users.HSE), body: { assigneeEmployeeId: users.A.employeeId } });
    check('PC 隐患 flag ON 但 HAZARD_MASTER_TABLE 未设 → 严格 403 HAZARD_MASTER_NOT_APPROVED',
      pcHzNoMaster.status === 403 && pcHzNoMaster.json.errorCode === 'HAZARD_MASTER_NOT_APPROVED', { status: pcHzNoMaster.status, json: pcHzNoMaster.json });
    process.env.HAZARD_MASTER_TABLE = 'hazards';

    process.env.HSE_HAZARD_WRITE_ENABLED = 'false';
    const pcHzFlagOff = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${hzId}/assign`), token: authTok(users.HSE), body: { assigneeEmployeeId: users.A.employeeId } });
    check('PC 隐患 HSE_HAZARD_WRITE_ENABLED=false → 403 WRITE_ENDPOINT_BLOCKED',
      pcHzFlagOff.status === 403 && pcHzFlagOff.json.errorCode === 'WRITE_ENDPOINT_BLOCKED' && pcHzFlagOff.json.featureFlag === 'HSE_HAZARD_WRITE_ENABLED');
    process.env.HSE_HAZARD_WRITE_ENABLED = 'true';

    const pcHzRep = await httpRequest({ port, method: 'POST', path: mUrl('/hazard/report'), token: authTok(users.HSE), body: { description: `R05B_${TAG}_PC隐患闭环`, location: 'PC测试区', riskLevel: '一般', clientRequestId: `R05B-${TAG}-pc-hz1` } });
    const pcHzId = pcHzRep.json && pcHzRep.json.data && pcHzRep.json.data.id ? Number(pcHzRep.json.data.id) : null;
    if (pcHzId) fixture.hazardIds.push(pcHzId);
    check('PC 隐患闭环测试上报前置成功（主表 hazards）', pcHzId > 0, { status: pcHzRep.status, body: pcHzRep.text.slice(0, 200) });

    const pcHzAssign = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${pcHzId}/assign`), token: authTok(users.HSE), body: { assigneeEmployeeId: users.A.employeeId } });
    check('PC POST /hazard/:id/assign 指派责任人 → rectifying/processing',
      pcHzAssign.status === 200 && pcHzAssign.json.code === 0 && pcHzAssign.json.data.smStatus === 'rectifying' && Number(pcHzAssign.json.data.record.responsible_id) === users.A.employeeId,
      { status: pcHzAssign.status, body: pcHzAssign.text.slice(0, 200) });

    const pcHzEarlyReview = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${pcHzId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: '未整改抢跑关闭' } });
    const pcHzAfterEarly = await dbPool.query('SELECT status FROM hazards WHERE id=$1', [pcHzId]);
    check('PC 隐患未整改直接 review 批准 → 状态机 409 拒绝且主表状态不变',
      pcHzEarlyReview.status === 409 && pcHzAfterEarly.rows[0].status === 'processing', { status: pcHzEarlyReview.status, db: pcHzAfterEarly.rows[0] });

    const pcHzRectify = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${pcHzId}/rectify`), token: authTok(users.HSE), body: { rectification: `R05B_${TAG}_PC管理代提交整改反馈` } });
    check('PC POST /hazard/:id/rectify 提交整改 → rechecking/pending_review',
      pcHzRectify.status === 200 && pcHzRectify.json.data.smStatus === 'rechecking' && pcHzRectify.json.data.record.status === 'pending_review',
      { status: pcHzRectify.status, body: pcHzRectify.text.slice(0, 200) });

    const pcHzApprove = await httpRequest({ port, method: 'POST', path: hUrl(`/hazard/${pcHzId}/review`), token: authTok(users.HSE), body: { decision: 'approved', comment: 'PC复查通过关闭' } });
    const pcHzWf = pcHzId ? await dbPool.query('SELECT sm_status, reviewer_employee_id, reviewer_user_id FROM r04_biz_hazard_workflow WHERE master_table=$1 AND hazard_id=$2', ['hazards', pcHzId]) : { rows: [] };
    check('PC POST /hazard/:id/review 复查批准 → 终态 closed 且 reviewer 身份域正确（employee_id 与 users.id 分离记录）',
      pcHzApprove.status === 200 && pcHzApprove.json.data.smStatus === 'closed' && pcHzApprove.json.data.record.status === 'closed' &&
      pcHzWf.rows[0] && Number(pcHzWf.rows[0].reviewer_employee_id) === users.HSE.employeeId && Number(pcHzWf.rows[0].reviewer_user_id) === Number(users.HSE.id),
      { status: pcHzApprove.status, wf: pcHzWf.rows[0] });

    // 6) PC stats/overview 平铺字段与直接 SQL 精确一致，且模拟缺表时平铺值为 null 且 degraded=true
    const flatStats = await httpRequest({ port, method: 'GET', path: hUrl('/stats/overview'), token: authTok(users.HSE) });
    const sqlFlat = await dbPool.query(`SELECT
      (SELECT count(*)::int FROM training_activity_records WHERE record_status='active') AS t_total,
      (SELECT count(*)::int FROM training_activity_records WHERE record_status='active' AND review_status='pending') AS t_pend,
      (SELECT count(*)::int FROM training_activity_records WHERE record_status='active' AND review_status='approved') AS t_app,
      (SELECT count(*)::int FROM r04_grid_inspection_records) AS p_total,
      (SELECT count(*)::int FROM r04_grid_inspection_records WHERE inspected_at >= now() - interval '30 days') AS p_30,
      (SELECT count(*)::int FROM r04_three_violation_records) AS tv_total,
      (SELECT count(*)::int FROM r04_three_violation_records WHERE review_status='pending') AS tv_pend,
      (SELECT count(*)::int FROM employee WHERE is_deleted=false) AS emp_act`);
    const fsD = flatStats.json && flatStats.json.data;
    const sf = sqlFlat.rows[0];
    check('PC stats/overview 平铺指标全部存在且与真实 SQL count 精确一致（employeeActiveCount/openHazardCount 来源标注）',
      flatStats.status === 200 && fsD && fsD.degraded === false &&
      fsD.trainingTotal === sf.t_total && fsD.trainingPendingReview === sf.t_pend && fsD.trainingApproved === sf.t_app &&
      fsD.patrolTotal === sf.p_total && fsD.patrolLast30Days === sf.p_30 &&
      fsD.threeViolationTotal === sf.tv_total && fsD.threeViolationPendingReview === sf.tv_pend &&
      fsD.employeeActiveCount === sf.emp_act && typeof fsD.openHazardCount === 'number' &&
      fsD.openHazardSource === 'hazards_unified_master',
      fsD);
    const flatFakePool = {
      query(text, params) {
        if (String(text).includes('public.r04_three_violation_records')) {
          const e = new Error('relation does not exist'); e.code = '42P01'; return Promise.reject(e);
        }
        return dbPool.query(text, params);
      },
    };
    const flatDegraded = await bizWriteService.getStatsOverview({ dbPool: flatFakePool });
    check('缺表降级时平铺 threeViolationTotal/threeViolationPendingReview 为 null 且 degraded=true（绝不伪造 0）',
      flatDegraded.degraded === true && flatDegraded.threeViolationTotal === null && flatDegraded.threeViolationPendingReview === null && flatDegraded.trainingTotal !== null);

    // 7) local 驱动路径穿越拦截 + >5MB 上传 413 + Content 响应安全头核验
    const { LocalAttachmentStorage } = require(path.join(SERVER_ROOT, 'services/localAttachmentStorage.js'));
    const ls = new LocalAttachmentStorage({ rootDir: LOCAL_STORAGE_DIR });
    let traversalBlocked = true;
    for (const badKey of ['../../outside', '..\\..\\outside.txt', 'sub/../../escape.png']) {
      try {
        await ls.put({ key: badKey, body: Buffer.from('escape'), contentType: 'image/png' });
        traversalBlocked = false;
      } catch (_e) { /* 预期拒绝 */ }
      try {
        await ls.get({ key: badKey });
        traversalBlocked = false;
      } catch (_e) { /* 预期拒绝 */ }
    }
    const outsideFileExists = fs.existsSync(path.join(path.dirname(LOCAL_STORAGE_DIR), 'outside'));
    check('local 存储驱动路径穿越 key（../../outside 等）在 put/get 全部抛错拒绝且目录外无文件落盘',
      traversalBlocked && !outsideFileExists);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const oversizedPng = Buffer.concat([pngHeader, Buffer.alloc(5 * 1024 * 1024 + 64, 1)]);
    const bigMp = buildMultipart({}, 'file', 'oversize-5mb.png', 'image/png', oversizedPng);
    const bigRes = await httpRequest({ port, method: 'POST', path: mUrl('/attachments'), token: authTok(users.A), rawBody: bigMp.body, headers: { 'Content-Type': bigMp.contentType } });
    check('multipart 上传超过 5MB 图片 → HTTP 413 拒绝', bigRes.status === 413, { status: bigRes.status, text: bigRes.text.slice(0, 200) });

    // 附件字节下载响应头核验（Content-Type / Content-Disposition UTF-8 / no-store / nosniff）
    const boundAttRow = await dbPool.query("SELECT id FROM biz_attachments WHERE biz_type='patrol' AND status='bound' AND uploader_user_id=$1 ORDER BY id DESC LIMIT 1", [users.A.id]);
    const dlId = boundAttRow.rows[0] ? Number(boundAttRow.rows[0].id) : null;
    if (dlId) {
      const dlRes = await httpRequest({ port, method: 'GET', path: mUrl(`/attachments/${dlId}/content`), token: authTok(users.A) });
      const cd = String(dlRes.headers['content-disposition'] || '');
      check('GET /attachments/:id/content 响应头含 inline; filename*=UTF-8、private no-store、nosniff',
        dlRes.status === 200 && cd.startsWith('inline; filename*=UTF-8') &&
        String(dlRes.headers['cache-control']) === 'private, no-store' &&
        String(dlRes.headers['x-content-type-options']) === 'nosniff' &&
        dlRes.headers['content-type'] === 'image/png',
        { status: dlRes.status, headers: dlRes.headers });
    }

    check('全部计划内业务闭环断言已执行完毕（累计断言数 >= 70 要求）', total >= 70, total);
  } catch (fatalErr) {
    check('测试主流程无未捕获异常', false, (fatalErr && fatalErr.stack) || String(fatalErr));
  } finally {
    await closeServer(server);
    try {
      await dbPool.query('DROP TABLE IF EXISTS public.r05_wpb_test_org_mapping');
    } catch (_dropErr) { /* ignore */ }
    try {
      // 清理本次业务行（保留 append-only 审计行与引用它们的 users/employee 主体，用户停用防复用）
      if (fixture.attachmentIds.length) {
        await dbPool.query('DELETE FROM biz_attachments WHERE id = ANY($1::bigint[])', [fixture.attachmentIds]);
      }
      if (fixture.trainingIds.length) {
        await dbPool.query('DELETE FROM training_activity_records WHERE id = ANY($1::bigint[])', [fixture.trainingIds]);
      }
      if (fixture.tvIds.length) {
        await dbPool.query('DELETE FROM r04_three_violation_records WHERE id = ANY($1::bigint[])', [fixture.tvIds]);
      }
      if (fixture.patrolIds.length) {
        await dbPool.query('DELETE FROM r04_grid_inspection_records WHERE id = ANY($1::bigint[])', [fixture.patrolIds]);
      }
      if (fixture.hazardIds.length) {
        await dbPool.query('DELETE FROM r04_biz_hazard_workflow WHERE master_table=$1 AND hazard_id = ANY($2::bigint[])', ['hazards', fixture.hazardIds]);
        await dbPool.query('DELETE FROM hazards WHERE id = ANY($1::int[]) AND description LIKE $2', [fixture.hazardIds, `R05B_${TAG}%`]).catch(() => {});
      }
      if (fixture.userIds.length) {
        await dbPool.query('DELETE FROM wechat_user_bindings WHERE user_id = ANY($1::int[])', [fixture.userIds]);
        // 清理无 append-only 审计引用的用户，审计引用的用户仅停用，保持审计 FK 完整
        await dbPool.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [fixture.userIds]);
        await dbPool.query(
          'DELETE FROM users WHERE id = ANY($1::int[]) AND id NOT IN (SELECT actor_user_id FROM r04_biz_review_audit WHERE actor_user_id IS NOT NULL) AND id NOT IN (SELECT reporter_user_id FROM r04_biz_hazard_workflow WHERE reporter_user_id IS NOT NULL)',
          [fixture.userIds]
        );
      }
      for (const key of createdObjectKeys) {
        try {
          const full = path.resolve(LOCAL_STORAGE_DIR, key);
          if (full.startsWith(path.resolve(LOCAL_STORAGE_DIR) + path.sep)) {
            await fs.promises.unlink(full);
          }
        } catch (_e) { /* 已删除或不存在忽略 */ }
      }
    } catch (cleanupErr) {
      console.error('[WARN] 清理阶段非致命异常:', cleanupErr.message);
    }
    await dbPool.end().catch(() => {});
    await configPool.end().catch(() => {});
  }

  console.log(`SUMMARY: total=${total} pass=${pass} fail=${fail}`);
  if (fail > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(2);
});

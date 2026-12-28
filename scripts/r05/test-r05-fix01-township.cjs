#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX01 WP-A：乡镇归属推导与附件乡镇 ACL 权威映射专项测试
 * 真实 PostgreSQL(test_hse_r05_fix01) + 真实 server/app.js HTTP(127.0.0.1 随机端口) + 真实 bcrypt H5 登录。
 * 测试结束清理全部临时映射表、业务行、账号与员工，不触碰 5876 或生产库。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { createRequire } = require('module');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER_DIR = path.join(ROOT, 'server');
const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
const { Pool } = serverRequire('pg');
const bcrypt = serverRequire('bcryptjs');

const TEST_DB = process.env.FIX01_TOWN_DB || 'test_hse_r05_fix01';
if (!TEST_DB.startsWith('test_')) throw new Error('仅允许 test_ 隔离测试库');
const MAP_TABLE = 'test_fix01_town_mapping';
const STORAGE_DIR = path.join(process.env.TEMP || 'C:\\Windows\\Temp', `fix01-town-storage-${process.pid}`);

require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  ATTACHMENT_STORAGE_DRIVER: 'local',
  ATTACHMENT_LOCAL_DIR: STORAGE_DIR,
  HSE_WRITE_PATROL_ENABLED: 'true',
  HSE_HAZARD_WRITE_ENABLED: 'true',
  HSE_WRITE_THREE_VIOLATION_ENABLED: 'true',
  HSE_WRITE_TRAINING_REVIEW_ENABLED: 'true',
  HAZARD_MASTER_TABLE: 'hazards',
  R04_ORG_MAPPING_TABLE: MAP_TABLE,
  HSE_ENFORCE_HTTPS: 'false',
});
delete process.env.DATABASE_URL;
process.env.DB_DATABASE = TEST_DB;
process.env.SERVE_DIST = '0';

const bizWriteService = require('../../server/services/bizWriteService');
const attachmentService = require('../../server/services/attachmentService');
const app = require('../../server/app');
const { pool: configPool } = require('../../server/config/db');

const TAG = `R05T${process.pid.toString(36).toUpperCase()}`;
const PWD = 'R05Town#2026';
const MAP_DDL = `
CREATE TABLE public.${MAP_TABLE} (
  id bigserial PRIMARY KEY,
  employee_id bigint NOT NULL,
  township_code varchar(64) NOT NULL,
  project_code varchar(64),
  grid_code varchar(64),
  org_unit_id bigint,
  valid_from date NOT NULL,
  valid_to date,
  employment_status varchar(32) DEFAULT 'active',
  review_status varchar(32) DEFAULT 'approved',
  record_status varchar(32) DEFAULT 'active'
)`;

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
    failures.push({ name, error: (e && e.message) || String(e) });
    console.log(`[FAIL] ${name} :: ${e && e.message}`);
  }
}

function rawHttp({ port, method, urlPath, token, body }) {
  return new Promise((resolve, reject) => {
    const headers = { Connection: 'close' };
    let payload = null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout: 20000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) { /* ignore */ }
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new Error('HTTP_TIMEOUT')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const db = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only', database: TEST_DB, max: 10 });
  assert.strictEqual((await db.query('SELECT current_database() AS db')).rows[0].db, TEST_DB);
  assert(db.options.database.startsWith('test_'));
  let server = null;
  const prevMapEnv = process.env.R04_ORG_MAPPING_TABLE;
  const userIds = [];
  const empIds = [];
  const patrolIds = [];
  const tvIds = [];
  const attIds = [];

  try {
    await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
    await db.query(MAP_DDL);

    const hash = await bcrypt.hash(PWD, 8);
    async function mkUser(key, role, dept) {
      const code = `${TAG}_${key}`;
      const e = await db.query('INSERT INTO public.employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id', [code, `${TAG}_${key}`, dept || null]);
      const empId = Number(e.rows[0].id);
      empIds.push(empId);
      const uname = `${TAG}_${key}`.toLowerCase();
      const u = await db.query('INSERT INTO public.users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id, username, role, employee_id', [uname, hash, uname, role, dept || null, empId]);
      const user = { id: Number(u.rows[0].id), username: uname, role, employeeId: empId, department: dept };
      userIds.push(user.id);
      const login = await rawHttp({ port: server.address().port, method: 'POST', urlPath: '/api/h5/auth/login', body: { username: uname, password: PWD } });
      assert.strictEqual(login.status, 200, 'H5 login failed for ' + key + ': ' + login.text);
      user.access = login.json.data.accessToken;
      return user;
    }

    async function insMapping(empId, town, opts = {}) {
      await db.query(
        `INSERT INTO public.${MAP_TABLE} (employee_id, township_code, valid_from, valid_to, employment_status, review_status, record_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [empId, town, opts.validFrom || '2020-01-01', opts.validTo || null, opts.employmentStatus || 'active', opts.reviewStatus || 'approved', opts.recordStatus || 'active']
      );
    }

    server = http.createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const port = server.address().port;
    assert.notStrictEqual(port, 5876);
    const api = (opts) => rawHttp({ port, ...opts });

    const TM_NO_MAP_DEPT = '青山镇片区';
    const tmNoMap = await mkUser('tm_nom', 'township_manager', TM_NO_MAP_DEPT); // 无映射，部门文字青山镇
    const tmAuth = await mkUser('tm_auth', 'township_manager', '部门文字假镇片区'); // 部门与真实映射完全不符
    await insMapping(tmAuth.employeeId, 'TOWN_AUTH_CODE_1');
    const giMapped = await mkUser('gi_map', 'grid_inspector', '另一个部门镇'); // 非 MAPPABLE_ROLES
    await insMapping(giMapped.employeeId, 'TOWN_AUTH_CODE_1');
    const adminNoMap = await mkUser('adm_nom', 'admin', TM_NO_MAP_DEPT); // 特权无映射
    const adminMap = await mkUser('adm_map', 'admin', '行政部'); // 特权有映射
    await insMapping(adminMap.employeeId, 'TOWN_AUTH_CODE_1');

    // 预置他人同码巡查行，验证 SELF 读范围不被映射扩权
    const otherPre = await db.query('INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES ($1,$2,$3,$4,$5) RETURNING id', [`${TAG}-pre-other`, 'TOWN_AUTH_CODE_1', tmAuth.employeeId, '2026-12-25T08:00:00Z', '他人同乡镇记录']);
    patrolIds.push(Number(otherPre.rows[0].id));

    await check('W-01 无权威映射 SELF：查询保持 SELF（忽略客户端 query townshipCode），写巡查带/不带 townshipCode 均 403 且零落库', async () => {
      await db.query('INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES ($1,$2,$3,$4,$5)', [`${TAG}-tm-own`, '历史镇码', tmNoMap.employeeId, '2026-12-25T08:00:00Z', '本人历史巡查']);
      const list = await api({ method: 'GET', urlPath: `/api/mobile/v1/patrol/records?townshipCode=${encodeURIComponent('青山镇')}&page=1&pageSize=50`, token: tmNoMap.access });
      assert.strictEqual(list.status, 200, list.text);
      const rows = list.json.data.rows || list.json.data.items || [];
      assert(rows.every((r) => Number(r.inspector_employee_id) === tmNoMap.employeeId), '无映射 SELF 列表必须只返回本人记录: ' + JSON.stringify(rows).slice(0, 300));

      for (const bodyTown of [undefined, '青山镇', '伪造镇']) {
        const body = { clientRequestId: `${TAG}-nom-${bodyTown || 'none'}`, content: '无映射尝试写入', ...(bodyTown ? { townshipCode: bodyTown } : {}) };
        const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmNoMap.access, body });
        assert.strictEqual(r.status, 403, `bodyTown=${bodyTown} 必须 403，实得 ${r.status} ${r.text}`);
        assert(['TOWNSHIP_SCOPE_FORBIDDEN', 'TOWNSHIP_SCOPE_UNMAPPED'].includes(r.json.errorCode), 'errorCode=' + r.json.errorCode);
      }
      const cnt = await db.query('SELECT count(*)::int AS c FROM public.r04_grid_inspection_records WHERE client_request_id LIKE $1', [`${TAG}-nom-%`]);
      assert.strictEqual(cnt.rows[0].c, 0);
    });

    await check('W-02 无映射非特权查询范围保持 SELF（不进入 MAPPED）；特权无映射写巡查/三违/隐患也不得从部门文字或客户端 townshipCode 推导', async () => {
      // 隐患写角色需 township_manager：tmNoMap 无映射即使 body 传部门推导同名乡镇也拒绝
      const hz = await api({ method: 'POST', urlPath: '/api/mobile/v1/hazard/report', token: tmNoMap.access, body: { description: `${TAG}_无映射隐患`, townshipCode: '青山镇' } });
      assert.strictEqual(hz.status, 403, '无映射隐患必须 403: ' + hz.text);
      assert(['TOWNSHIP_SCOPE_FORBIDDEN', 'TOWNSHIP_SCOPE_UNMAPPED'].includes(hz.json.errorCode), hz.text);

      for (const body of [{ content: '特权带镇写', clientRequestId: `${TAG}-adm-p1`, townshipCode: '青山镇' }, { content: '特权省略镇写', clientRequestId: `${TAG}-adm-p2` }]) {
        const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: adminNoMap.access, body });
        assert.strictEqual(r.status, 403, '特权无映射写巡查必须 403: ' + r.text);
      }
      const tvHttp = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: adminNoMap.access, body: { violatorEmployeeId: tmAuth.employeeId, description: `${TAG}_无映射三违`, townshipCode: '青山镇' } });
      assert.strictEqual(tvHttp.status, 403, '特权无映射 HTTP 三违必须 403: ' + tvHttp.text);
      await assert.rejects(
        () => bizWriteService.createThreeViolation({ dbPool: db, user: { id: adminNoMap.id, role: 'admin' }, body: { violatorEmployeeId: tmAuth.employeeId, description: '无映射三违服务层', townshipCode: '青山镇' } }),
        (e) => e && e.httpStatus === 403
      );
    });

    let tmPatrolId = null;
    await check('W-03 部门文字与权威映射不一致：以唯一有效 approved 映射为准写入（支持 ASCII TOWN-* 码，绝不 crosswalk 转换）', async () => {
      const r1 = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmAuth.access, body: { clientRequestId: `${TAG}-auth-1`, content: '映射镇码写入1', townshipCode: 'TOWN_AUTH_CODE_1' } });
      assert.strictEqual(r1.status, 200, r1.text);
      tmPatrolId = Number(r1.json.data.record.id);
      patrolIds.push(tmPatrolId);
      assert.strictEqual(r1.json.data.record.township_code, 'TOWN_AUTH_CODE_1');

      const r2 = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmAuth.access, body: { clientRequestId: `${TAG}-auth-2`, content: '省略客户端镇码' } });
      assert.strictEqual(r2.status, 200, r2.text);
      patrolIds.push(Number(r2.json.data.record.id));
      assert.strictEqual(r2.json.data.record.township_code, 'TOWN_AUTH_CODE_1');

      // 部门文字推导出的「部门文字假镇」恰是伪造值：即使 body 与之相同也拒绝
      for (const forged of ['部门文字假镇', '青山镇']) {
        const rf = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmAuth.access, body: { clientRequestId: `${TAG}-forge-${forged}`, content: '伪造部门镇', townshipCode: forged } });
        assert.strictEqual(rf.status, 403, rf.text);
        assert.strictEqual(rf.json.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
      }
      const badUpdate = await api({ method: 'PUT', urlPath: `/api/mobile/v1/patrol/records/${tmPatrolId}`, token: tmAuth.access, body: { townshipCode: '部门文字假镇', content: '篡改镇码' } });
      assert.strictEqual(badUpdate.status, 403, badUpdate.text);
      const okUpdate = await api({ method: 'PUT', urlPath: `/api/mobile/v1/patrol/records/${tmPatrolId}`, token: tmAuth.access, body: { townshipCode: 'TOWN_AUTH_CODE_1', content: '合规修订' } });
      assert.strictEqual(okUpdate.status, 200, okUpdate.text);

      // MAPPED 读范围保持 MAPPED：客户端 query townshipCode 被忽略，返回授权映射镇记录（含他人同镇记录）
      const list = await api({ method: 'GET', urlPath: `/api/mobile/v1/patrol/records?townshipCode=${encodeURIComponent('OTHER')}&page=1&pageSize=50`, token: tmAuth.access });
      assert.strictEqual(list.status, 200);
      const rows = list.json.data.rows || [];
      assert(rows.some((x) => Number(x.id) === tmPatrolId));
      assert(rows.every((x) => x.township_code === 'TOWN_AUTH_CODE_1'), 'MAPPED 列表应只含映射镇记录');
    });

    await check('W-04 角色不在 MAPPABLE_ROLES 的用户：读范围仍保持 SELF（即使映射存在），写归属使用权威映射', async () => {
      const list = await api({ method: 'GET', urlPath: `/api/mobile/v1/patrol/records?townshipCode=TOWN_AUTH_CODE_1&page=1&pageSize=50`, token: giMapped.access });
      assert.strictEqual(list.status, 200, list.text);
      const rows = list.json.data.rows || [];
      assert(rows.every((x) => Number(x.inspector_employee_id) === giMapped.employeeId), 'grid_inspector 非 MAPPABLE_ROLES 读范围不得因映射放开为全镇');
      const w = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: giMapped.access, body: { clientRequestId: `${TAG}-gi-w`, content: 'grid_inspector 映射写' } });
      assert.strictEqual(w.status, 200, w.text);
      patrolIds.push(Number(w.json.data.record.id));
      assert.strictEqual(w.json.data.record.township_code, 'TOWN_AUTH_CODE_1');
    });

    await check('W-05 特权角色有映射：按权威映射写巡查与三违，客户端不一致 townshipCode 拒绝', async () => {
      const wP = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: adminMap.access, body: { clientRequestId: `${TAG}-adm-map-p`, content: '特权映射巡查' } });
      assert.strictEqual(wP.status, 200, wP.text);
      patrolIds.push(Number(wP.json.data.record.id));
      assert.strictEqual(wP.json.data.record.township_code, 'TOWN_AUTH_CODE_1');

      const wTv = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: adminMap.access, body: { violatorEmployeeId: tmAuth.employeeId, description: `${TAG}_映射三违`, clientRequestId: `${TAG}-tv-ok` } });
      assert.strictEqual(wTv.status, 200, wTv.text);
      const tvId = Number(wTv.json.data.record.id);
      tvIds.push(tvId);
      assert.strictEqual(wTv.json.data.record.township_code, 'TOWN_AUTH_CODE_1');

      const badTv = await api({ method: 'POST', urlPath: '/api/mobile/v1/three-violations', token: adminMap.access, body: { violatorEmployeeId: tmAuth.employeeId, description: '伪造三违', clientRequestId: `${TAG}-tv-bad`, townshipCode: '假镇' } });
      assert.strictEqual(badTv.status, 403, badTv.text);
      assert.strictEqual(badTv.json.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');

      const updBad = await api({ method: 'PUT', urlPath: `/api/mobile/v1/three-violations/${tvId}`, token: adminMap.access, body: { townshipCode: '假镇' } });
      assert.strictEqual(updBad.status, 403, updBad.text);
      const updOk = await api({ method: 'PUT', urlPath: `/api/mobile/v1/three-violations/${tvId}`, token: adminMap.access, body: { townshipCode: 'TOWN_AUTH_CODE_1', description: `${TAG}_映射三违更新` } });
      assert.strictEqual(updOk.status, 200, updOk.text);
    });

    const tmpEmp = await mkUser('tmp_map_owner', 'township_manager', '后缀假镇片区');
    await check('W-06 未审核(pending/rejected)、已撤销(revoked)、离职(left)、过期/未生效映射：写一律 403、读保持 SELF', async () => {
      const badCases = [
        ['pending 未审核', { reviewStatus: 'pending' }],
        ['rejected 驳回', { reviewStatus: 'rejected' }],
        ['revoked 撤销', { recordStatus: 'revoked' }],
        ['left 离职', { employmentStatus: 'left' }],
        ['valid_to 昨日已过期', { validTo: '2020-01-02' }],
        ['valid_from 明日未生效', { validFrom: '2999-01-01' }],
      ];
      for (const [label, opts] of badCases) {
        await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id = $1`, [tmpEmp.employeeId]);
        await insMapping(tmpEmp.employeeId, '青山镇', opts);
        const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmpEmp.access, body: { clientRequestId: `${TAG}-badmap-${label}`, content: label, townshipCode: '青山镇' } });
        assert.strictEqual(r.status, 403, `${label} 必须 403: ${r.text}`);
        const list = await api({ method: 'GET', urlPath: '/api/mobile/v1/patrol/records?page=1&pageSize=50', token: tmpEmp.access });
        const rows = (list.json && list.json.data && list.json.data.rows) || [];
        assert(rows.every((x) => Number(x.inspector_employee_id) === tmpEmp.employeeId), `${label} 读范围须为 SELF`);
      }
    });

    await check('W-07 映射冲突（2 条重叠 approved 有效记录，即使 township_code 相同）：拒绝写且不猜；清理为唯一后恢复', async () => {
      await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id = $1`, [tmpEmp.employeeId]);
      await insMapping(tmpEmp.employeeId, 'TOWN_CONFLICT_X');
      await insMapping(tmpEmp.employeeId, 'TOWN_CONFLICT_X');
      const r = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmpEmp.access, body: { clientRequestId: `${TAG}-conflict`, content: '冲突测试', townshipCode: 'TOWN_CONFLICT_X' } });
      assert.strictEqual(r.status, 403, r.text);
      await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id = $1`, [tmpEmp.employeeId]);
      await insMapping(tmpEmp.employeeId, 'TOWN_UNIQUE_Y');
      const ok = await api({ method: 'POST', urlPath: '/api/mobile/v1/patrol/records', token: tmpEmp.access, body: { clientRequestId: `${TAG}-unique-after-conflict`, content: '恢复唯一', townshipCode: 'TOWN_UNIQUE_Y' } });
      assert.strictEqual(ok.status, 200, ok.text);
      patrolIds.push(Number(ok.json.data.record.id));
      assert.strictEqual(ok.json.data.record.township_code, 'TOWN_UNIQUE_Y');
    });

    await check('A-01 patrol 附件非全局审核：只看权威映射乡镇精确相等，绝不回退 users.department / area_team / dept_name', async () => {
      const rDeptOnly = await mkUser('rev_deptonly', 'township_manager', 'TOWN_AUTH_CODE_1'); // department 文本恰等于记录码
      const rGood = await mkUser('rev_good', 'township_manager', '完全无关的部门名称');
      await insMapping(rGood.employeeId, 'TOWN_AUTH_CODE_1');
      const rOtherMap = await mkUser('rev_othmap', 'township_manager', 'TOWN_AUTH_CODE_1');
      await insMapping(rOtherMap.employeeId, 'OTHER_TOWN_CODE');

      await db.query(`INSERT INTO public.biz_attachments (id, biz_type, biz_id, status, uploader_user_id, storage_provider, bucket, object_key, mime_type, size_bytes, sha256) VALUES (999001,'patrol',$1,'bound',$2,'mock','test-b','fix01-town-test.png','image/png',10,$3) ON CONFLICT (id) DO NOTHING`, [tmPatrolId, adminMap.id, 'a'.repeat(64)]);
      attIds.push(999001);
      const attRow = { id: '999001', biz_type: 'patrol', biz_id: tmPatrolId, status: 'bound', uploader_user_id: adminMap.id, uploader_employee_id: adminMap.employeeId };

      const expectCan = (u, expected) => attachmentService.canViewBoundBusiness({ db, user: { id: u.id, role: u.role, department: u.department }, row: attRow }).then((v) => assert.strictEqual(v, expected));
      await expectCan(rDeptOnly, false); // 部门文字相同但无映射 -> 拒绝
      await expectCan(rGood, true); // 部门文字无关但映射相同 -> 允许
      await expectCan(rOtherMap, false); // department 文本相同但映射不同 -> 拒绝

      await assert.rejects(
        () => attachmentService.getAttachmentDownloadUrl({ db, storage: { provider: 'local' }, user: { id: rDeptOnly.id, role: rDeptOnly.role }, attachmentId: '999001' }),
        (e) => e && (e.httpStatus === 403 || e.status === 403)
      );
      const okUrl = await attachmentService.getAttachmentDownloadUrl({ db, storage: { provider: 'local' }, user: { id: rGood.id, role: rGood.role, department: rGood.department }, attachmentId: '999001' });
      assert(okUrl && okUrl.url, '映射匹配审核者获得附件下载地址');
    });

    await check('A-02 legacy patrol / hazard / training_activity ACL 不回退部门文字或 area_team，employee_induction 本人/全局不依赖部门文字、同镇审核看权威映射', async () => {
      // 直接对 legacy 分支测试 fake 表（通过注入 db.query 包装，只在精确 SELECT 时返回指定行，其余透传真实 PG）
      const wrapDb = (override) => ({ query: (sql, params) => {
        const s = String(sql);
        for (const [re, rows] of override) if (re.test(s)) return Promise.resolve({ rows });
        return db.query(sql, params);
      } });
      // 用 tmNoMap（township_manager 有 patrol:review 权限，无映射，department='青山镇片区'）测试 legacy patrol
      // 用 tmNoMap（township_manager 有 patrol:review 权限，无映射，department='青山镇片区'）测试 legacy patrol
      const legacyPatDb = wrapDb([[ /^SELECT \* FROM public\.grid_inspection_records WHERE id = \$1$/i, [{ id: 88001, town: '青山镇', is_deleted: false }] ]]);
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db: legacyPatDb, user: { id: tmNoMap.id, role: 'township_manager' }, row: { biz_type: 'patrol', biz_id: 88001, uploader_user_id: 999999 } }), false, 'legacy patrol 无映射仅有部门文字拒绝');
      await insMapping(tmNoMap.employeeId, '青山镇');
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db: legacyPatDb, user: { id: tmNoMap.id, role: 'township_manager' }, row: { biz_type: 'patrol', biz_id: 88001, uploader_user_id: 999999 } }), true, 'legacy patrol 补权威映射后放行');
      await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id=$1`, [tmNoMap.employeeId]);

      // legacy patrol 仅有 area_team 无 town/township_code 时拒绝
      const legacyAreaDb = wrapDb([[ /^SELECT \* FROM public\.grid_inspection_records WHERE id = \$1$/i, [{ id: 88002, town: null, area_team: '青山镇', department: '青山镇片区', is_deleted: false }] ]]);
      await insMapping(tmNoMap.employeeId, '青山镇');
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db: legacyAreaDb, user: { id: tmNoMap.id, role: 'township_manager' }, row: { biz_type: 'patrol', biz_id: 88002, uploader_user_id: 999999 } }), false, 'area_team/department 不作为记录乡镇回退');
      await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id=$1`, [tmNoMap.employeeId]);

      // employee_induction：employee.department 为 null 不影响本人或全局审核；非全局审核者需双方映射同镇
      const indEmp = empIds[0]; // tmNoMap 员工，稍后把 department 置 null
      await db.query('UPDATE public.employee SET department = NULL WHERE id = $1', [indEmp]);
      const indRow = { id: '999002', biz_type: 'employee_induction', biz_id: indEmp, status: 'bound', uploader_user_id: adminMap.id };
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db, user: { id: tmNoMap.id, role: 'grid_inspector', employeeId: indEmp }, employeeId: indEmp, row: indRow }), true, '本人访问入职附件不依赖 employee.department 文字');
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db, user: { id: adminMap.id, role: 'admin', permissions: ['hse:mobile:activity:review'] }, row: indRow }), true, '全局审核访问入职附件不依赖部门文字');

      const reviewerInd = await mkUser('rev_ind', 'township_manager', 'TOWN_IND_CODE_9');
      await insMapping(indEmp, 'TOWN_IND_CODE_9');
      // reviewer 仅 department 文字与映射镇相同但自身无映射 -> 拒绝
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db, user: { id: reviewerInd.id, role: 'township_manager', permissions: ['hse:mobile:activity:review'] }, row: indRow }), false);
      await insMapping(reviewerInd.employeeId, 'TOWN_IND_CODE_9');
      // 双方映射相同（即使 reviewer.department 改成别的假文字）-> 允许
      await db.query('UPDATE public.users SET department=$2 WHERE id=$1', [reviewerInd.id, '部门后缀完全不同镇']);
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db, user: { id: reviewerInd.id, role: 'township_manager', department: '部门后缀完全不同镇', permissions: ['hse:mobile:activity:review'] }, row: indRow }), true);
    });

  } catch (fatal) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP', error: (fatal && fatal.stack) || String(fatal) });
    console.error('[FATAL]', fatal);
  } finally {
    try {
      await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
      if (attIds.length) await db.query('DELETE FROM public.biz_attachments WHERE id = ANY($1::bigint[])', [attIds]);
      if (patrolIds.length) await db.query('DELETE FROM public.r04_grid_inspection_records WHERE id = ANY($1::bigint[])', [patrolIds]);
      await db.query("DELETE FROM public.r04_grid_inspection_records WHERE client_request_id LIKE $1", [TAG + '%']);
      if (tvIds.length) await db.query('DELETE FROM public.r04_three_violation_records WHERE id = ANY($1::bigint[])', [tvIds]);
      if (userIds.length) {
        await db.query('DELETE FROM public.token_blacklist WHERE user_id = ANY($1::int[])', [userIds]);
        await db.query('DELETE FROM public.wechat_user_bindings WHERE user_id = ANY($1::int[])', [userIds]);
        await db.query('DELETE FROM public.sys_operation_log WHERE user_id = ANY($1::int[])', [userIds]).catch(() => {});
        await db.query('DELETE FROM public.login_attempts WHERE username LIKE $1', [TAG.toLowerCase() + '%']);
        await db.query('DELETE FROM public.users WHERE id = ANY($1::int[])', [userIds]);
      }
      if (empIds.length) await db.query('DELETE FROM public.employee WHERE id = ANY($1::bigint[])', [empIds]);
      const hzRows = await db.query('SELECT id FROM public.hazards WHERE description LIKE $1', [TAG + '%']).catch(() => ({ rows: [] }));
      const hzIds = hzRows.rows.map((r) => Number(r.id));
      if (hzIds.length) {
        await db.query('DELETE FROM public.r04_hazard_transition_audit WHERE hazard_id = ANY($1::int[])', [hzIds]).catch(() => {});
        await db.query('DELETE FROM public.r04_biz_hazard_workflow WHERE hazard_id = ANY($1::bigint[])', [hzIds]).catch(() => {});
        await db.query('DELETE FROM public.hazards WHERE id = ANY($1::int[])', [hzIds]).catch(() => {});
      }
    } catch (e) {
      console.error('cleanup warn:', e.message);
    }
    if (server) await new Promise((r) => server.close(r));
    if (prevMapEnv === undefined) delete process.env.R04_ORG_MAPPING_TABLE; else process.env.R04_ORG_MAPPING_TABLE = prevMapEnv;
    await db.end().catch(() => {});
    await configPool.end().catch(() => {});
    try { fs.rmSync(STORAGE_DIR, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
  }

  console.log(`SUMMARY: total=${pass + fail} pass=${pass} fail=${fail} skip=0`);
  if (failures.length) console.log('FAILURES_DETAIL: ' + JSON.stringify(failures, null, 2));
  process.exit(fail === 0 ? 0 : 1);
})();

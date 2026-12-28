#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX02 WP-A：培训业务乡镇归属权威映射专项测试
 * 真实 PostgreSQL(test_hse_r05_fix02) + 真实 server/app.js HTTP(127.0.0.1 随机端口) + 真实 H5 登录。
 * 映射表为测试临时表，结束后 DROP；不修改历史业务数据、不触碰生产库与 5876。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createRequire } = require('module');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER_DIR = path.join(ROOT, 'server');
const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
const { Pool } = serverRequire('pg');
const bcrypt = serverRequire('bcryptjs');

const TEST_DB = process.env.FIX02_DB || 'test_hse_r05_fix02';
if (!TEST_DB.startsWith('test_')) throw new Error('仅允许 test_ 隔离测试库');
const MAP_TABLE = 'test_fix02_act_org_mapping';
const STORAGE_DIR = path.join(os.tmpdir(), `fix02-act-storage-${process.pid}`);

require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  ATTACHMENT_STORAGE_DRIVER: 'local',
  ATTACHMENT_LOCAL_DIR: STORAGE_DIR,
  R04_ORG_MAPPING_TABLE: MAP_TABLE,
  HSE_ENFORCE_HTTPS: 'false',
});
delete process.env.DATABASE_URL;
process.env.DB_DATABASE = TEST_DB;
process.env.SERVE_DIST = '0';

const { createActivityWithOutbox } = require('../../server/services/activityService');
const activityService = require('../../server/services/activityService');
const app = require('../../server/app');
const { pool: configPool } = require('../../server/config/db');

const TAG = `R05A2_${process.pid}`;
const PWD = 'R05Act2#2026';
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
  let server = null;
  const userIds = [];
  const empIds = [];
  const activityIds = [];
  const createdReqIds = new Set();
  let reqSeq = 0;
  const nextCrid = (label) => {
    reqSeq += 1;
    const id = `${TAG}-${label}-${reqSeq}`;
    createdReqIds.add(id);
    return id;
  };

  try {
    await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
    await db.query(MAP_DDL);

    const hash = await bcrypt.hash(PWD, 8);
    async function mkUser(key, role, dept) {
      const code = `${TAG}_${key}`;
      const e = await db.query(
        'INSERT INTO public.employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id',
        [code, `${TAG}_${key}`, dept]
      );
      const empId = Number(e.rows[0].id);
      empIds.push(empId);
      const uname = `${TAG}_${key}`.toLowerCase();
      const u = await db.query(
        'INSERT INTO public.users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id',
        [uname, hash, uname, role, dept, empId]
      );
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
    async function setSingleMapping(empId, town, opts = {}) {
      await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id = $1`, [empId]);
      if (town !== null) await insMapping(empId, town, opts);
    }

    server = http.createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const port = server.address().port;
    assert.notStrictEqual(port, 5876);
    const postAct = (user, body) => rawHttp({ port, method: 'POST', urlPath: '/api/mobile/v1/activities', token: user.access, body });

    async function trackCreated(res) {
      if (res.status === 201 && res.json && res.json.data && res.json.data.id) {
        activityIds.push(Number(res.json.data.id));
      }
    }
    async function countByTag() {
      const r = await db.query('SELECT count(*)::int AS c FROM public.training_activity_records WHERE client_request_id LIKE $1', [`${TAG}-%`]);
      return Number(r.rows[0].c);
    }
    function baseBody(extra = {}) {
      return { activityKind: 'daily_training', month: '2026-12', clientRequestId: nextCrid('c'), ...extra };
    }

    await check('A2-01 非全局角色部门文字不含镇后缀，权威映射为 TOWN-* / TX 码：省略 town 提交 201 且落库权威映射、部门仅作展示', async () => {
      const u = await mkUser('a01', 'township_manager', '安环综合管理部');
      await setSingleMapping(u.employeeId, 'TOWN-ALPHA-01');
      const r1 = await postAct(u, baseBody());
      assert.strictEqual(r1.status, 201, r1.text);
      await trackCreated(r1);
      const row1 = (await db.query('SELECT town, submitter_dept FROM public.training_activity_records WHERE id=$1', [Number(r1.json.data.id)])).rows[0];
      assert.strictEqual(row1.town, 'TOWN-ALPHA-01');
      assert.strictEqual(row1.submitter_dept, '安环综合管理部');
      const ob = await db.query("SELECT count(*)::int AS c FROM public.pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id=$1", [Number(r1.json.data.id)]);
      assert.strictEqual(ob.rows[0].c, 1, 'Outbox 同事务写入');

      await setSingleMapping(u.employeeId, 'TX901');
      const r2 = await postAct(u, baseBody({ townshipCode: 'TX901' }));
      assert.strictEqual(r2.status, 201, r2.text);
      await trackCreated(r2);
      assert.strictEqual((await db.query('SELECT town FROM public.training_activity_records WHERE id=$1', [Number(r2.json.data.id)])).rows[0].town, 'TX901');
    });

    await check('A2-02 客户端 town / townshipCode / township_code 与权威映射不一致一律 403 TOWN_SCOPE_FORBIDDEN 且零落库', async () => {
      const u = await mkUser('a02', 'township_manager', '假镇文字片区');
      await setSingleMapping(u.employeeId, '宁津测试甲镇');
      const ok = await postAct(u, baseBody({ town: '宁津测试甲镇', townshipCode: '宁津测试甲镇' }));
      assert.strictEqual(ok.status, 201, ok.text);
      await trackCreated(ok);
      const before = await countByTag();
      for (const bad of [{ town: '假镇文字' }, { townshipCode: 'TX999' }, { town: '宁津测试甲镇', townshipCode: 'TX999' }, { township_code: 'TX888' }]) {
        const r = await postAct(u, baseBody(bad));
        assert.strictEqual(r.status, 403, JSON.stringify(bad) + ' 必须 403: ' + r.text);
        assert.strictEqual(r.json.errorCode, 'TOWN_SCOPE_FORBIDDEN', r.text);
      }
      assert.strictEqual(await countByTag(), before, '拒绝请求不得产生新培训行');
    });

    await check('A2-03 部门文字形如「青山镇」但无权威映射：非全局与 admin 携带部门推导 town 均 403 拒绝，不采信客户端 town', async () => {
      const tm = await mkUser('a03tm', 'township_manager', '青山镇片区');
      const ad = await mkUser('a03ad', 'admin', '青山镇片区');
      for (const u of [tm, ad]) {
        for (const extra of [{}, { town: '青山镇' }, { townshipCode: '青山镇' }]) {
          const before = await countByTag();
          const r = await postAct(u, baseBody(extra));
          assert.strictEqual(r.status, 403, `role=${u.role} ${JSON.stringify(extra)} 必须 403: ${r.text}`);
          assert.strictEqual(r.json.errorCode, 'TOWNSHIP_SCOPE_UNMAPPED', r.text);
          assert.strictEqual(await countByTag(), before, '无映射写入必须零落库');
        }
      }
      assert.strictEqual(typeof activityService.townOfDept, 'undefined', 'activityService 不再暴露或使用 townOfDept');
    });

    await check('A2-04 全局角色 town 同样来自权威映射而非客户端输入；映射存在但 department 为 NULL 时仍写入映射 town 与占位部门', async () => {
      const ad = await mkUser('a04ad', 'admin', '机关行政处');
      await setSingleMapping(ad.employeeId, 'TX902');
      const r1 = await postAct(ad, baseBody());
      assert.strictEqual(r1.status, 201, r1.text);
      await trackCreated(r1);
      assert.strictEqual((await db.query('SELECT town FROM public.training_activity_records WHERE id=$1', [Number(r1.json.data.id)])).rows[0].town, 'TX902');

      const rBad = await postAct(ad, baseBody({ town: '客户端指定镇' }));
      assert.strictEqual(rBad.status, 403, rBad.text);
      assert.strictEqual(rBad.json.errorCode, 'TOWN_SCOPE_FORBIDDEN');

      await db.query('UPDATE public.users SET department = NULL WHERE id=$1', [ad.id]);
      const r2 = await postAct(ad, baseBody());
      assert.strictEqual(r2.status, 201, r2.text);
      await trackCreated(r2);
      const row2 = (await db.query('SELECT town, submitter_dept FROM public.training_activity_records WHERE id=$1', [Number(r2.json.data.id)])).rows[0];
      assert.strictEqual(row2.town, 'TX902');
      assert.strictEqual(row2.submitter_dept, '未填写');
    });

    await check('A2-05 未审核/驳回/撤销/离职/过期/未生效/重复/冲突映射一律 403 拒绝写入', async () => {
      const u = await mkUser('a05', 'township_manager', '安环部');
      const cases = [
        ['pending', '青山镇', { reviewStatus: 'pending' }],
        ['rejected', '青山镇', { reviewStatus: 'rejected' }],
        ['revoked', '青山镇', { recordStatus: 'revoked' }],
        ['left', '青山镇', { employmentStatus: 'left' }],
        ['expired', '青山镇', { validFrom: '2020-01-01', validTo: '2020-01-02' }],
        ['future', '青山镇', { validFrom: '2999-01-01' }],
      ];
      for (const [label, town, opts] of cases) {
        await setSingleMapping(u.employeeId, town, opts);
        const r = await postAct(u, baseBody({ town }));
        assert.strictEqual(r.status, 403, `${label} 必须 403: ${r.text}`);
        assert.strictEqual(r.json.errorCode, 'TOWNSHIP_SCOPE_UNMAPPED', r.text);
      }
      for (const sameCode of [true, false]) {
        await db.query(`DELETE FROM public.${MAP_TABLE} WHERE employee_id=$1`, [u.employeeId]);
        await insMapping(u.employeeId, 'TX901');
        await insMapping(u.employeeId, sameCode ? 'TX901' : 'TX902');
        const r = await postAct(u, baseBody());
        assert.strictEqual(r.status, 403, `duplicate sameCode=${sameCode} 必须 403: ${r.text}`);
        assert.strictEqual(r.json.errorCode, 'TOWNSHIP_SCOPE_UNMAPPED');
      }
    });

    await check('A2-06 员工软删除后权威映射失效：服务层写入 403 且零落库', async () => {
      const u = await mkUser('a06', 'township_manager', '安环部');
      await setSingleMapping(u.employeeId, 'TX901');
      await db.query('UPDATE public.employee SET is_deleted=true WHERE id=$1', [u.employeeId]);
      try {
        const before = await countByTag();
        await assert.rejects(
          () => createActivityWithOutbox({
            dbPool: db,
            actor: { userId: u.id, employeeId: u.employeeId, employeeName: 'a06', role: u.role, permissions: ['hse:mobile:activity:submit-town'] },
            input: baseBody(),
          }),
          (e) => e && e.httpStatus === 403 && e.errorCode === 'TOWNSHIP_SCOPE_UNMAPPED'
        );
        assert.strictEqual(await countByTag(), before);
      } finally {
        await db.query('UPDATE public.employee SET is_deleted=false WHERE id=$1', [u.employeeId]);
      }
    });

    await check('A2-07 入职培训目标员工乡镇来自权威映射而非目标 department；非全局跨镇 403、目标无映射/未审/冲突含 admin 一律 403', async () => {
      const sub = await mkUser('a07sub', 'township_manager', '安环综合部');
      await setSingleMapping(sub.employeeId, 'TX901');
      const tSameMapDiffDept = await mkUser('a07t1', 'grid_inspector', '另外一个完全不同镇片区');
      await setSingleMapping(tSameMapDiffDept.employeeId, 'TX901');

      const onbBody = (targetEmp, extra = {}) => baseBody({ activityKind: 'onboarding', subjectEmployeeId: targetEmp, ...extra });
      const ok1 = await postAct(sub, onbBody(tSameMapDiffDept.employeeId));
      assert.strictEqual(ok1.status, 201, ok1.text);
      await trackCreated(ok1);

      // 目标 department 文字与提交人映射一致，但目标权威映射是另一镇 TX902 → 非全局拒绝跨镇
      const tDeptTrap = await mkUser('a07t2', 'grid_inspector', 'TX901');
      await setSingleMapping(tDeptTrap.employeeId, 'TX902');
      const cross = await postAct(sub, onbBody(tDeptTrap.employeeId));
      assert.strictEqual(cross.status, 403, '目标映射跨镇必须拒绝: ' + cross.text);
      assert.strictEqual(cross.json.errorCode, 'TOWN_SCOPE_FORBIDDEN', cross.text);

      const admin = await mkUser('a07adm', 'admin', '总部机关');
      await setSingleMapping(admin.employeeId, 'TX901');

      // 目标无映射 / pending / 冲突：非全局与 admin 均拒绝
      const tNoMap = await mkUser('a07t3', 'grid_inspector', 'TX901');
      const tPend = await mkUser('a07t4', 'grid_inspector', 'TX901');
      await setSingleMapping(tPend.employeeId, 'TX901', { reviewStatus: 'pending' });
      const tConf = await mkUser('a07t5', 'grid_inspector', 'TX901');
      await insMapping(tConf.employeeId, 'TX901');
      await insMapping(tConf.employeeId, 'TX902');
      for (const target of [tNoMap.employeeId, tPend.employeeId, tConf.employeeId]) {
        for (const actorUser of [sub, admin]) {
          const r = await postAct(actorUser, onbBody(target));
          assert.strictEqual(r.status, 403, `target=${target} role=${actorUser.role} 目标映射无效必须 403: ${r.text}`);
          assert.strictEqual(r.json.errorCode, 'TOWNSHIP_SCOPE_UNMAPPED', r.text);
        }
      }

      // admin 双映射有效跨镇入职：允许且写入 admin 自身权威映射 town（非客户端 town、非目标 town）
      const tValid = await mkUser('a07t6', 'grid_inspector', '安环部');
      await setSingleMapping(tValid.employeeId, 'TX902');
      const admCross = await postAct(admin, onbBody(tValid.employeeId));
      assert.strictEqual(admCross.status, 201, admCross.text);
      await trackCreated(admCross);
      assert.strictEqual((await db.query('SELECT town FROM public.training_activity_records WHERE id=$1', [Number(admCross.json.data.id)])).rows[0].town, 'TX901');
    });

    await check('A2-08 幂等重放共用同一权威映射解析：映射不变幂等返回，映射乡镇变化重放冲突且不新增行', async () => {
      const u = await mkUser('a08', 'township_manager', '安环部');
      await setSingleMapping(u.employeeId, 'TX901');
      const crid = nextCrid('idem');
      const r1 = await postAct(u, { activityKind: 'daily_training', month: '2026-12', clientRequestId: crid });
      assert.strictEqual(r1.status, 201, r1.text);
      await trackCreated(r1);
      const r2 = await postAct(u, { activityKind: 'daily_training', month: '2026-12', clientRequestId: crid });
      assert.strictEqual(r2.status, 201, r2.text);
      assert.strictEqual(r2.json.data.idempotentReplay, true);

      await setSingleMapping(u.employeeId, 'TX902');
      const r3 = await postAct(u, { activityKind: 'daily_training', month: '2026-12', clientRequestId: crid });
      assert.strictEqual(r3.status, 409, '权威映射变更后同幂等键应 409: ' + r3.text);
      const cnt = await db.query('SELECT count(*)::int AS c FROM public.training_activity_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(cnt.rows[0].c, 1);
    });
  } catch (fatal) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP', error: (fatal && fatal.stack) || String(fatal) });
    console.error('[FATAL]', fatal);
  } finally {
    try {
      await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
      if (activityIds.length) {
        await db.query("DELETE FROM public.pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id = ANY($1::bigint[])", [activityIds]).catch((e) => console.error('outbox cleanup warn:', e.message));
        await db.query('DELETE FROM public.training_activity_records WHERE id = ANY($1::bigint[])', [activityIds]);
      }
      await db.query('DELETE FROM public.training_activity_records WHERE client_request_id LIKE $1', [`${TAG}-%`]).catch(() => {});
      if (userIds.length) {
        await db.query('DELETE FROM public.token_blacklist WHERE user_id = ANY($1::int[])', [userIds]);
        await db.query('DELETE FROM public.wechat_user_bindings WHERE user_id = ANY($1::int[])', [userIds]).catch(() => {});
        await db.query('DELETE FROM public.sys_operation_log WHERE user_id = ANY($1::int[])', [userIds]).catch(() => {});
        await db.query('DELETE FROM public.login_attempts WHERE username LIKE $1', [TAG.toLowerCase() + '%']);
        await db.query('DELETE FROM public.users WHERE id = ANY($1::int[])', [userIds]);
      }
      if (empIds.length) await db.query('DELETE FROM public.employee WHERE id = ANY($1::bigint[])', [empIds]);
    } catch (e) {
      console.error('cleanup warn:', e.message);
    }
    if (server) await new Promise((r) => server.close(r));
    await db.end().catch(() => {});
    await configPool.end().catch(() => {});
    try { fs.rmSync(STORAGE_DIR, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
  }

  console.log(`SUMMARY: total=${pass + fail} pass=${pass} fail=${fail} skip=0`);
  if (failures.length) console.log('FAILURES_DETAIL: ' + JSON.stringify(failures.map((f) => ({ name: f.name, error: f.error.split('\n')[0] })), null, 2));
  process.exit(fail === 0 ? 0 : 1);
})();

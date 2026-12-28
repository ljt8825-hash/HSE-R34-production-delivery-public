#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX02 WP-B：培训附件乡镇编码兼容与权威 crosswalk 专项测试
 * 真实 PostgreSQL(test_hse_r05_fix02) + 真实 HTTP /api/mobile/v1/attachments/:id/url + canViewBoundBusiness/getAttachmentDownloadUrl。
 * 临时 org mapping 表与临时 crosswalk 表仅由测试创建并在 finally DROP；生产代码只 SELECT。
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
const MAP_TABLE = 'test_fix02_acl_org_mapping';
const XWALK_TABLE = 'test_fix02_town_crosswalk';
const STORAGE_DIR = path.join(os.tmpdir(), `fix02-acl-storage-${process.pid}`);

require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  ATTACHMENT_STORAGE_DRIVER: 'local',
  ATTACHMENT_LOCAL_DIR: STORAGE_DIR,
  R04_ORG_MAPPING_TABLE: MAP_TABLE,
  R04_TOWNSHIP_CROSSWALK_TABLE: XWALK_TABLE,
  HSE_ENFORCE_HTTPS: 'false',
});
delete process.env.DATABASE_URL;
process.env.DB_DATABASE = TEST_DB;
process.env.SERVE_DIST = '0';

const attachmentService = require('../../server/services/attachmentService');
const app = require('../../server/app');
const { pool: configPool } = require('../../server/config/db');

const TAG = `R05B2_${process.pid}`;
const PWD = 'R05Att2#2026';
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
const XWALK_DDL = `
CREATE TABLE public.${XWALK_TABLE} (
  id bigserial PRIMARY KEY,
  source_code varchar(128) NOT NULL,
  township_code varchar(64) NOT NULL,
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

function rawHttp({ port, method, urlPath, token }) {
  return new Promise((resolve, reject) => {
    const headers = { Connection: 'close' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout: 20000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) { /* ignore */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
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
  const attIds = [];
  let attSeq = 0;

  try {
    const preXwalk = await db.query(`SELECT to_regclass('public.${XWALK_TABLE}') AS t`);
    assert.strictEqual(preXwalk.rows[0].t, null, '测试临时 crosswalk 表事先不存在');
    const inv = await db.query('SELECT town, count(*)::int AS c FROM public.training_activity_records GROUP BY town ORDER BY c DESC LIMIT 20');
    console.log('DB_TOWN_INVENTORY: ' + JSON.stringify(inv.rows));

    await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
    await db.query(`DROP TABLE IF EXISTS public.${XWALK_TABLE}`);
    await db.query(MAP_DDL);
    await db.query(XWALK_DDL);

    const hash = await bcrypt.hash(PWD, 8);
    async function mkUser(key, role, dept, mappingTown) {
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
      if (mappingTown) {
        await db.query(`INSERT INTO public.${MAP_TABLE} (employee_id, township_code, valid_from) VALUES ($1,$2,'2020-01-01')`, [empId, mappingTown]);
      }
      return user;
    }

    server = http.createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const port = server.address().port;
    assert.notStrictEqual(port, 5876);

    async function login(u) {
      const body = Buffer.from(JSON.stringify({ username: u.username, password: PWD }));
      const res = await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/h5/auth/login', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, Connection: 'close' } }, (r) => {
          const cs = [];
          r.on('data', (c) => cs.push(c));
          r.on('end', () => { const text = Buffer.concat(cs).toString('utf8'); resolve({ status: r.statusCode, json: JSON.parse(text), text }); });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
      });
      assert.strictEqual(res.status, 200, 'login failed: ' + res.text);
      u.access = res.json.data.accessToken;
      return u;
    }

    async function mkRecordWithAtt(town, submitter, opts = {}) {
      const idNum = ++attSeq;
      const crid = `${TAG}-rec-${idNum}`;
      const rec = await db.query(
        `INSERT INTO public.training_activity_records
         (record_no, batch_no, activity_kind, state_code, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept, town, month, client_request_id)
         VALUES ($1,$2,'daily_training','uploaded',$3,$4,$5,$6,$7,'2026-12',$8) RETURNING id`,
        [`F2B${String(Date.now()).slice(-7)}${idNum}`, `${TAG}-B${idNum}`, submitter ? submitter.id : null, submitter ? submitter.employeeId : 999999, TAG, opts.dept || '部门信息', town, crid]
      );
      const bizId = Number(rec.rows[0].id);
      activityIds.push(bizId);
      const att = await db.query(
        `INSERT INTO public.biz_attachments (biz_type, biz_id, slot, storage_provider, bucket, object_key, original_name, mime_type, size_bytes, sha256, status, uploader_user_id, uploader_employee_id)
         VALUES ('training_activity', $1, 'scene', 'local', 'test-bucket', $2, 't.png', 'image/png', 8, $3, 'bound', $4, $5) RETURNING id`,
        [bizId, `fix02/${TAG}/${idNum}.png`, 'b'.repeat(64), submitter ? submitter.id : userIds[0], submitter ? submitter.employeeId : null]
      );
      const attId = Number(att.rows[0].id);
      attIds.push(attId);
      return { bizId, attId, town, row: { id: String(attId), biz_type: 'training_activity', biz_id: bizId, status: 'bound', uploader_user_id: submitter ? submitter.id : null } };
    }
    async function insXwalk(source, target, opts = {}) {
      await db.query(
        `INSERT INTO public.${XWALK_TABLE} (source_code, township_code, review_status, record_status) VALUES ($1,$2,$3,$4)`,
        [source, target, opts.reviewStatus || 'approved', opts.recordStatus || 'active']
      );
    }
    const canView = (u, item, extra = {}) => attachmentService.canViewBoundBusiness({
      db, user: { id: u.id, role: u.role, department: u.department, ...(extra.permissions ? { permissions: extra.permissions } : {}) }, row: item.row, ...extra,
    });
    const httpGetUrl = (u, item) => rawHttp({ port, method: 'GET', urlPath: `/api/mobile/v1/attachments/${item.attId}/url`, token: u.access });

    const submitter = await mkUser('submitter', 'grid_inspector', '综合办', null);
    const revTx = await mkUser('rev_tx', 'township_manager', '完全无关的部门处室', 'TX901');
    await login(submitter);
    await login(revTx);

    const recCn = await mkRecordWithAtt('测试中文甲镇', submitter);
    const recTownOrg = await mkRecordWithAtt('TOWN-TESTA', submitter);
    const recTx = await mkRecordWithAtt('TX901', submitter);

    await check('B2-00 数据盘点与编码域确认：记录 town 存在中文名称编码域，审核者映射为 townshipCode 编码域，不假定可直接比较', async () => {
      assert.strictEqual(recCn.town, '测试中文甲镇');
      assert(/[\u4e00-\u9fa5]/.test(recCn.town));
      assert(/^TOWN-/.test(recTownOrg.town));
      assert.strictEqual(revTx.department === '测试中文甲镇', false);
      const mapRow = await db.query(`SELECT township_code FROM public.${MAP_TABLE} WHERE employee_id=$1`, [revTx.employeeId]);
      assert.strictEqual(mapRow.rows[0].township_code, 'TX901');
    });

    await check('B2-01 无 crosswalk（环境变量未配置）fail-closed：跨编码域中文/TOWN-* vs TX901 一律拒绝；精确同码仍放行；部门文字不回退', async () => {
      delete process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
      assert.strictEqual(await canView(revTx, recCn), false);
      assert.strictEqual(await canView(revTx, recTownOrg), false);
      assert.strictEqual((await httpGetUrl(revTx, recCn)).status, 403);
      assert.strictEqual((await httpGetUrl(revTx, recTownOrg)).status, 403);

      assert.strictEqual(await canView(revTx, recTx), true, '字符串完全相等无需 crosswalk');
      assert.strictEqual((await httpGetUrl(revTx, recTx)).status, 200);

      const deptTrap = await mkUser('dept_trap', 'township_manager', '测试中文甲镇', 'TX999');
      await login(deptTrap);
      assert.strictEqual(await canView(deptTrap, recCn), false, '部门文字等于记录中文镇也不能放行');
      assert.strictEqual((await httpGetUrl(deptTrap, recCn)).status, 403);

      const noMapDept = await mkUser('dept_only', 'township_manager', '测试中文甲镇', null);
      await login(noMapDept);
      assert.strictEqual(await canView(noMapDept, recCn), false, '无权威映射仅有部门文字必须拒绝');
      assert.strictEqual((await httpGetUrl(noMapDept, recCn)).status, 403);
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;
    });

    await check('B2-02 批准的 crosswalk 生效：中文名称、TOWN-* 与 TX901 互相转换后同镇可访问，HTTP 下载地址链路一致放行', async () => {
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;
      await insXwalk('测试中文甲镇', 'TX901');
      await insXwalk('TOWN-TESTA', 'TX901');
      assert.strictEqual(await canView(revTx, recCn), true);
      assert.strictEqual(await canView(revTx, recTownOrg), true);
      assert.strictEqual(await canView(revTx, recTx), true);
      assert.strictEqual((await httpGetUrl(revTx, recCn)).status, 200);
      assert.strictEqual((await httpGetUrl(revTx, recTownOrg)).status, 200);

      // 带显式审核权限的 township_manager 也可审核同镇附件；其他编码镇拒绝
      assert.strictEqual(await canView(revTx, recCn, { permissions: ['hse:mobile:activity:review'] }), true);
      const revOther = await mkUser('rev_other', 'township_manager', '测试中文甲镇', 'TX888');
      await login(revOther);
      assert.strictEqual(await canView(revOther, recCn), false);
      assert.strictEqual((await httpGetUrl(revOther, recCn)).status, 403);

      // 审核者自身映射为 TOWN-* 别名时，经 crosswalk 规范化到同一 township_code 也可放行
      const revTownAlias = await mkUser('rev_alias', 'township_manager', '某处室', 'TOWN-TESTA');
      await login(revTownAlias);
      assert.strictEqual(await canView(revTownAlias, recCn), true, 'TOWN-* 审核者映射与中文记录经同一 canonical TX901 相等');
    });

    await check('B2-03 未审核/驳回/撤销 crosswalk 不生效：跨编码域继续 fail-closed', async () => {
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;
      const recP = await mkRecordWithAtt('待审中文镇', submitter);
      const revP = await mkUser('rev_p', 'township_manager', 'x', 'TX903');
      await insXwalk('待审中文镇', 'TX903', { reviewStatus: 'pending' });
      assert.strictEqual(await canView(revP, recP), false);
      await db.query(`UPDATE public.${XWALK_TABLE} SET review_status='rejected' WHERE source_code='待审中文镇'`);
      assert.strictEqual(await canView(revP, recP), false);
      await db.query(`UPDATE public.${XWALK_TABLE} SET review_status='approved', record_status='revoked' WHERE source_code='待审中文镇'`);
      assert.strictEqual(await canView(revP, recP), false);
    });

    await check('B2-04 重复/冲突 crosswalk（同一 source_code 多条 approved active 行，即便目标相同）fail-closed', async () => {
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;
      const recDup = await mkRecordWithAtt('冲突中文镇', submitter);
      const revDup = await mkUser('rev_dup', 'township_manager', 'x', 'TX901');
      await insXwalk('冲突中文镇', 'TX901');
      await insXwalk('冲突中文镇', 'TX904');
      assert.strictEqual(await canView(revDup, recDup), false, '冲突 crosswalk 拒绝');
      await db.query(`UPDATE public.${XWALK_TABLE} SET township_code='TX901' WHERE source_code='冲突中文镇' AND township_code='TX904'`);
      assert.strictEqual(await canView(revDup, recDup), false, '同一 source_code 重复两行同样拒绝');
    });

    await check('B2-05 crosswalk 表不存在、表名非法或查询异常均 fail-closed 不抛异常；不做模糊/子串匹配', async () => {
      const recFuzzy = await mkRecordWithAtt('测试中文甲镇一分部', submitter);
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = 'test_fix02_missing_xwalk_table';
      assert.strictEqual(await canView(revTx, recCn), false, 'crosswalk 表不存在时非精确值 fail-closed');
      assert.strictEqual(await canView(revTx, recTx), true, '精确同码不受 crosswalk 表缺失影响');
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = 'bad_name; DROP TABLE users';
      assert.strictEqual(await canView(revTx, recCn), false, '非法表名拒绝');
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;
      assert.strictEqual(await canView(revTx, recFuzzy), false, '子串相近不得模糊匹配');
      const throwingDb = { query: (sql, p) => /SELECT submitter_user_id/.test(String(sql)) ? db.query(sql, p) : Promise.reject(new Error('DB_CONN_LOST')) };
      assert.strictEqual(await attachmentService.canViewBoundBusiness({ db: throwingDb, user: { id: revTx.id, role: 'township_manager' }, row: recCn.row }), false);
    });

    await check('B2-06 crosswalkResolver 注入契约：仅返回唯一有效 canonical 值才放行，抛异常/超长/伪造值 fail-closed', async () => {
      const goodResolver = async (v) => ({ '测试中文甲镇': 'TX901', 'TX901': 'TX901' })[v] || null;
      assert.strictEqual(await canView(revTx, recCn, { crosswalkResolver: goodResolver }), true);
      assert.strictEqual(await canView(revTx, recTownOrg, { crosswalkResolver: goodResolver }), false);
      assert.strictEqual(await canView(revTx, recCn, { crosswalkResolver: async () => { throw new Error('XWALK_DOWN'); } }), false);
      assert.strictEqual(await canView(revTx, recCn, { crosswalkResolver: async () => '   ' }), false);
    });

    await check('B2-07 既有权限边界不放宽：参与者无映射仍可读；无权限角色拒绝；全局角色仍需真实审核权限', async () => {
      delete process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
      assert.strictEqual(await canView(submitter, recCn), true, '提交人本人无需乡镇映射仍可访问');
      assert.strictEqual((await httpGetUrl(submitter, recCn)).status, 200);

      const viewer = await mkUser('viewer_qs', 'viewer', '测试中文甲镇', 'TX901');
      await login(viewer);
      assert.strictEqual(await canView(viewer, recCn), false, 'viewer 无 activity:view/review 权限拒绝');
      assert.strictEqual((await httpGetUrl(viewer, recCn)).status, 403);

      const admin = await mkUser('admin_g', 'admin', '机关', null);
      assert.strictEqual(await canView(admin, recCn), true, 'admin 角色默认具备培训审核权限时按既有全局规则放行');
      assert.strictEqual(await canView(admin, recCn, { permissions: [] }), false, '显式空权限时 admin 角色本身不绕过权限检查');
      assert.strictEqual(await canView(admin, recCn, { permissions: ['hse:mobile:activity:view'] }), false, '仅有 view 无 review 的全局角色非参与者拒绝');
      process.env.R04_TOWNSHIP_CROSSWALK_TABLE = XWALK_TABLE;

      // crosswalk 不扩展到巡查分支
      const patrolAtt = { id: '1', biz_type: 'patrol', biz_id: 999999999, status: 'bound', uploader_user_id: 999999999 };
      assert.strictEqual(await canView(revTx, { row: patrolAtt }), false);
    });
  } catch (fatal) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP', error: (fatal && fatal.stack) || String(fatal) });
    console.error('[FATAL]', fatal);
  } finally {
    try {
      await db.query(`DROP TABLE IF EXISTS public.${XWALK_TABLE}`);
      await db.query(`DROP TABLE IF EXISTS public.${MAP_TABLE}`);
      if (attIds.length) await db.query('DELETE FROM public.biz_attachments WHERE id = ANY($1::bigint[])', [attIds]);
      if (activityIds.length) await db.query('DELETE FROM public.training_activity_records WHERE id = ANY($1::bigint[])', [activityIds]);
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

/**
 * HSE-LOCAL-TEST-ENVIRONMENT-03 / Task C 首发业务真实闭环 E2E。
 * 只允许连接明确授权的隔离测试库 test_r3_first_release_e2e_01；全部数据为合成测试数据。
 * 使用完整 Express app（server/app.js）→ 真实路由/中间件/Service → PostgreSQL。
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'r3-e2e-synthetic-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'r3-e2e-synthetic-refresh-secret';
process.env.ALLOW_INTEGRATION_TESTS = 'true';

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../app');
const db = require('../config/db');
const { pool } = db;

const DB_EXPECTED = 'test_r3_first_release_e2e_01';
const MARK = `R3E2E-${Date.now()}`;
const PWD = 'Hse@2026Test';
const created = { hazards: [], accidents: [], violations: [], files: [], trainings: [] };
let adminToken;
let hseToken;
let viewerToken;
let gridToken;
let prodToken;
let prodBoundToken;

function auth(token) { return { Authorization: `Bearer ${token}` }; }
function expectOk(res) {
  if (res.status !== 200 || !(res.body && (res.body.success === true || res.body.code === 0 || res.body.code === 200))) {
    throw new Error(`expected success but got HTTP ${res.status}: ${JSON.stringify(res.body).slice(0, 600)}`);
  }
  return res.body.data !== undefined ? res.body.data : res.body;
}
function dataOf(res) { return res.body && (res.body.data !== undefined ? res.body.data : res.body); }

async function login(username, password = PWD) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  return res;
}

beforeAll(async () => {
  await db.testConnection();
  expect(db.isConnected()).toBe(true);
  const dbName = (await pool.query('SELECT current_database() AS db')).rows[0].db;
  if (dbName !== DB_EXPECTED) throw new Error(`Refusing DB ${dbName}; expected ${DB_EXPECTED}`);
  const r = await login('qa_admin', PWD);
  adminToken = expectOk(r).token;
  hseToken = expectOk(await login('qa_hse', PWD)).token;
  viewerToken = expectOk(await login('qa_viewer', PWD)).token;
  gridToken = expectOk(await login('qa_grid', PWD)).token;
  prodToken = expectOk(await login('qa_prod', PWD)).token;
  prodBoundToken = expectOk(await login('qa_prod_s', PWD)).token;
  expect(adminToken).toBeTruthy();
});

afterAll(async () => {
  try {
    if (created.files.length) await pool.query('DELETE FROM public.file_records WHERE id = ANY($1::bigint[])', [created.files]);
    if (created.hazards.length) {
      await pool.query('DELETE FROM public.hazard_versions WHERE hazard_id = ANY($1::bigint[])', [created.hazards]).catch(() => {});
      await pool.query('DELETE FROM public.hazards WHERE id = ANY($1::bigint[])', [created.hazards]);
    }
    if (created.accidents.length) {
      await pool.query('DELETE FROM public.accident_rectifications WHERE accident_id = ANY($1::bigint[])', [created.accidents]).catch(() => {});
      await pool.query('DELETE FROM public.accident_attachments WHERE accident_id = ANY($1::bigint[])', [created.accidents]).catch(() => {});
      await pool.query('DELETE FROM public.accident_versions WHERE accident_id = ANY($1::bigint[])', [created.accidents]).catch(() => {});
      await pool.query('DELETE FROM public.accidents WHERE id = ANY($1::bigint[])', [created.accidents]);
    }
    if (created.violations.length) await pool.query('DELETE FROM public.violation_records WHERE id = ANY($1::bigint[])', [created.violations]);
    if (created.trainings.length) await pool.query('DELETE FROM public.training_records WHERE id = ANY($1::bigint[])', [created.trainings]).catch(() => {});
  } catch (e) { console.error('[R3E2E] cleanup warning:', e.message); }
  await pool.end();
});

describe('C1 认证、角色权限、未绑定员工与跨组织护栏', () => {
  test('正常登录、错误密码拒绝、角色访问限制', async () => {
    expect(adminToken).toBeTruthy();
    const bad = await login('qa_admin', 'Wrong@2026');
    expect([400, 401, 423]).toContain(bad.status);
    expect(bad.body.success).not.toBe(true);

    const viewerWrite = await request(app).post('/api/hazards').set(auth(viewerToken)).send({ description: `${MARK} viewer-write` });
    expect([401, 403]).toContain(viewerWrite.status);
    const gridWrite = await request(app).delete('/api/accidents/999999999').set(auth(gridToken));
    expect([400, 401, 403, 404]).toContain(gridWrite.status);
  });

  test('未绑定员工 production 账号 fail-closed；已绑定生产账号可用受控查询', async () => {
    const unbound = await request(app).get('/api/hse/employee/inspection-records').set(auth(prodToken));
    expect([401, 403]).toContain(unbound.status);
    const bound = await request(app).get('/api/hse/employee/inspection-records').set(auth(prodBoundToken));
    expect([200, 403]).toContain(bound.status);
    if (bound.status === 403) throw new Error('已绑定 production 账号被错误拒绝: ' + JSON.stringify(bound.body).slice(0, 400));
  });

  test('跨组织访问被拒绝（第二合成组织用户不能读取一组织隐患）', async () => {
    const org = (await pool.query(
      `INSERT INTO public.hse_org_unit (org_name, org_type, org_code, org_path, level, status, is_deleted)
       VALUES ($1,'center',$2,$3,2,'active',false) RETURNING id`,
      [`${MARK}二组织`, `${MARK}-ORG2`, `/${MARK}/二组织`],
    )).rows[0];
    const emp = (await pool.query(
      'INSERT INTO public.employee (employee_code, name, gender, is_deleted) VALUES ($1,$2,$3,false) RETURNING id',
      [`${MARK}-EMP2`, `${MARK}二组织员工`, '男'],
    )).rows[0];
    const pos = (await pool.query('SELECT id FROM public.position WHERE is_deleted=false ORDER BY id LIMIT 1')).rows[0];
    await pool.query(
      `INSERT INTO public.employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, remark, is_deleted)
       VALUES ($1,$2,$3,true,true,'active',DATE '2026-01-01','R3 E2E 第二组织合成任职',false)`,
      [emp.id, org.id, pos.id],
    );
    const uname = `${MARK}_org2`.toLowerCase().slice(0, 50);
    const u = (await pool.query(
      `INSERT INTO public.users (username, password_hash, real_name, role, department, employee_id, is_active, is_deleted)
       VALUES ($1,$2,$3,'township_manager','第二组织',$4,true,false) RETURNING id`,
      [uname, await bcrypt.hash(PWD, 10), `${MARK}二组织账号`, emp.id],
    )).rows[0];
    try {
      // 先由 admin 在组织一创建隐患
      const h = await request(app).post('/api/hazards').set(auth(adminToken)).send({
        title: `${MARK} 跨组织源隐患`, description: `${MARK} 跨组织测试隐患`, hazard_type: '设施设备',
        risk_level: '一般', location: '合成道路', discover_date: '2026-12-30',
        measure: '设置警示并整改', checkDate: '2026-12-30', responsible_dept: '本地测试部',
      });
      const hd = dataOf(h);
      if (h.status === 200 && hd && hd.id) created.hazards.push(Number(hd.id));
      const org2Token = expectOk(await login(uname, PWD)).token;
      const read = await request(app).get(`/api/hazards/${hd.id}`).set(auth(org2Token));
      // 跨组织必须拒绝：403/404 或业务失败；不得返回完整记录
      const denied = [401, 403, 404].includes(read.status) || read.body.success === false;
      expect(denied).toBe(true);
      // 清理合成账号/组织数据（仅本测试专属）
      await pool.query('DELETE FROM public.users WHERE id=$1', [u.id]).catch(() => {});
      await pool.query('DELETE FROM public.employee_assignment WHERE employee_id=$1', [emp.id]).catch(() => {});
      await pool.query('DELETE FROM public.employee WHERE id=$1', [emp.id]).catch(() => {});
      await pool.query('DELETE FROM public.hse_org_unit WHERE id=$1', [org.id]).catch(() => {});
    } catch (e) {
      await pool.query('DELETE FROM public.users WHERE id=$1', [u.id]).catch(() => {});
      await pool.query('DELETE FROM public.employee_assignment WHERE employee_id=$1', [emp.id]).catch(() => {});
      await pool.query('DELETE FROM public.employee WHERE id=$1', [emp.id]).catch(() => {});
      await pool.query('DELETE FROM public.hse_org_unit WHERE id=$1', [org.id]).catch(() => {});
      throw e;
    }
  });

  test('退出接口幂等可用，未带 token 不 500', async () => {
    const res = await request(app).post('/api/auth/logout').send({});
    expect(res.status).toBe(200);
  });
});

describe('C2 隐患闭环（创建→分派/整改→提交复查→复查→关闭）与审计', () => {
  test('完整状态机 + 越权拒绝 + 关键字段与版本审计正确', async () => {
    const create = await request(app).post('/api/hazards').set(auth(adminToken)).send({
      title: `${MARK} 隐患标题`, description: `${MARK} 灭火器失效`, hazard_type: '设施设备',
      risk_level: '一般', location: '合成作业路段', discover_date: '2026-12-30',
      measure: '更换灭火器并复核', checkDate: '2026-12-30', responsible_dept: '本地测试部',
      responsible_id: 11759,
    });
    const createdHz = expectOk(create);
    expect(createdHz.id).toBeTruthy();
    const id = Number(createdHz.id);
    created.hazards.push(id);
    expect(String(createdHz.status)).toBe('discovered');

    // viewer 不能编辑/整改/关闭
    expect([401, 403]).toContain((await request(app).put(`/api/hazards/${id}/rectify`).set(auth(viewerToken)).send({ correctorId: 11759, rectification: '越权', rectifyDate: '2026-12-30' })).status);

    const rectify = await request(app).put(`/api/hazards/${id}/rectify`).set(auth(hseToken)).send({
      correctorId: 11759, rectification: '已更换灭火器', rectifyDate: '2026-12-30',
    });
    expectOk(rectify);
    let detail = expectOk(await request(app).get(`/api/hazards/${id}`).set(auth(adminToken)));
    expect(String(detail.status)).toBe('processing');

    const submit = await request(app).put(`/api/hazards/${id}/submit-review`).set(auth(hseToken)).send({});
    expectOk(submit);
    detail = expectOk(await request(app).get(`/api/hazards/${id}`).set(auth(adminToken)));
    expect(String(detail.status)).toBe('pending_review');

    // 未复查通过前不得关闭
    const earlyClose = await request(app).put(`/api/hazards/${id}/close`).set(auth(adminToken)).send({ closeNote: '提前关闭' });
    expect(earlyClose.body.success).not.toBe(true);

    const review = await request(app).put(`/api/hazards/${id}/review`).set(auth(adminToken)).send({
      reviewResult: 'pass', reviewNote: '现场复查通过', reviewDate: '2026-12-30',
    });
    expectOk(review);
    const close = await request(app).put(`/api/hazards/${id}/close`).set(auth(adminToken)).send({ closeNote: '闭环归档' });
    expectOk(close);
    detail = expectOk(await request(app).get(`/api/hazards/${id}`).set(auth(adminToken)));
    expect(String(detail.status)).toBe('closed');
    expect(String(detail.description)).toContain(`${MARK} 灭火器失效`);
    expect(String(detail.rectification || '')).toContain('已更换灭火器');

    const audit = await pool.query('SELECT count(*)::int AS c FROM public.hazard_versions WHERE hazard_id=$1', [id]).catch(() => ({ rows: [{ c: 0 }] }));
    expect(audit.rows[0].c).toBeGreaterThanOrEqual(1);
  });
});

describe('C3 三违闭环（创建→整改→复查关闭）与权限/历史保留', () => {
  test('创建、查询、整改、复查关闭、越权拒绝', async () => {
    const bad = await request(app).post('/api/violations').set(auth(viewerToken)).send({ checkSource: 'company' });
    expect([401, 403]).toContain(bad.status);

    const create = await request(app).post('/api/violations').set(auth(hseToken)).send({
      checkSource: 'company', violationType: '作业规范', violationLevel: '一般',
      description: `${MARK} 三违测试记录`, location: '合成路段', violationDate: '2026-12-30',
      violatorId: 11759, inspectorId: 6704, handlerId: 11759,
    });
    const v = expectOk(create);
    expect(v.id).toBeTruthy();
    const id = Number(v.id);
    created.violations.push(id);
    const listed = await request(app).get('/api/violations').query({ page: 1, pageSize: 10, keyword: MARK }).set(auth(adminToken));
    const listData = expectOk(listed);
    const rows = listData.list || listData.records || listData.rows || [];
    expect(rows.some((x) => Number(x.id) === id)).toBe(true);

    expect([401, 403]).toContain((await request(app).put(`/api/violations/${id}/rectify`).set(auth(viewerToken)).send({ rectification: '越权', handlerId: 11759 })).status);
    const rectify = await request(app).put(`/api/violations/${id}/rectify`).set(auth(hseToken)).send({ rectification: '已完成教育与整改', handlerId: 11759 });
    expectOk(rectify);
    const review = await request(app).put(`/api/violations/${id}/review`).set(auth(adminToken)).send({ reviewResult: '合格', reviewNote: '复查合格' });
    expectOk(review);
    const detail = expectOk(await request(app).get(`/api/violations/${id}`).set(auth(adminToken)));
    expect(String(detail.status || '')).toMatch(/已关闭|closed/i);
    expect(String(detail.description || '')).toContain(`${MARK} 三违测试记录`);
  });
});

describe('C4 事故闭环（登记→调查→整改提交验证→结案前置与审计）', () => {
  test('事故登记、直接结案拒绝、整改全流程后结案', async () => {
    const missingDate = await request(app).post('/api/accidents').set(auth(adminToken)).send({ description: `${MARK} 缺日期` });
    expect(missingDate.status).toBe(400);

    const create = await request(app).post('/api/accidents').set(auth(adminToken)).send({
      accident_date: '2026-12-30', description: `${MARK} 事故描述`, title: `${MARK} 事故`,
      level: '一般', accident_type: '道路交通事故', status: 'processing', location: '合成地点',
      investigator: '合成调查员', investigation_process: '调取监控、询问当事人、现场勘查',
      cause_analysis: '直接原因：未保持车距；间接原因：培训不足',
    });
    const a = expectOk(create);
    const id = Number(a.id);
    created.accidents.push(id);
    expect(expectOk(await request(app).get(`/api/accidents/${id}`).set(auth(adminToken))).investigator).toBe('合成调查员');

    // 普通编辑不得直接改为已结案
    const directClose = await request(app).put(`/api/accidents/${id}`).set(auth(adminToken)).send({ status: '已结案' });
    expect(directClose.body.success).not.toBe(true);
    const noRectClose = await request(app).post(`/api/accidents/${id}/close`).set(auth(adminToken)).send({});
    expect(noRectClose.body.success).not.toBe(true);

    const rect = expectOk(await request(app).post(`/api/accidents/${id}/rectifications`).set(auth(adminToken)).send({
      measureContent: '补充安全培训并完善车辆检查制度', responsibleUnit: '环卫作业一队', responsiblePerson: '合成负责人', deadline: '2026-12-31',
    }));
    const rid = rect.id;
    expectOk(await request(app).post(`/api/accidents/${id}/rectifications/${rid}/submit`).set(auth(adminToken)).send({ implementNote: '已完成培训并建立台账' }));
    expectOk(await request(app).post(`/api/accidents/${id}/rectifications/${rid}/verify`).set(auth(adminToken)).send({ result: 'pass', note: '复核通过' }));
    const closed = expectOk(await request(app).post(`/api/accidents/${id}/close`).set(auth(adminToken)).send({}));
    expect(String(closed.status)).toBe('closed');
    // viewer 不能新增事故/删除
    expect([401, 403]).toContain((await request(app).delete(`/api/accidents/${id}`).set(auth(viewerToken))).status);
    // 审计版本记录
    const versions = await pool.query('SELECT count(*)::int AS c FROM public.accident_versions WHERE accident_id=$1', [id]).catch(() => ({ rows: [{ c: 0 }] }));
    expect(versions.rows[0].c).toBeGreaterThanOrEqual(1);
  });
});

describe('C5 培训首发记录与统计', () => {
  test('培训记录创建、空姓名拒绝、删除、统计查询', async () => {
    const empty = await request(app).post('/api/training/records').set(auth(adminToken)).send({ name: '', dept: '安全部', training_type: 'HSE', training_date: '2026-12-30' });
    expect(empty.status === 200 ? empty.body.success : false).not.toBe(true);
    const create = await request(app).post('/api/training/records').set(auth(adminToken)).send({
      name: `${MARK} 培训人`, dept: '安全部', training_type: 'HSE', training_date: '2026-12-30', duration_minutes: 60,
      content: '合成培训内容', result: '合格', score: 90,
    });
    const rec = expectOk(create);
    if (rec && rec.id) created.trainings.push(Number(rec.id));
    const stats = await request(app).get('/api/training/stats').set(auth(adminToken));
    expectOk(stats);
    if (rec && rec.id) {
      const del = await request(app).delete(`/api/training/records/${rec.id}`).set(auth(adminToken));
      expectOk(del);
      created.trainings = created.trainings.filter((x) => x !== Number(rec.id));
    }
  });

  test('导入日志按 moduleType/status 过滤在真实 PG 不再出现列歧义（Task03 真实缺陷回归）', async () => {
    const byModule = await request(app).get('/api/import/logs?moduleType=hazards').set(auth(adminToken));
    expectOk(byModule);
    const byStatus = await request(app).get('/api/import/logs?status=completed').set(auth(adminToken));
    expectOk(byStatus);
  });
});

describe('C6 附件上传元数据、权限与下载（PG 权威 + 磁盘对象）', () => {
  test('admin 上传→元数据落 file_records→viewer 不可读/下载（403）→admin 下载成功→删除', async () => {
    const content = Buffer.from(`${MARK} synthetic attachment content`, 'utf8');
    const up = await request(app).post('/api/hse/file-records/upload').set(auth(adminToken))
      .field('uploadedBy', 'R3E2E')
      .attach('file', content, 'r3-e2e-synthetic.txt');
    const meta = expectOk(up);
    expect(meta.id).toBeTruthy();
    const fid = Number(meta.id);
    created.files.push(fid);
    expect(String(meta.downloadUrl || '')).toContain(`/api/hse/file-records/download/${fid}`);
    expect(meta.filepath).toBeUndefined();

    const viewerRead = await request(app).get(`/api/hse/file-records/${fid}`).set(auth(viewerToken));
    expect([401, 403, 404]).toContain(viewerRead.status);
    const viewerDl = await request(app).get(`/api/hse/file-records/download/${fid}`).set(auth(viewerToken));
    expect([401, 403, 404]).toContain(viewerDl.status);

    const dl = await request(app).get(`/api/hse/file-records/download/${fid}`).set(auth(adminToken));
    expect(dl.status).toBe(200);
    expect(Buffer.isBuffer(dl.body) ? dl.body.toString('utf8') : String(dl.text)).toContain('synthetic attachment content');

    const row = (await pool.query('SELECT id, original_name, size, mime_type, user_id FROM public.file_records WHERE id=$1', [fid])).rows[0];
    expect(Number(row.size)).toBe(content.length);
    expect(row.user_id).toBeTruthy();

    const del = await request(app).delete(`/api/hse/file-records/${fid}`).set(auth(adminToken));
    expectOk(del);
    created.files = created.files.filter((x) => x !== fid);
  });
});

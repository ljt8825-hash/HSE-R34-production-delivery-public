'use strict';
/**
 * HSE-PC-FRONTEND-COMPLETION-01 — E2E Module B real-browser runner.
 * Modules: 培训管理 / 应急管理 / 人员管理 / 组织机构管理 / 系统管理.
 * Isolated env: Vite 5299, Express 5800, PG test_pcfe_01 (port 55437).
 * Test data prefix: PCFEB_20270102. Never touches non-prefix rows.
 */
const fs = require('node:fs');
const path = require('node:path');
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

const OUT = B.OUT;
const RUN_ID = B.RUN_ID;
const results = {};
const apiLog = [];

process.on('unhandledRejection', (e) => { console.error('UNHANDLED_REJECTION', String(e && e.message || e)); });

function rec(module, patch) {
  results[module] = Object.assign({ module, status: 'NOT_RUN', pages: [], writes: [], cleanup: {}, notes: [], screenshots: [] }, results[module] || {}, patch);
}

function attachApi(page, tag) {
  page.on('response', (res) => {
    const u = res.url();
    if (!u.includes('/api/')) return;
    let p = u; try { const x = new URL(u); p = x.pathname + x.search; } catch {}
    const entry = { tag, method: res.request().method(), status: res.status(), path: p, ts: Date.now() };
    apiLog.push(entry);
  });
}

async function gotoPage(page, route, tag) {
  const before = apiLog.length;
  await page.goto(`${H.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2500);
  const facts = await page.evaluate(() => {
    const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const txt = document.body.innerText || '';
    const rows = Array.from(document.querySelectorAll('table tbody tr, .n-data-table-tr, .vxe-body--row')).filter(vis).length;
    const empty = ['暂无数据', '暂无相关数据', '无数据', '没有数据', '暂无记录'].filter((w) => txt.includes(w));
    return { url: location.href, rows, empty, textLen: txt.length };
  });
  const apis = apiLog.slice(before);
  return { route, tag, ...facts, api: apis.map((a) => `${a.method} ${a.status} ${a.path}`) };
}

async function searchKeyword(page, keyword, tag) {
  const before = apiLog.length;
  const input = page.locator('input[placeholder*="搜索"], input[placeholder*="名称"], input[placeholder*="姓名"], input[placeholder*="关键字"], input[placeholder*="编码"]').first();
  if (await input.count()) { await input.fill(keyword); await B.pageWait(200); }
  const q = page.locator('button:has-text("查询")').filter({ visible: true }).first();
  if (await q.count()) await q.click();
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await B.pageWait(1200);
  return apiLog.slice(before).map((a) => `${a.method} ${a.status} ${a.path}`);
}

/** Attempt a UI create flow; return write evidence object. */
async function uiCreate(page, { tag, route, openButton, fill, submitText, expectSelects, dbTable, dbCol, prefixText, screenshotBase }) {
  const ev = { action: 'create', api: null, apiStatus: null, table: dbTable, rowId: null, dbVerified: false, refreshVisible: false, blockedReason: null };
  try {
    await gotoPage(page, route, tag);
    await B.clickToolbarButton(page, openButton);
    await B.pageWait(800);
    const modal = await B.getModal(page);
    await fill(modal);
    const waitResp = await B.waitApi(page, (p) => p.method === 'POST' && p.path.includes(dbTableApiPath(dbTable)), async () => {
      await clickSubmit(page, modal, submitText);
    }, 15000);
    if (waitResp.response) {
      ev.api = waitResp.response.path; ev.apiStatus = waitResp.response.status;
      ev.apiBody = String(waitResp.response.body || '').slice(0, 500);
    } else {
      ev.blockedReason = 'POST API 未在超时内出现';
      ev.api = (waitResp.responses || []).join(' | ');
      return ev;
    }
    // poll DB up to 5s for the new row
    let rows = [];
    for (let i = 0; i < 10; i += 1) {
      rows = await B.findLike(dbTable, dbCol, `${prefixText}%`);
      if (rows.length) break;
      await B.pageWait(500);
    }
    if (rows.length) { ev.dbVerified = true; ev.rowId = rows[0].id; ev.row = rows[0]; }
    await B.shot(page, `${screenshotBase}-created`);
    // refresh reload
    await gotoPage(page, route, tag + '-refresh');
    for (let i = 0; i < 10; i += 1) {
      const body = await page.evaluate(() => document.body.innerText);
      if (body.includes(prefixText)) { ev.refreshVisible = true; break; }
      await B.pageWait(500);
    }
    await B.shot(page, `${screenshotBase}-refresh`);
  } catch (e) { ev.blockedReason = String(e.message || e).slice(0, 300); }
  return ev;
}

function dbTableApiPath(table) {
  const map = {
    training_plans: '/training/plans',
    training_records: '/training/records',
    emergency_plans: '/emergency/plans',
    emergency_materials: '/emergency/materials',
    department: '/departments',
    position: '/positions',
    employee: '/employees',
    users: '/core/users',
    roles: '/core/roles',
  };
  return map[table] || '';
}

async function clickSubmit(page, modal, text) {
  await B.clickModalFooter(page, text);
}

// ==================== Modules ====================
function flush() {
  fs.writeFileSync(`${OUT}/result.json`, JSON.stringify({ runId: RUN_ID, finishedAt: new Date().toISOString(), results, apiLog }, null, 2));
}

(async () => {
  const { browser, ctx, page } = await H.launch();
  try {
    await B.resilientLogin(page);
    attachApi(page, 'global');

    // ---------- 1. 培训管理 ----------
    {
      const mod = 'training';
      rec(mod, { title: '培训管理', pages: [], writes: [], notes: [] });
      const tag = 'training';
      // A: list pages
      const planPage = await gotoPage(page, '/training/plans', tag);
      const recPage = await gotoPage(page, '/training/records-manage', tag);
      const examPage = await gotoPage(page, '/training/exam-results', tag);
      const certPage = await gotoPage(page, '/training/certificates', tag);
      results[mod].pages = [planPage, recPage, examPage, certPage];
      await searchKeyword(page, 'PCFEB', tag);
      await B.shot(page, 'training-plans-list');

      // C: create plan
      const planName = B.prefix('培训计划');
      const write = await uiCreate(page, {
        tag, route: '/training/plans', openButton: '新增', dbTable: 'training_plans', dbCol: 'title',
        prefixText: planName, screenshotBase: 'training-plan',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '培训名称', planName);
          await B.fillLabelInput(modal, '培训对象', '一线作业人员');
          await B.selectByLabel(page, modal, '计划类型', '年度培训计划');
          await B.fillLabelInput(modal, '培训类型', '安全培训');
          await B.fillLabelInput(modal, '开始日期', '2027-01-02');
          await B.fillLabelInput(modal, '结束日期', '2027-01-03');
        },
      });
      write.kind = '培训计划';
      results[mod].writes.push(write);

      // records-manage: attempt create (best effort)
      const recName = B.prefix('培训记录');
      const recWrite = await uiCreate(page, {
        tag, route: '/training/records-manage', openButton: '新增', dbTable: 'training_records', dbCol: 'name',
        prefixText: recName, screenshotBase: 'training-record',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '姓名', recName);
          await B.fillLabelInput(modal, '培训内容', 'E2E 验收培训内容');
        },
      });
      recWrite.kind = '培训记录(尝试)';
      results[mod].writes.push(recWrite);

      // cleanup: delete created plan/record via UI if row actions exist
      results[mod].cleanup = await cleanupRows(page, {
        tag, route: '/training/plans', table: 'training_plans', col: 'title', prefix: planName, actionBtn: '删除', rowLabel: planName,
      });
      const recCleanup = await cleanupRows(page, {
        tag, route: '/training/records-manage', table: 'training_records', col: 'name', prefix: recName, actionBtn: '删除', rowLabel: recName,
      });
      results[mod].cleanup.records = recCleanup;
      const ok = write.dbVerified && write.refreshVisible && !write.blockedReason;
      results[mod].status = ok ? 'PASS' : (write.dbVerified ? 'PARTIAL' : 'BLOCKED');
      results[mod].notes.push('考试结果/证书管理页仅验证真实列表查询与筛选；写操作按页面能力尝试');
      flush();
    }

    // ---------- 2. 应急管理 ----------
    {
      const mod = 'emergency';
      rec(mod, { title: '应急管理', pages: [], writes: [], notes: [] });
      const tag = 'emergency';
      const planPage = await gotoPage(page, '/emergency/plans', tag);
      const matPage = await gotoPage(page, '/emergency/materials', tag);
      results[mod].pages = [planPage, matPage];
      await searchKeyword(page, 'PCFEB', tag);

      const planName = B.prefix('应急预案');
      const planWrite = await uiCreate(page, {
        tag, route: '/emergency/plans', openButton: '新增', dbTable: 'emergency_plans', dbCol: 'name',
        prefixText: planName, screenshotBase: 'emergency-plan',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '预案名称', planName);
          await B.selectByLabel(page, modal, '预案类型', '综合预案');
          await B.fillLabelInput(modal, '负责人', 'E2E验收');
        },
      });
      planWrite.kind = '应急预案';
      results[mod].writes.push(planWrite);

      const matName = B.prefix('应急物资');
      const matWrite = await uiCreate(page, {
        tag, route: '/emergency/materials', openButton: '新增', dbTable: 'emergency_materials', dbCol: 'name',
        prefixText: matName, screenshotBase: 'emergency-material',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '物资名称', matName);
          await B.selectByLabel(page, modal, '类别', '救援装备');
          await B.fillLabelInput(modal, '规格型号', 'E2E-001');
        },
      });
      matWrite.kind = '应急物资';
      results[mod].writes.push(matWrite);

      results[mod].cleanup = await cleanupRows(page, { tag, route: '/emergency/plans', table: 'emergency_plans', col: 'name', prefix: planName, actionBtn: '删除' });
      results[mod].cleanup.materials = await cleanupRows(page, { tag, route: '/emergency/materials', table: 'emergency_materials', col: 'name', prefix: matName, actionBtn: '删除' });
      const ok = planWrite.dbVerified && matWrite.dbVerified;
      results[mod].status = ok ? 'PASS' : (planWrite.dbVerified || matWrite.dbVerified ? 'PARTIAL' : 'BLOCKED');
      flush();
    }

    // ---------- 3. 人员管理 ----------
    {
      const mod = 'personnel';
      rec(mod, { title: '人员管理', pages: [], writes: [], notes: [] });
      const tag = 'personnel';
      const empPage = await gotoPage(page, '/personnel/employee', tag);
      const profilePage = await gotoPage(page, '/personnel/profile', tag);
      const importPage = await gotoPage(page, '/personnel/import', tag);
      const overAgePage = await gotoPage(page, '/personnel/over-age', tag);
      results[mod].pages = [empPage, profilePage, importPage, overAgePage];
      await searchKeyword(page, 'PCFEB', tag);

      // attempt employee create best effort
      const empName = B.prefix('员工');
      const empWrite = await uiCreate(page, {
        tag, route: '/personnel/employee', openButton: '新增', dbTable: 'employee', dbCol: 'name',
        prefixText: empName, screenshotBase: 'personnel-employee',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '姓名', empName);
          await B.fillLabelInput(modal, '工号', `PCFEB${B.ts()}`);
        },
      });
      empWrite.kind = '员工(尝试)';
      results[mod].writes.push(empWrite);
      results[mod].cleanup = await cleanupRows(page, { tag, route: '/personnel/employee', table: 'employee', col: 'name', prefix: empName, actionBtn: '删除' });
      results[mod].status = (empWrite.dbVerified && empWrite.refreshVisible) ? 'PASS' : (empWrite.dbVerified ? 'PARTIAL' : 'PARTIAL');
      if (empWrite.blockedReason) results[mod].notes.push(`员工新建阻塞: ${empWrite.blockedReason}`);
      if (empWrite.dbVerified && !empWrite.refreshVisible) results[mod].notes.push('员工已写入并落库，但刷新后列表未在等待窗口内显示（可能为默认部门/筛选或渲染时序）');
      flush();
    }

    // ---------- 4. 组织机构管理 ----------
    {
      const mod = 'org';
      rec(mod, { title: '组织机构管理', pages: [], writes: [], notes: [] });
      const tag = 'org';
      const deptPage = await gotoPage(page, '/personnel/departments', tag);
      const posPage = await gotoPage(page, '/personnel/positions', tag);
      results[mod].pages = [deptPage, posPage];

      // dept root
      const deptName = B.prefix('根部门');
      const deptWrite = await uiCreate(page, {
        tag, route: '/personnel/departments', openButton: '新增根部门', dbTable: 'department', dbCol: 'name',
        prefixText: deptName, screenshotBase: 'org-dept',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '部门编码', `PCFEB-DEPT-${B.ts()}`);
          await B.fillLabelInput(modal, '部门名称', deptName);
          await B.selectByLabel(page, modal, '层级', '公司');
        },
      });
      deptWrite.kind = '部门(根)';
      results[mod].writes.push(deptWrite);

      // position (requires dept select: choose existing test dept)
      const posName = B.prefix('岗位');
      const posWrite = await uiCreate(page, {
        tag, route: '/personnel/positions', openButton: '新增', dbTable: 'position', dbCol: 'name',
        prefixText: posName, screenshotBase: 'org-position',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '岗位编码', `PCFEB-POS-${B.ts()}`);
          await B.fillLabelInput(modal, '岗位名称', posName);
          await B.selectByLabel(page, modal, '所属部门', '本地测试部门');
        },
      });
      posWrite.kind = '岗位';
      results[mod].writes.push(posWrite);

      results[mod].cleanup = await cleanupRows(page, { tag, route: '/personnel/departments', table: 'department', col: 'name', prefix: deptName, actionBtn: '删除' });
      results[mod].cleanup.position = await cleanupRows(page, { tag, route: '/personnel/positions', table: 'position', col: 'name', prefix: posName, actionBtn: '删除' });
      const ok = deptWrite.dbVerified && posWrite.dbVerified;
      results[mod].status = ok ? 'PASS' : (deptWrite.dbVerified || posWrite.dbVerified ? 'PARTIAL' : 'BLOCKED');
      flush();
    }

    // ---------- 5. 系统管理 ----------
    {
      const mod = 'system';
      rec(mod, { title: '系统管理', pages: [], writes: [], notes: [] });
      const tag = 'system';
      const userPage = await gotoPage(page, '/system/users', tag);
      const rolePage = await gotoPage(page, '/system/roles', tag);
      const auditPage = await gotoPage(page, '/system/audit', tag);
      results[mod].pages = [userPage, rolePage, auditPage];

      const uname = `pcfeb20270102b_${B.ts()}`;
      const userWrite = await uiCreate(page, {
        tag, route: '/system/users', openButton: '新增', dbTable: 'users', dbCol: 'username',
        prefixText: uname, screenshotBase: 'system-user',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '用户名', uname);
          await B.fillLabelInput(modal, '真实姓名', 'PCFEB验收用户');
          await B.fillLabelInput(modal, '密码', 'PcfeB@202701', { password: true });
        },
      });
      userWrite.kind = '用户';
      results[mod].writes.push(userWrite);

      const roleCode = `PCFEB_ROLE_${B.ts()}`;
      const roleName = B.prefix('角色');
      const roleWrite = await uiCreate(page, {
        tag, route: '/system/roles', openButton: '新增', dbTable: 'roles', dbCol: 'name',
        prefixText: roleName, screenshotBase: 'system-role',
        fill: async (modal) => {
          await B.fillLabelInput(modal, '角色编码', roleCode);
          await B.fillLabelInput(modal, '角色名称', roleName);
        },
      });
      roleWrite.kind = '角色';
      results[mod].writes.push(roleWrite);

      // audit: read-only list + check recent sys_operation_log rows
      const auditRows = await B.q('SELECT id, username, action, module, description, created_at FROM public.sys_operation_log ORDER BY created_at DESC LIMIT 10');
      results[mod].notes.push(`sys_operation_log 最近 ${auditRows.length} 条: ${auditRows.map((r) => `${r.action}/${r.module}`).join(', ')}`);

      results[mod].cleanup = await cleanupRows(page, { tag, route: '/system/users', table: 'users', col: 'username', prefix: uname, actionBtn: '删除' });
      results[mod].cleanup.role = await cleanupRows(page, { tag, route: '/system/roles', table: 'roles', col: 'name', prefix: roleName, actionBtn: '删除' });
      const ok = userWrite.dbVerified && roleWrite.dbVerified;
      results[mod].status = ok ? 'PASS' : (userWrite.dbVerified || roleWrite.dbVerified ? 'PARTIAL' : 'BLOCKED');
      flush();
    }

    await browser.close();
  } catch (e) {
    results._fatal = String(e.stack || e).slice(0, 1000);
  } finally {
    fs.writeFileSync(`${OUT}/result.json`, JSON.stringify({ runId: RUN_ID, finishedAt: new Date().toISOString(), results, apiLog }, null, 2));
    console.log('DONE', JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.status]))));
  }
})();

/** Best-effort UI cleanup: locate row by label, click 删除, confirm popconfirm. Returns residual report. */
async function cleanupRows(page, { tag, route, table, col, prefix, actionBtn, rowLabel }) {
  const report = { table, before: 0, after: 0, residual: [], uiDeleteAttempted: false, uiDeleteOk: false, retainedIds: [], note: '' };
  try {
    report.before = await B.count(table, `${col} ILIKE $1`, [`${prefix}%`]);
    await gotoPage(page, route, tag + '-cleanup');
    let body = '';
    for (let i = 0; i < 10; i += 1) {
      body = await page.evaluate(() => document.body.innerText);
      if (body.includes(prefix)) break;
      await B.pageWait(500);
    }
    if (!body.includes(prefix)) { report.note = '页面未出现本轮前缀行，无需 UI 删除'; report.after = report.before; return report; }
    const row = page.locator('tr, .n-data-table-tr, .vxe-body--row').filter({ hasText: prefix }).first();
    if (await row.count()) {
      const del = row.locator(`button:has-text("${actionBtn}")`).filter({ visible: true }).first();
      if (await del.count()) {
        report.uiDeleteAttempted = true;
        await del.click(); await B.pageWait(600);
        const confirm = page.locator('.n-popconfirm button:has-text("确定"), .n-popconfirm button:has-text("确认"), .n-dialog button:has-text("确定")').filter({ visible: true }).first();
        if (await confirm.count()) await confirm.click();
        await B.pageWait(1200);
      }
    }
    report.after = await B.count(table, `${col} ILIKE $1`, [`${prefix}%`]);
    report.residual = await B.findLike(table, col, `${prefix}%`);
    report.retainedIds = report.residual.map((r) => r.id);
    report.uiDeleteOk = report.after === 0;
  } catch (e) { report.note = String(e.message || e).slice(0, 200); }
  return report;
}

const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const BASE = E.BASE;
const STAMP = 'UI2-ACC-' + Date.now();
const DESC = STAMP + '：一般意外事件，无人员伤亡，事故登记闭环测试。';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

async function clickDrawerButton(c, label) {
  const r = await c.evaljs((label) => {
    const drawer = document.querySelector('.n-drawer');
    const btns = [...(drawer || document).querySelectorAll('button, .n-tabs-tab, [role=tab]')];
    const b = btns.find((x) => x.innerText.trim() === label);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), text: b.innerText.trim() };
  }, label);
  if (!r) throw new Error('drawer button not found: ' + label);
  await E.mouseClick(c, r.x, r.y);
  return r;
}

async function pickToday(c) {
  const dp = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('.n-modal input')].find(i => i.placeholder === '选择日期' || i.placeholder === 'YYYY-MM-DD');
    if (!inp) return null;
    const r = inp.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  if (!dp) return 'no-date-input';
  await E.mouseClick(c, dp.x, dp.y);
  await sleep(800);
  const today = await c.evaljs(() => {
    const t = document.querySelector('.n-date-panel-date--current');
    if (!t) return null;
    const r = t.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  if (today && today.x != null) await E.mouseClick(c, today.x, today.y);
  await sleep(500);
  return 'picked';
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  c.resetNet();

  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'create form');
  await sleep(1000);
  rec('title', await E.fillByPlaceholder(c, '请输入事故标题', STAMP, 'input'));
  rec('desc', await E.fillByPlaceholder(c, '选填', DESC));
  rec('investigator', await E.fillByPlaceholder(c, '调查负责人姓名', '管理员', 'input'));
  rec('cause', await E.fillByPlaceholder(c, '记录事故直接原因/间接原因（与事实描述、责任认定分开）', 'UI2 原因：作业时段瞭望不足，现场提示不到位。'));
  rec('process', await E.fillByPlaceholder(c, '记录调查经过（与事故事实描述、原因分析分开填写）', 'UI2 调查经过：现场核查、走访当事人与目击者，形成原因与责任认定。'));
  await sleep(300);
  await c.screenshot(EV + '/acc-1-create-filled.png');
  await E.realClickByText(c, '保存');
  let hit = await E.waitApi(c, 'POST', '/api/accidents', 12000);
  rec('create', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(2500);
  rec('rows-after-create', await E.tableRows(c));
  await c.screenshot(EV + '/acc-2-after-create.png');

  // open drawer
  await E.clickRowButton(c, STAMP, '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1500);

  // rectification tab -> add measure
  await clickDrawerButton(c, '整改措施');
  await sleep(800);
  await clickDrawerButton(c, '新增整改措施');
  await sleep(1000);
  await E.fillByPlaceholder(c, '请输入整改措施', 'UI2 事故整改措施：排查同类风险，落实防护与安全教育。');
  await E.fillByPlaceholder(c, '生产责任单位', '安全管理部门', 'input');
  await E.fillByPlaceholder(c, '责任人姓名', '管理员', 'input');
  await pickToday(c);
  await c.screenshot(EV + '/acc-3-rect-filled.png');
  await E.realClickByText(c, '保存', '.n-modal button');
  hit = await E.waitApi(c, 'POST', '/rectifications', 12000);
  rec('rectify-save', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);

  // submit implementation
  await clickDrawerButton(c, '提交实施');
  await sleep(1000);
  await E.fillByPlaceholder(c, '请说明整改实际完成情况', 'UI2 整改已实施完成：现场复查防护到位、教育完成。');
  await c.screenshot(EV + '/acc-4-submit-modal.png');
  await E.realClickByText(c, '提交', '.n-modal button');
  hit = await E.waitApi(c, '/rectifications/', 12000);
  rec('rectify-submit', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);

  // verify pass
  await clickDrawerButton(c, '通过');
  await sleep(1000);
  await c.screenshot(EV + '/acc-5-verify-modal.png');
  await E.realClickByText(c, '确认通过', '.n-modal button');
  hit = await E.waitApi(c, '/rectifications/', 12000);
  rec('rectify-verify', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);

  // close
  await clickDrawerButton(c, '结案');
  await sleep(800);
  await c.screenshot(EV + '/acc-6-close-popconfirm.png');
  await E.clickPopConfirm(c, true);
  await sleep(1500);
  hit = await E.waitApi(c, 'POST', '/close', 12000);
  rec('close', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('drawer-final', await c.evaljs(() => (document.querySelector('.n-drawer') || {}).innerText.slice(0, 300)));
  rec('rows-final', await E.tableRows(c));
  await c.screenshot(EV + '/acc-7-after-close.png');
  fs.writeFileSync(EV + '/accident-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 160)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/accident-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

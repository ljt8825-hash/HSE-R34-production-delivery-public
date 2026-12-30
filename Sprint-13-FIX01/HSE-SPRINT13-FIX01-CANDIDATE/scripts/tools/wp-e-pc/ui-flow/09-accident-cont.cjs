const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const BASE = E.BASE;
const STAMP = 'UI2-ACC';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

async function clickDrawerButton(c, label) {
  const start = Date.now();
  let ready = false;
  while (Date.now() - start < 5000) {
    ready = await c.evaljs((L) => {
      const dr = document.querySelector('.n-drawer');
      return !!dr && [...dr.querySelectorAll('button, .n-tabs-tab, [role=tab]')].some(x => x.innerText.trim() === L);
    }, [label]);
    if (ready) break;
    await sleep(300);
  }
  if (!ready) throw new Error('drawer button not found: ' + label);
  const r = await c.evaljs((L) => {
    const dr = document.querySelector('.n-drawer');
    const btns = [...dr.querySelectorAll('button, .n-tabs-tab, [role=tab]')];
    const b = btns.find((x) => x.innerText.trim() === L);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [label]);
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
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  c.resetNet();
  await E.clickRowButton(c, STAMP, '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  const dump = await c.evaljs(() => [...document.querySelectorAll('.n-drawer')].map(d => ({ visible: d.offsetParent !== null, tabs: [...d.querySelectorAll('.n-tabs-tab')].map(x=>x.innerText.trim()), head: d.innerText.slice(0,60) })));
  rec('drawers', dump);

  await clickDrawerButton(c, '整改措施');
  await sleep(800);
  const add = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    const b = [...dr.querySelectorAll('button')].find(x => x.innerText.trim() === '新增整改措施');
    return b ? b.innerText.trim() : null;
  });
  rec('add-btn', add);
  if (add) {
    await clickDrawerButton(c, '新增整改措施');
    await sleep(1000);
    await E.fillByPlaceholder(c, '请输入整改措施', 'UI2 事故整改措施：排查同类风险，落实防护与安全教育。');
    await E.fillByPlaceholder(c, '生产责任单位', '安全管理部门', 'input');
    await E.fillByPlaceholder(c, '责任人姓名', '管理员', 'input');
    await pickToday(c);
    await c.screenshot(EV + '/acc-3-rect-filled.png');
    await E.realClickByText(c, '保存', '.n-modal button');
    let hit = await E.waitApi(c, 'POST', '/rectifications', 12000);
    rec('rectify-save', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
    await sleep(1500);
  }

  // Rectification row-level actions: submit/verify only when the row exposes them.
  const rowActs = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return [...dr.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean);
  });
  rec('row-btns-before-transition', rowActs);
  if (rowActs.includes('提交实施')) {
    await clickDrawerButton(c, '提交实施');
    await sleep(1000);
    await E.fillByPlaceholder(c, '请说明整改实际完成情况', 'UI2 整改已实施完成：现场复查防护到位、教育完成。');
    await c.screenshot(EV + '/acc-4-submit-modal.png');
    await E.realClickByText(c, '提交', '.n-modal button');
    let h = await E.waitApi(c, '/rectifications/', 12000);
    rec('rectify-submit', h ? { status: h.response.status, url: h.response.url } : 'NO-API');
    await sleep(1500);
  }
  const rowActs2 = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return [...dr.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean);
  });
  if (rowActs2.includes('通过')) {
    await clickDrawerButton(c, '通过');
    await sleep(1000);
    await c.screenshot(EV + '/acc-5-verify-modal.png');
    await E.realClickByText(c, '确认通过', '.n-modal button');
    let h = await E.waitApi(c, '/rectifications/', 12000);
    rec('rectify-verify', h ? { status: h.response.status, url: h.response.url } : 'NO-API');
    await sleep(1500);
  }

  // Status transition: reported -> investigating -> processing -> closed.
  async function clickHeader(label, apiSub) {
    const present = await c.evaljs((L) => {
      const dr = document.querySelector('.n-drawer');
      return !![...dr.querySelectorAll('button')].find(b => b.innerText.trim() === L);
    }, [label]);
    if (!present) { rec(label + '-present', false); return null; }
    await clickDrawerButton(c, label);
    await sleep(700);
    await c.screenshot(EV + '/acc-' + label + '-pop.png');
    await E.clickPopConfirm(c, true);
    await sleep(1500);
    const h = await E.waitApi(c, apiSub, 12000);
    rec(label, h ? { status: h.response.status, url: h.response.url } : 'NO-API');
    return h;
  }
  await clickHeader('开始调查', '/accidents');
  await clickHeader('开始处理', '/accidents');
  await clickHeader('结案', '/close');
  await sleep(1500);
  rec('drawer-final', await c.evaljs(() => (document.querySelector('.n-drawer') || {}).innerText.slice(0, 300)));
  rec('rows-final', await E.tableRows(c));
  await c.screenshot(EV + '/acc-7-after-close.png');
  fs.writeFileSync(EV + '/accident-cont-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 160)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/accident-cont-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

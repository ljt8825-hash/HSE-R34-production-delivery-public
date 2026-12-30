const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const BASE = E.BASE;
const STAMP = 'UI2-ACC';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

async function clickDrawerButton(c, label) {
  let ready = false; const start = Date.now();
  while (Date.now() - start < 5000) {
    ready = await c.evaljs((L) => {
      const dr = document.querySelector('.n-drawer');
      return !!dr && [...dr.querySelectorAll('button')].some(b => b.innerText.trim() === L);
    }, [label]);
    if (ready) break; await sleep(300);
  }
  if (!ready) throw new Error('not found: ' + label);
  const r = await c.evaljs((L) => {
    const dr = document.querySelector('.n-drawer');
    const b = [...dr.querySelectorAll('button')].find(x => x.innerText.trim() === L);
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [label]);
  await E.mouseClick(c, r.x, r.y);
}

// click a row-level button inside the rectification table whose row also contains otherLabel
async function clickRowAction(c, btnLabel, rowLabel) {
  const r = await c.evaljs(([B, R]) => {
    const rows = [...document.querySelectorAll('.n-drawer table tbody tr')];
    const tr = rows.find(t => t.innerText.includes(R) && [...t.querySelectorAll('button')].some(b => b.innerText.trim() === B));
    if (!tr) return null;
    const b = [...tr.querySelectorAll('button')].find(x => x.innerText.trim() === B);
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [btnLabel, rowLabel]);
  if (!r) throw new Error('row action not found: ' + btnLabel);
  await E.mouseClick(c, r.x, r.y);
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
  await clickDrawerButton(c, '整改措施');
  await sleep(800);

  // submit pending measure
  const hasSubmit = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return [...dr.querySelectorAll('button')].some(b => b.innerText.trim() === '提交实施');
  });
  rec('has-submit', hasSubmit);
  if (hasSubmit) {
    await clickRowAction(c, '提交实施', 'UI2 事故整改措施');
    await sleep(1000);
    await E.fillByPlaceholder(c, '请说明整改实际完成情况', 'UI2 整改已实施完成：现场复查防护到位、教育完成。');
    await c.screenshot(EV + '/acc-4-submit-modal.png');
    await E.realClickByText(c, '提交', '.n-modal button');
    const h = await E.waitApi(c, 'POST', '/rectifications/');
    rec('rectify-submit', h ? { status: h.response.status, url: h.response.url } : 'NO-API');
    await sleep(1500);
  }
  // verify submitted measure
  const hasPass = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return [...dr.querySelectorAll('button')].some(b => b.innerText.trim() === '通过');
  });
  rec('has-pass', hasPass);
  if (hasPass) {
    await clickRowAction(c, '通过', 'UI2 事故整改措施');
    await sleep(1000);
    await c.screenshot(EV + '/acc-5-verify-modal.png');
    await E.realClickByText(c, '确认通过', '.n-modal button');
    const h = await E.waitApi(c, 'POST', '/rectifications/');
    rec('rectify-verify', h ? { status: h.response.status, url: h.response.url } : 'NO-API');
    await sleep(1500);
  }

  // status transitions + close
  for (const [label, api] of [['开始调查', '/accidents'], ['开始处理', '/accidents'], ['结案', '/close']]) {
    const present = await c.evaljs((L) => {
      const dr = document.querySelector('.n-drawer');
      return !![...dr.querySelectorAll('button')].find(b => b.innerText.trim() === L);
    }, [label]);
    if (!present) { rec(label + '-present', false); continue; }
    await clickDrawerButton(c, label);
    await sleep(700);
    await E.clickPopConfirm(c, true);
    await sleep(1500);
    const h = await E.waitApi(c, '', api);
    rec(label, h ? { status: h.response.status, url: h.response.url } : 'NO-API');
  }
  await sleep(1500);
  rec('drawer-final', await c.evaljs(() => (document.querySelector('.n-drawer') || {}).innerText.slice(0, 300)));
  rec('rows-final', await E.tableRows(c));
  await c.screenshot(EV + '/acc-7-after-close.png');
  fs.writeFileSync(EV + '/accident-verify-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 160)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/accident-verify-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

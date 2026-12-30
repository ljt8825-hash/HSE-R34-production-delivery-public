const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const STAMP = 'UI2-ACC';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  c.resetNet();
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  await E.clickActionButton(c, STAMP, '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  rec('status-before', await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.match(/处理状态[\s\S]{0,20}/)?.[0]));
  const closeBtn = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    const b = [...dr.querySelectorAll('button')].find(x => x.innerText.trim() === '结案');
    if (!b) return { found: false, btns: [...dr.querySelectorAll('button')].map(x=>x.innerText.trim()) };
    const rr = b.getBoundingClientRect();
    return { found: true, x: Math.round(rr.left + rr.width/2), y: Math.round(rr.top + rr.height/2) };
  });
  if (!closeBtn.found) { rec('close-btn', closeBtn); throw new Error('no 结案 button'); }
  await E.mouseClick(c, closeBtn.x, closeBtn.y);
  await sleep(800);
  await c.screenshot(EV + '/acc-close-pop.png');
  await E.clickPopConfirm(c, true);
  const hit = await E.waitApi(c, 'POST', '/close', 12000);
  rec('close', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('drawer-final', await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.match(/处理状态[\s\S]{0,20}/)?.[0]));
  await c.screenshot(EV + '/acc-after-close.png');
  fs.writeFileSync(EV + '/accident-close-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 200)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/accident-close-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

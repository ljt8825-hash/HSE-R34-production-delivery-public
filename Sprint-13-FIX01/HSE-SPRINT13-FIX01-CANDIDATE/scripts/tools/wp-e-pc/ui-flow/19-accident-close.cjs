const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const STAMP = 'UI2-ACC';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

async function clickRowBtn(c, statusMarker, btnLabel, scopeSel) {
  const r = await c.evaljs((marker, label, sel) => {
    const scope = document.querySelector(sel) || document;
    const trs = [...scope.querySelectorAll('table tbody tr')];
    const tr = trs.find(t => t.innerText.includes(marker) && [...t.querySelectorAll('button')].some(b => b.innerText.trim() === label));
    if (!tr) return { found: false, rows: trs.map(t => t.innerText.replace(/\s+/g, ' ').slice(0, 40)) };
    const b = [...tr.querySelectorAll('button')].find(x => x.innerText.trim() === label);
    b.scrollIntoView({ block: 'center' });
    const rr = b.getBoundingClientRect();
    return { found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [statusMarker, btnLabel, scopeSel]);
  if (!r.found) throw new Error('row btn not found ' + statusMarker + '/' + btnLabel + ' ' + JSON.stringify(r.rows));
  await E.mouseClick(c, r.x, r.y);
  return r;
}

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
  await c.evaljs(() => { const dr = document.querySelector('.n-drawer'); const t=[...dr.querySelectorAll('.n-tabs-tab,[role=tab]')].find(x=>x.innerText.includes('整改措施')); t&&t.click(); });
  await sleep(1000);
  rec('rect-rows', await E.dumpRowButtons(c, '.n-drawer'));

  // verify submitted measure (待验证) -> 通过
  await clickRowBtn(c, '待验证', '通过', '.n-drawer');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'verify modal');
  await sleep(600);
  await c.screenshot(EV + '/acc-verify-modal.png');
  await E.realClickByText(c, '确认通过', '.n-modal button');
  let hit = await E.waitApi(c, 'POST', '/verify', 12000);
  rec('verify', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rect-after-verify', await E.dumpRowButtons(c, '.n-drawer'));

  // close
  await E.clickActionButton(c, STAMP, '结案', '.n-drawer').catch(() => null);
  const closeBtn = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    const b = [...dr.querySelectorAll('button')].find(x => x.innerText.trim() === '结案');
    if (!b) return null;
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  });
  if (closeBtn) {
    await E.mouseClick(c, closeBtn.x, closeBtn.y);
    await sleep(700);
    await c.screenshot(EV + '/acc-close-pop.png');
    await E.clickPopConfirm(c, true);
    hit = await E.waitApi(c, 'POST', '/close', 12000);
    rec('close', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
    await sleep(1500);
  } else {
    rec('close-btn', 'not-found');
  }
  rec('drawer-final', await c.evaljs(() => (document.querySelector('.n-drawer') || {}).innerText.match(/处理状态[\s\S]{0,20}/)?.[0]));
  await c.screenshot(EV + '/acc-after-close.png');
  fs.writeFileSync(EV + '/accident-close-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 200)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/accident-close-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

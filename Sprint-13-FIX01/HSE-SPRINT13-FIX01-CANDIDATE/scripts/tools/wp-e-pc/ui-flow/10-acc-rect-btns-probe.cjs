const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  await E.clickRowButton(c, 'UI2-ACC', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  await c.evaljs(() => { const dr = document.querySelector('.n-drawer'); const t=[...dr.querySelectorAll('.n-tabs-tab')].find(x=>x.innerText.includes('整改措施')); t && t.click(); });
  await sleep(1000);
  const d = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return { buttons: [...dr.querySelectorAll('button')].map(b=>({t:b.innerText.trim(), dis:b.disabled})), text: dr.innerText.slice(0,600) };
  });
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot(EV + '/probe-acc-rect-btns.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

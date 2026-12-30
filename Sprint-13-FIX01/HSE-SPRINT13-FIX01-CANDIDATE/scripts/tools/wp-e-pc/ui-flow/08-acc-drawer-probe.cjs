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
  await sleep(1500);
  const d = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return {
      tabs: [...dr.querySelectorAll('.n-tabs-tab, [role=tab]')].map(x => x.innerText.trim()),
      buttons: [...dr.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean),
      text: dr.innerText.slice(0, 500),
    };
  });
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot(EV + '/probe-acc-drawer.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  const info = await c.evaljs(() => [...document.querySelectorAll('table tbody tr')].map((r, i) => ({
    i, n: r.querySelectorAll('td').length, first: (r.querySelector('td')||{}).innerText?.trim().slice(0,12), hasBtn: !!r.querySelector('button'), text: r.innerText.slice(0,30)
  })));
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => document.body.innerText.includes('三违') || [...document.querySelectorAll('table tbody tr')].length > 0, 15000, 'page');
  await sleep(2000);
  const d = await c.evaljs(() => ({
    body: document.body.innerText.slice(0, 300),
    btns: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean),
  }));
  console.log(JSON.stringify(d, null, 2));
  console.log('ROWS', JSON.stringify(await E.tableRows(c), null, 2));
  await c.screenshot(EV + '/ui/40-violation-list.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

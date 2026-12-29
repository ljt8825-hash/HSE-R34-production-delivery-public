const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 0, 15000, 'list');
  await sleep(1200);
  const rows = await E.tableRows(c);
  console.log('ROWS', JSON.stringify(rows, null, 2));
  console.log('BTNS', JSON.stringify(await E.rowButtons(c), null, 2));
  await c.screenshot(EV + '/ui/43b-viol-list.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

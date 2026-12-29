const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 0, 15000, 'rows');
  await sleep(1500);
  console.log('ROWS', JSON.stringify(await E.tableRows(c), null, 2));
  console.log('BTNS', JSON.stringify(await E.rowButtons(c), null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

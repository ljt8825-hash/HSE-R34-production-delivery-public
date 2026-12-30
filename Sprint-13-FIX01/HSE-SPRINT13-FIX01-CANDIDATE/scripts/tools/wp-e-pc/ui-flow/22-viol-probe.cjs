const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  console.log('ROWS', JSON.stringify(await E.dumpRowButtons(c), null, 2));
  await c.screenshot(EV + '/probe-viol-list.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

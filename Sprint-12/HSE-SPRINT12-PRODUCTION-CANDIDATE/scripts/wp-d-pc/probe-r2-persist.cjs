const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1500);
  const rows = await c.evaljs(() => [...document.querySelectorAll('table tbody tr')]
    .filter(tr => !tr.querySelector('button'))
    .map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText.trim())));
  console.log(JSON.stringify(rows, null, 2));
  await c.screenshot(EV + '/ui/r2-persist-violations.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

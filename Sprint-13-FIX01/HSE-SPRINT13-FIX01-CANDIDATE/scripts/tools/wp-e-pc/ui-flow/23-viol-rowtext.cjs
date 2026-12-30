const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  const dump = await c.evaljs(() => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    const main = trs.filter(t => t.querySelectorAll('button').length === 0);
    return main.map(t => t.innerText.replace(/\s+/g, ' ').slice(0, 80));
  });
  console.log(JSON.stringify(dump, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

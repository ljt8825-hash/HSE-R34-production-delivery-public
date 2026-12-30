const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  const before = await E.dumpRowButtons(c);
  // F5 refresh
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows-after-refresh');
  await sleep(1200);
  const after = await E.dumpRowButtons(c);
  const bodyViol = await c.evaljs(() => document.body.innerText);
  await c.screenshot(EV + '/viol-after-refresh.png');

  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => document.body.innerText.includes('已结案') || document.body.innerText.includes('事故'), 15000, 'accidents');
  await sleep(1200);
  const accBody = await c.evaljs(() => document.body.innerText);
  await c.screenshot(EV + '/acc-final-after-refresh.png');

  const out = { violation: { before, after, hasClosed: bodyViol.includes('已关闭') }, accident: { hasClosed: accBody.includes('已结案') } };
  fs.writeFileSync(EV + '/persist-result.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  const r = await E.ensureLogin(c, 'admin', 'admin123');
  await sleep(1500);
  console.log('AFTER LOGIN', JSON.stringify(r));
  console.log('BODY', await c.evaljs(() => document.body.innerText.slice(0, 120)));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

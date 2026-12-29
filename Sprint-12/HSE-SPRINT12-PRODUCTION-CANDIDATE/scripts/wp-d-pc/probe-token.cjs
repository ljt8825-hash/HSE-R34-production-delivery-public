const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await sleep(1500);
  const res = await c.evaljs(() => {
    const out = {};
    for (const k of Object.keys(localStorage)) out[k] = localStorage.getItem(k).slice(0, 200);
    return out;
  });
  console.log(JSON.stringify(res, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

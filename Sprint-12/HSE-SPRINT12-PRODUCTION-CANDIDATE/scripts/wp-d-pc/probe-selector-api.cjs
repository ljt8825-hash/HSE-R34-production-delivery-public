const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await sleep(1500);
  const res = await c.evaljs(async () => {
    let token = '';
    for (const k of Object.keys(localStorage)) {
      if (k.includes('core-access')) { try { token = JSON.parse(localStorage.getItem(k)).accessToken || ''; } catch {} }
    }
    const keys = Object.keys(localStorage);
    const r = await fetch('/api/hse/employee/employees/selector?limit=30', { headers: { Authorization: 'Bearer ' + token } });
    let body = await r.text();
    return { status: r.status, keys, body: body.slice(0, 600) };
  });
  console.log(JSON.stringify(res, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

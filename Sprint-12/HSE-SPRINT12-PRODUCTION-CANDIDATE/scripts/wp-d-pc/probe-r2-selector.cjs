const { connect } = require('./cdp.cjs');
const { EV, sleep } = require('./flow.cjs');

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await sleep(2000);
  const out = await c.evaljs(async () => {
    const ls = Object.fromEntries(Object.entries(localStorage));
    const accessKey = Object.keys(ls).find(k => k.endsWith('core-access'));
    let token = null;
    try { token = accessKey ? JSON.parse(ls[accessKey])?.accessToken || JSON.parse(ls[accessKey])?.token : null; } catch { token = ls[accessKey]; }
    const r = await fetch('/api/hse/employee/employees/selector?keyword=&limit=30', { headers: { Authorization: 'Bearer ' + token } });
    const j = await r.json();
    return { status: r.status, tokenHead: token ? token.slice(0, 12) : null, data: j.data || j };
  });
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

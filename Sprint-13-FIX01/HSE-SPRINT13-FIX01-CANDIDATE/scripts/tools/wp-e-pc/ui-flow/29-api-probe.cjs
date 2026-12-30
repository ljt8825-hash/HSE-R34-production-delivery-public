const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  const out = await c.evaljs(async () => {
    const keys = Object.keys(localStorage);
    let token = '';
    for (const k of keys) { if (/token/i.test(k)) token = localStorage.getItem(k) || ''; }
    const r = await fetch('/api/hse/employee/employees/selector?keyword=Sprint10&limit=30', { headers: { Authorization: 'Bearer ' + token } });
    const t = await r.text();
    return { keys, status: r.status, body: t.slice(0, 600) };
  });
  console.log(JSON.stringify(out));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

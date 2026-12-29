const { connect } = require('./cdp.cjs');
const { EV, sleep } = require('./flow.cjs');

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await sleep(2000);
  const out = await c.evaljs(async () => {
    const ls = Object.fromEntries(Object.entries(localStorage));
    const ak = Object.keys(ls).find(k => k.endsWith('core-access'));
    let token = null; try { token = JSON.parse(ls[ak]).accessToken || JSON.parse(ls[ak]).token; } catch { token = ls[ak]; }
    const r = await fetch('/api/violations?page=1&limit=20', { headers: { Authorization: 'Bearer ' + token } });
    const j = await r.json();
    const src = Array.isArray(j.data) ? j.data : (j.data && (j.data.records || j.data.list)) || j.records || j.list || [];
    const rows = src.map(x => ({ id: x.id, status: x.status, reviewResult: x.review_result, handler: x.handler_name, violator: x.violator_name, inspector: x.inspector_name }));
    return { status: r.status, keys: Object.keys(j), dataKeys: j.data && typeof j.data === 'object' ? Object.keys(j.data) : null, rows };
  });
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

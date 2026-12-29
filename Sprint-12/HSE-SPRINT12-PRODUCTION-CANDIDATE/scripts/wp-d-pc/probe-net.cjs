const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await sleep(3500);
  const api = c.net.responses.filter((r) => r.url.includes('/api/')).map((r) => ({ u: r.url, s: r.status }));
  console.log(JSON.stringify(api, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

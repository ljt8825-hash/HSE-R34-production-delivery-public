const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await sleep(3000);
  const info = await c.evaljs(async () => {
    const r = await fetch('/api/user/info', { headers: { 'Content-Type': 'application/json' } });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, url: location.href, body: document.body.innerText.slice(0, 120), data: j };
  });
  console.log(JSON.stringify(info, null, 2).slice(0, 2500));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

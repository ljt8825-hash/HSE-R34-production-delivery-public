const { connect } = require('./cdp.cjs');
const fs = require('fs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const pages = [
  { name: 'hazards', url: '/hazards/list', marker: 'WP-D 闭环测试隐患' },
  { name: 'accidents', url: '/accidents', marker: 'WP-D 事故登记' },
  { name: 'violations', url: '/site/violation/records', marker: 'WP-D 三违闭环' },
];

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  const out = {};
  for (const p of pages) {
    await c.navigate('http://127.0.0.1:5190' + p.url);
    await waitFor(c, () => document.body.innerText.length > 50, 12000, p.name);
    await sleep(2500);
    // hard reload
    await c.navigate('http://127.0.0.1:5190' + p.url);
    await waitFor(c, () => document.body.innerText.length > 80, 12000, p.name + '-reload');
    await sleep(2500);
    const body = await c.evaljs(() => document.body.innerText);
    out[p.name] = { afterReload: body.includes(p.marker), marker: p.marker, snippet: body.slice(0, 160) };
    await c.screenshot(EV + '/ui/60-persist-' + p.name + '.png');
  }
  fs.writeFileSync(EV + '/persist-refresh.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await E.realClickByText(c, '新增');
  await sleep(1200);
  const d = await c.evaljs(() => ({
    modals: [...document.querySelectorAll('.n-modal, .n-card, .n-drawer')].map(m => m.innerText.slice(0, 400)).filter(Boolean),
    inputs: [...document.querySelectorAll('input[placeholder],textarea[placeholder]')].map(i => i.placeholder),
    selects: [...document.querySelectorAll('.n-base-select')].map(s => s.innerText.trim()).slice(0, 10),
    btns: [...document.querySelectorAll('.n-modal button, .n-drawer button, .n-card button')].map(b => b.innerText.trim()).filter(Boolean),
  }));
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot(EV + '/ui/41-violation-form.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

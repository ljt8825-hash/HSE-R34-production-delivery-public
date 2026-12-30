const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'modal');
  await sleep(1200);
  const r = await c.evaljs((p) => ({ p, nInput: document.querySelectorAll('input').length, nArea: document.querySelectorAll('textarea').length, phs: [...document.querySelectorAll('input,textarea')].map(i=>JSON.stringify(i.placeholder)) }), ['选填']);
  console.log(JSON.stringify(r, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

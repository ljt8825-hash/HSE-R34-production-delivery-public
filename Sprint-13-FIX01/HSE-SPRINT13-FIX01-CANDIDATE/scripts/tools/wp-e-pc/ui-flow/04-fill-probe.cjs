const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'modal');
  await sleep(1200);
  for (const [ph, val, kind] of [['选填','loc1','input'],['YYYY-MM-DD','2026-12-30','input'],['请输入隐患描述','desc1','auto'],['请输入整改措施','meas1','auto']]) {
    const r = await E.fillByPlaceholder(c, ph, val, kind);
    console.log('FILL', ph, '=>', r);
  }
  const vals = await c.evaljs(() => [...document.querySelectorAll('input,textarea')].map(i => ({ ph: i.placeholder, v: i.value })));
  console.log(JSON.stringify(vals, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

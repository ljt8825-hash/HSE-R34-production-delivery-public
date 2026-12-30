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
  const dump = await c.evaljs(() => {
    const modal = document.querySelector('.n-modal');
    const inputs = [...modal.querySelectorAll('input,textarea')].map(i => ({ tag: i.tagName, type: i.type, ph: i.placeholder, val: i.value, cls: i.className.slice(0, 40) }));
    const items = [...modal.querySelectorAll('.n-form-item')].map(f => ({ label: (f.querySelector('.n-form-item-label')||{}).innerText, phs: [...f.querySelectorAll('input,textarea')].map(i=>i.placeholder) }));
    return { inputs, items };
  });
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot(EV + '/probe-modal.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

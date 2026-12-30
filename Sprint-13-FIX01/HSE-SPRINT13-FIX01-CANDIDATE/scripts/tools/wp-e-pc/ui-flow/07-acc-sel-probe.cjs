const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1200);
  const sel = await c.evaljs(() => [...document.querySelectorAll('.n-modal .n-form-item, .n-drawer .n-form-item')].map(f => {
    const lab = (f.querySelector('.n-form-item-label')||{}).innerText || '';
    const sel = f.querySelector('.n-base-select, .n-select');
    return { label: lab.trim(), selected: sel ? sel.innerText.trim().slice(0,30) : null };
  }).filter(x => x.selected));
  console.log('SELECTS', JSON.stringify(sel, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

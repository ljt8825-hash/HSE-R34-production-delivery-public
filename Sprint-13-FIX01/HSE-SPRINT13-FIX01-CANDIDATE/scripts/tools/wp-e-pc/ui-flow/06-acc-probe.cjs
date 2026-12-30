const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'acc list');
  await sleep(1500);
  console.log('ROWS', JSON.stringify(await E.tableRows(c)));
  console.log('ROWBTNS', JSON.stringify(await E.rowButtons(c)));
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1200);
  const form = await c.evaljs(() => {
    const root = document.querySelector('.n-modal, .n-drawer') || document;
    return {
      inputs: [...root.querySelectorAll('input,textarea')].map(i => ({ tag: i.tagName, ph: i.placeholder, val: i.value })),
      labels: [...root.querySelectorAll('.n-form-item-label')].map(x => x.innerText.trim()),
      buttons: [...root.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean),
    };
  });
  console.log('FORM', JSON.stringify(form, null, 2));
  await c.screenshot(EV + '/probe-acc-form.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

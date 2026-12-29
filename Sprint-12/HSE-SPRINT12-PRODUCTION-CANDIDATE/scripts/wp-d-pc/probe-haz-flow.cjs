const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/overview/safety-overview');
  await sleep(1500);
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  console.log('modal before:', await c.evaljs(() => !!document.querySelector('.n-modal')));
  const r = await E.realClickByText(c, '新增');
  console.log('clicked', r);
  await sleep(1200);
  console.log('modal after:', await c.evaljs(() => !!document.querySelector('.n-modal')));
  const d = await c.evaljs(() => ({
    items: [...document.querySelectorAll('.n-modal .n-form-item')].map((x) => x.innerText.trim().slice(0, 16)),
    inputs: [...document.querySelectorAll('.n-modal input,.n-modal textarea')].map((i) => i.placeholder),
  }));
  console.log(JSON.stringify(d, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

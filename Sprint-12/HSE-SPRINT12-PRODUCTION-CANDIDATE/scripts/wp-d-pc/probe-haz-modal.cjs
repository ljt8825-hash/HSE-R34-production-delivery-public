const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  const r = await E.realClickByText(c, '新增');
  console.log('clicked', r);
  await sleep(1200);
  const d = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    return {
      hasModal: !!m,
      items: [...document.querySelectorAll('.n-modal .n-form-item')].map((x) => x.innerText.trim().slice(0, 20)),
      inputs: [...document.querySelectorAll('.n-modal input, .n-modal textarea')].map((i) => ({ tag: i.tagName, ph: i.placeholder })),
      body: m ? m.innerText.slice(0, 200) : '',
    };
  });
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/11-hazard-create-dialog.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1000);
  const d = await c.evaljs(() => {
    const m = document.querySelector('.n-modal, .n-drawer');
    return {
      has: !!m,
      labels: [...document.querySelectorAll('.n-modal label, .n-drawer label')].map((l) => l.innerText.trim()).filter(Boolean),
      inputs: [...document.querySelectorAll('.n-modal input, .n-drawer input, .n-modal textarea, .n-drawer textarea')].map((i) => ({ tag: i.tagName, ph: i.placeholder })),
      btns: [...document.querySelectorAll('.n-modal button, .n-drawer button')].map((b) => b.innerText.trim()).filter(Boolean),
      text: m ? m.innerText.slice(0, 500) : '',
    };
  });
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/31-accident-create.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

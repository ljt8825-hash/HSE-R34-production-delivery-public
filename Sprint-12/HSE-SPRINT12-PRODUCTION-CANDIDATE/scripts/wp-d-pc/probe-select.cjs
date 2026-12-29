const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'modal');
  await sleep(800);
  console.log('sel type:', await E.selectOption(c, '隐患类型', '设施设备'));
  await sleep(500);
  console.log('modal still:', await c.evaljs(() => !!document.querySelector('.n-modal')));
  console.log('opts dom:', await c.evaljs(() => [...document.querySelectorAll('.n-base-select-option')].map((o) => o.innerText.trim())));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/debug-select.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

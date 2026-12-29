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
  console.log('t1:', await E.selectOption(c, '隐患类型', '设施设备'));
  console.log('t2:', await E.selectOption(c, '风险等级', '三级'));
  await sleep(400);
  const dump = await c.evaljs(() => ({
    modal: !!document.querySelector('.n-modal'),
    inputs: [...document.querySelectorAll('.n-modal input, .n-modal textarea')].map((i) => ({ tag: i.tagName, ph: i.placeholder, val: i.value })),
  }));
  console.log(JSON.stringify(dump, null, 2));
  console.log('fill loc:', await E.fillByPlaceholder(c, '选填', 'WP-D 点位'));
  console.log('fill date:', await E.fillByPlaceholder(c, 'YYYY-MM-DD', '2026-12-29'));
  console.log('fill desc:', await E.fillByPlaceholder(c, '请输入隐患描述', '测试描述'));
  console.log('fill meas:', await E.fillByPlaceholder(c, '请输入整改措施', '测试措施'));
  const after = await c.evaljs(() => [...document.querySelectorAll('.n-modal input, .n-modal textarea')].map((i) => i.placeholder + '=' + i.value));
  console.log('AFTER', JSON.stringify(after, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/debug-fill.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

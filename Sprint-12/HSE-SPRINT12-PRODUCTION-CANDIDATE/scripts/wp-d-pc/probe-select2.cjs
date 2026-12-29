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
  const opened = await c.evaljs(() => {
    const it = [...document.querySelectorAll('.n-modal .n-form-item')].find((x) => x.innerText.includes('隐患类型'));
    const sel = it.querySelector('.n-select, .n-base-select');
    sel.click();
    return 'clicked';
  });
  await sleep(800);
  const dump = await c.evaljs(() => {
    const menus = [...document.querySelectorAll('[class*=select-option], [class*=option], [class*=select-menu], [class=base-select]')].map((e) => ({ cls: e.className, text: e.innerText.trim().slice(0, 20) }));
    return { menus: menus.slice(0, 30), bodyTail: document.body.innerText.slice(-300) };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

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
  const info = await c.evaljs(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '保存');
    const r = b.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { rect: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }, topCls: top && top.className, topTag: top && top.tagName, btnCls: b.className, disabled: b.disabled };
  });
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { sleep, waitFor, clickButton } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await clickButton(c, '新增');
  await sleep(2500);
  const dump = await c.evaljs(() => {
    const overlays = [...document.querySelectorAll('[role=dialog],.n-modal,.n-drawer,.vben-modal,[class*=modal],[class*=drawer]')].map((o) => ({ cls: String(o.className).slice(0, 50), visible: o.offsetParent !== null, text: o.innerText.slice(0, 40) }));
    return {
      url: location.href,
      bodyText: document.body.innerText.slice(0, 300),
      inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, ph: i.placeholder, vis: i.offsetParent !== null })),
      overlays,
    };
  });
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/11-hazard-create.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

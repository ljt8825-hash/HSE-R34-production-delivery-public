const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  await E.clickRowButton(c, 'WP-D 事故登记', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer, .n-modal'), 5000, 'drawer');
  await sleep(1500);
  const d = await c.evaljs(() => {
    const drawer = document.querySelector('.n-drawer, .n-modal');
    const tabs = [...document.querySelectorAll('.n-tabs-tab, [class*=tabs-tab]')].map((t) => t.innerText.trim());
    const fileInputs = [...document.querySelectorAll('input[type=file]')].map((i) => ({ accept: i.accept, name: i.name, vis: i.offsetParent !== null }));
    const uploadBtns = [...document.querySelectorAll('button, [class*=upload]')].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 20);
    return { tabs, fileInputs, uploadBtns, text: drawer ? drawer.innerText.slice(0, 400) : '' };
  });
  console.log(JSON.stringify(d, null, 2));
  await c.screenshot(EV + '/ui/34-accident-detail.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

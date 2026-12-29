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
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1500);
  // click 整改措施 tab
  await E.realClickByText(c, '整改措施', '.n-drawer .n-tabs-tab, .n-drawer [role=tab]');
  await sleep(800);
  const tabs = await c.evaljs(() => [...document.querySelectorAll('.n-drawer button, .n-drawer .n-tabs-tab')].map(b => b.innerText.trim()).filter(Boolean));
  console.log('TABS/BTNS', JSON.stringify(tabs));
  await c.screenshot(EV + '/ui/50-acc-rect-tab.png');
  // click 新增整改措施
  await E.realClickByText(c, '新增整改措施');
  await sleep(1000);
  const d = await c.evaljs(() => ({
    inputs: [...document.querySelectorAll('.n-modal input, .n-modal textarea')].map(i => ({ ph: i.placeholder, type: i.type })),
    datepickers: [...document.querySelectorAll('.n-modal .n-date-picker, .n-modal .n-base-selection')].length,
    btns: [...document.querySelectorAll('.n-modal button')].map(b => b.innerText.trim()).filter(Boolean),
  }));
  console.log('MODAL', JSON.stringify(d, null, 2));
  await c.screenshot(EV + '/ui/51-acc-rect-modal.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

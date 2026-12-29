const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  const rows = await E.tableRows(c);
  console.log('ROWS', JSON.stringify(rows, null, 2));
  await E.clickRowButton(c, 'WP-D 事故登记', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1500);
  const info = await c.evaljs(() => {
    const d = document.querySelector('.n-drawer');
    const tabs = [...d.querySelectorAll('.n-tabs-tab, [role=tab]')].map(t => t.innerText.trim());
    const btns = [...d.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean);
    return { tabs, btns, text: d.innerText.slice(0, 700) };
  });
  console.log('DRAWER', JSON.stringify(info, null, 2));
  await c.screenshot(EV + '/ui/r2-acc-drawer.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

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
  await E.realClickByText(c, '整改措施', '.n-drawer .n-tabs-tab');
  await sleep(800);
  await E.realClickByText(c, '新增整改措施');
  await sleep(1000);
  const rect = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('.n-modal input')].find(i => i.placeholder === '选择日期');
    const r = inp.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
  });
  await E.mouseClick(c, rect.x, rect.y);
  await sleep(900);
  const panel = await c.evaljs(() => {
    const p = document.querySelector('.n-date-panel, .n-date-panel-month, .n-date-panel-date');
    if (!p) return 'no-panel';
    const dates = [...p.querySelectorAll('.n-date-panel-date, .n-date-panel-month')].slice(0, 40).map(d => d.innerText.trim());
    return { cls: p.className, dates, today: (p.querySelector('.n-date-panel-date--current')||{}).innerText };
  });
  console.log('PANEL', JSON.stringify(panel, null, 2));
  await c.screenshot(EV + '/ui/52-datepicker-panel.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

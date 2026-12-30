const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  await E.clickActionButton(c, 'Sprint10 Admin', '整改');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'modal');
  await sleep(800);
  await E.selectOption(c, '处理人员', 'Sprint10 Manager', 'Sprint10');
  await sleep(1000);
  const dump = await c.evaljs(() => {
    const menus = [...document.querySelectorAll('.n-base-select-menu, .n-base-select-option')];
    return menus.map(m => ({ cls: m.className.slice(0, 60), text: m.innerText.slice(0, 120), vis: m.offsetParent !== null }));
  });
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot(EV + '/probe-handler-menu.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

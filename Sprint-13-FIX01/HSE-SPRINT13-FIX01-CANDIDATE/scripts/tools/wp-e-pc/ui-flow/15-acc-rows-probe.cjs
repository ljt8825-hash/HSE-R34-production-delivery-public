const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  console.log('LIST ROWS', JSON.stringify(await E.dumpRowButtons(c)));
  await E.clickActionButton(c, 'UI2-ACC', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  const tab = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    const t = [...dr.querySelectorAll('.n-tabs-tab, [role=tab]')].find(x => x.innerText.includes('整改措施'));
    if (!t) return null;
    t.click(); return true;
  });
  await sleep(1000);
  console.log('RECT ROWS', JSON.stringify(await E.dumpRowButtons(c, '.n-drawer'), null, 2));
  const info = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    return { btns: [...dr.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean), status: dr.innerText.match(/处理状态[\s\S]{0,20}/)?.[0] };
  });
  console.log('DRAWER', JSON.stringify(info, null, 2));
  await c.screenshot(EV + '/probe-acc-rows.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

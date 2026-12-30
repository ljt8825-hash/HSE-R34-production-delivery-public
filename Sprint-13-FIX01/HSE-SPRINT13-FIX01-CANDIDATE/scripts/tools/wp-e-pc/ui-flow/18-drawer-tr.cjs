const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  await E.clickActionButton(c, 'UI2-ACC', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  await c.evaljs(() => { const dr = document.querySelector('.n-drawer'); const t=[...dr.querySelectorAll('.n-tabs-tab,[role=tab]')].find(x=>x.innerText.includes('整改措施')); t&&t.click(); });
  await sleep(1000);
  const dump = await c.evaljs(() => {
    const dr = document.querySelector('.n-drawer');
    const tables = [...dr.querySelectorAll('table')].map((tb, ti) => ({
      ti, trs: [...tb.querySelectorAll('tbody tr')].map((tr, i) => ({ i, cells: tr.querySelectorAll('td').length, btns: [...tr.querySelectorAll('button')].map(b=>b.innerText.trim()), txt: tr.innerText.replace(/\s+/g,' ').slice(0,60) })),
    }));
    return tables;
  });
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot(EV + '/probe-drawer-tr.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

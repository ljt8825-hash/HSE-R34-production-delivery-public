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
  await c.evaljs(() => { const dr = document.querySelector('.n-drawer'); const b=[...dr.querySelectorAll('button')].find(x=>x.innerText.trim()==='结案'); b&&b.click(); });
  await sleep(800);
  const pop = await c.evaljs(() => {
    const pops = [...document.querySelectorAll('.n-popconfirm')];
    return pops.map(p => ({ visible: p.offsetParent !== null, btns: [...p.querySelectorAll('button')].map(b => ({ t: b.innerText.trim(), cls: b.className.slice(0,30) })), text: p.innerText.slice(0, 40) }));
  });
  console.log(JSON.stringify(pop, null, 2));
  await c.screenshot(EV + '/probe-close-pop.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

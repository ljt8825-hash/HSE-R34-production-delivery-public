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
  // open handler select
  await c.evaljs(() => { const it=[...document.querySelectorAll('.n-modal .n-form-item')].find(x=>x.innerText.includes('处理人员')); const s=it&&it.querySelector('.n-select'); s&&s.click(); });
  await sleep(900);
  const opts = await c.evaljs(() => [...document.querySelectorAll('.n-base-select-option')].map(o=>o.innerText.trim()));
  console.log('OPTIONS', JSON.stringify(opts));
  await c.screenshot(EV + '/probe-viol-rect-modal.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

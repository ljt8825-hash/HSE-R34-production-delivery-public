const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  const dump = await c.evaljs(() => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    return trs.map((tr, i) => ({
      i,
      hasBtn: !!tr.querySelector('button'),
      cells: [...tr.querySelectorAll('td')].map(td => td.innerText.trim().slice(0, 20)),
      btns: [...tr.querySelectorAll('button')].map(b => b.innerText.trim()),
    }));
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

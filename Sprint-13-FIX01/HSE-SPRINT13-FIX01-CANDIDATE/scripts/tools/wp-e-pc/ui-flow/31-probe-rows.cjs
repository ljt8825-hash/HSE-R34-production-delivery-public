const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  const dump = await c.evaljs(() => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    const main = trs.filter(t => t.querySelectorAll('button').length === 0);
    const acts = trs.filter(t => t.querySelectorAll('button').length > 0);
    return {
      nMain: main.length, nActs: acts.length,
      mains: main.map((t,i)=>({i, text: t.innerText.replace(/\s+/g,' ').slice(0,100), title: t.getAttribute('title')||''})),
      acts: acts.map((t,i)=>({i, btns:[...t.querySelectorAll('button')].map(b=>b.innerText.trim())}))
    };
  });
  console.log(JSON.stringify(dump, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

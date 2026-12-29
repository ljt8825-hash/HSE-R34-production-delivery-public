const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 0, 15000, 'rows');
  await sleep(1500);
  const dump = await c.evaljs(() => [...document.querySelectorAll('table tbody tr')].map((tr, i) => ({
    i, cells: tr.querySelectorAll('td').length, btns: [...tr.querySelectorAll('button')].map((b) => b.innerText.trim()), txt: tr.innerText.slice(0, 30),
  })));
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 0 || document.body.innerText.includes('事故'), 15000, 'acc page');
  await sleep(2000);
  const body = await c.evaljs(() => ({ body: document.body.innerText.slice(0, 300), btns: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean) }));
  console.log('BODY', JSON.stringify(body, null, 2));
  console.log('ROWS', JSON.stringify(await E.tableRows(c), null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/30-accident-list.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

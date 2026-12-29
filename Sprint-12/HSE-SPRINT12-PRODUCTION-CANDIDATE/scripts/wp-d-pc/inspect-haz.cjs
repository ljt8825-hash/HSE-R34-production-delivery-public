const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => document.body.innerText.length > 50, 15000, 'page body');
  await sleep(2500);
  const dump = await c.evaljs(() => ({
    url: location.href,
    bodyText: document.body.innerText.slice(0, 400),
    buttons: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean),
    tableRows: document.querySelectorAll('table tbody tr').length,
    dialogs: [...document.querySelectorAll('[role=dialog],.n-modal')].map((d) => d.innerText.slice(0, 60)),
  }));
  console.log(JSON.stringify(dump, null, 2));
  console.log('NET', JSON.stringify(c.net.responses.filter((r) => r.url.includes('/api')).map((r) => ({ u: r.url, s: r.status })), null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/10-hazard-list.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

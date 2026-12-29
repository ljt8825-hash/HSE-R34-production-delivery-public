const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const SAMPLE = 'F:/hse-sprint12/evidence/wp-d-pc/upload-sample.pdf';
const ROW = 'WP-D 事故登记';

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  c.net.requests = []; c.net.responses = [];

  await E.clickRowButton(c, ROW, '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer, .n-modal'), 5000, 'drawer');
  await sleep(1500);

  console.log('UPLOAD', await E.uploadFile(c, SAMPLE));
  const hit = await E.waitApi(c, 'POST', '/attachments', 12000);
  console.log('ATTACH POST', JSON.stringify(hit && { url: hit.request.url, status: hit.response.status, post: hit.request.postData }));
  await sleep(2000);
  const att = await c.evaljs(() => {
    const drawer = document.querySelector('.n-drawer, .n-modal');
    return drawer ? drawer.innerText.slice(0, 500) : '';
  });
  console.log('DRAWER TEXT', att);
  await c.screenshot(EV + '/ui/35-accident-after-attachment.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

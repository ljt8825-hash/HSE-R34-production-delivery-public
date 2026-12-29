const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const DESC = 'WP-D 闭环测试隐患（E2E 浏览器新增）';

async function snapshot(c, label) {
  await sleep(1800);
  console.log('[' + label + '] ROWS', JSON.stringify(await E.tableRows(c)));
  console.log('[' + label + '] BTNS', JSON.stringify(await E.rowButtons(c)));
  await c.screenshot(EV + '/ui/' + label + '.png');
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  c.net.requests = []; c.net.responses = [];

  // 复查通过
  await E.clickRowButton(c, DESC, '复查通过');
  await sleep(600);
  console.log('popconfirm btns', await c.evaljs(() => [...document.querySelectorAll('.n-popconfirm button')].map((b) => b.innerText.trim())));
  await E.clickPopConfirm(c, true);
  let hit = await E.waitApi(c, 'PUT', '/review', 12000);
  console.log('REVIEW PUT', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await snapshot(c, '23-hazard-after-review-pass');

  // 正式关闭
  await E.clickRowButton(c, DESC, '正式关闭');
  await sleep(600);
  console.log('popconfirm btns2', await c.evaljs(() => [...document.querySelectorAll('.n-popconfirm button')].map((b) => b.innerText.trim())));
  await E.clickPopConfirm(c, true);
  hit = await E.waitApi(c, 'PUT', '/close', 12000);
  console.log('CLOSE PUT', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await snapshot(c, '24-hazard-after-close');

  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

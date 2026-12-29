const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const TODAY = new Date().toISOString().slice(0, 10);
const DESC = 'WP-D 闭环测试隐患（E2E 浏览器新增）';

async function snapshot(c, label) {
  await sleep(1800);
  const rows = await E.tableRows(c);
  const btns = await E.rowButtons(c);
  console.log('[' + label + '] ROWS', JSON.stringify(rows));
  console.log('[' + label + '] BTNS', JSON.stringify(btns));
  await c.screenshot(EV + '/ui/' + label + '.png');
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  c.net.requests = []; c.net.responses = [];

  // 1) 整改
  await E.clickRowButton(c, DESC, '整改');
  await waitFor(c, () => [...document.querySelectorAll('.n-modal')].some((m) => m.innerText.includes('整改提交')), 5000, 'rectify modal');
  await sleep(700);
  console.log('rectify result:', await E.fillByPlaceholder(c, '请输入整改结果描述', 'WP-D 整改结果：已加固防护设施并复查合格', 'textarea'));
  console.log('rectify date:', await E.fillByPlaceholder(c, 'YYYY-MM-DD', TODAY, 'input'));
  await c.screenshot(EV + '/ui/20-hazard-rectify-filled.png');
  await E.realClickByText(c, '提交');
  let hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  console.log('RECTIFY PUT', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await snapshot(c, '21-hazard-after-rectify');

  // 2) 提交复查
  await E.clickRowButton(c, DESC, '提交复查');
  hit = await E.waitApi(c, 'PUT', '/submit-review', 12000);
  console.log('SUBMIT-REVIEW PUT', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await snapshot(c, '22-hazard-after-submit-review');

  // 3) 复查通过
  await E.clickRowButton(c, DESC, '复查通过');
  await sleep(600);
  console.log('popconfirm btns', await c.evaljs(() => [...document.querySelectorAll('.n-popconfirm button')].map((b) => b.innerText.trim())));
  await E.clickPopConfirm(c, true);
  hit = await E.waitApi(c, 'PUT', '/review', 12000);
  console.log('REVIEW PUT', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await snapshot(c, '23-hazard-after-review-pass');

  // 4) 正式关闭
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

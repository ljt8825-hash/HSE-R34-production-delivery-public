const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const TODAY = new Date().toISOString().slice(0, 10);
const DESC = 'WP-D 闭环测试隐患（E2E 浏览器新增）';
const MEASURE = 'WP-D 整改措施：排查并加固防护设施';

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  console.log('LOGIN', JSON.stringify(await c.evaljs(() => ({ url: location.href, body: document.body.innerText.slice(0, 80) }))));
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  c.net.requests = []; c.net.responses = [];

  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'create modal');
  await sleep(800);

  console.log('select type:', await E.selectOption(c, '隐患类型', '设施设备'));
  console.log('select level:', await E.selectOption(c, '风险等级', '三级'));
  console.log('location:', await E.fillByPlaceholder(c, '选填', 'WP-D E2E 测试点位', 'input'));
  console.log('checkDate:', await E.fillByPlaceholder(c, 'YYYY-MM-DD', TODAY));
  console.log('desc:', await E.fillByPlaceholder(c, '请输入隐患描述', DESC));
  console.log('measure:', await E.fillByPlaceholder(c, '请输入整改措施', MEASURE));
  await sleep(400);
  await c.screenshot(EV + '/ui/12-hazard-create-filled.png');

  await E.realClickByText(c, '保存');
  const hit = await E.waitApi(c, 'POST', '/api/hazards', 12000);
  console.log('CREATE POST', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await sleep(2500);
  const rows = await E.tableRows(c);
  const btns = await E.rowButtons(c);
  console.log('ROWS', JSON.stringify(rows, null, 2));
  console.log('BUTTONS', JSON.stringify(btns, null, 2));
  await c.screenshot(EV + '/ui/13-hazard-after-create.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

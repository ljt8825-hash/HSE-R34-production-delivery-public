const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const TODAY = new Date().toISOString().slice(0, 10);
const BASE = E.BASE;
const STAMP = 'UI2-HAZARD-' + Date.now();
const DESC = STAMP + '：作业现场电线裸露，需整改。';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(BASE + '/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1500);
  c.resetNet();

  // 1. create
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'create modal');
  await sleep(1000);
  rec('type', await E.selectOption(c, '隐患类型', '设施设备'));
  rec('level', await E.selectOption(c, '风险等级', '三级'));
  rec('location', await E.fillByPlaceholder(c, '选填', 'UI2 驱动隐患点位（宁津东区段）', 'input'));
  rec('checkDate', await E.fillByPlaceholder(c, 'YYYY-MM-DD', TODAY));
  rec('desc', await E.fillByPlaceholder(c, '请输入隐患描述', DESC));
  rec('measure', await E.fillByPlaceholder(c, '请输入整改措施', 'UI2：隔离警示并更换破损线缆。'));
  await sleep(400);
  await c.screenshot(EV + '/hazard-1-create-filled.png');
  await E.realClickByText(c, '保存');
  const createHit = await E.waitApi(c, 'POST', '/api/hazards', 12000);
  rec('create', createHit ? { status: createHit.response.status, url: createHit.response.url } : 'NO-API');
  await sleep(2500);
  rec('rows-after-create', await E.tableRows(c));
  await c.screenshot(EV + '/hazard-2-after-create.png');

  // 2. rectify
  await E.clickRowButton(c, STAMP, '整改');
  await waitFor(c, () => [...document.querySelectorAll('.n-modal')].some(m => m.innerText.includes('整改提交')), 5000, 'rectify modal');
  await sleep(700);
  rec('rectifyResult', await E.fillByPlaceholder(c, '请输入整改结果描述', 'UI2 整改结果：已加固线缆与警示标识并复查合格。', 'textarea'));
  rec('rectifyDate', await E.fillByPlaceholder(c, 'YYYY-MM-DD', TODAY, 'input'));
  await c.screenshot(EV + '/hazard-3-rectify-filled.png');
  await E.realClickByText(c, '提交');
  let hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  rec('rectify', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(2000);

  // 3. submit review
  await E.clickRowButton(c, STAMP, '提交复查');
  hit = await E.waitApi(c, 'PUT', '/submit-review', 12000);
  rec('submit-review', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(2000);

  // 4. review pass
  await E.clickRowButton(c, STAMP, '复查通过');
  await sleep(600);
  await E.clickPopConfirm(c, true);
  hit = await E.waitApi(c, 'PUT', '/review', 12000);
  rec('review', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(2000);

  // 5. formal close
  await E.clickRowButton(c, STAMP, '正式关闭');
  await sleep(600);
  await E.clickPopConfirm(c, true);
  hit = await E.waitApi(c, 'PUT', '/close', 12000);
  rec('close', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(2000);
  await c.navigate(BASE + '/hazards/list');
  await sleep(5000);
  rec('rows-after-close', await E.tableRows(c));
  await c.screenshot(EV + '/hazard-4-after-close.png');
  fs.writeFileSync(EV + '/hazard-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 160)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/hazard-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

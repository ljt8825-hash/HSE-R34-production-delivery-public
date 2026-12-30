const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const STAMP = 'UI2-VIOL-1798587157577';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  c.resetNet();
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  rec('rows-initial', await E.dumpRowButtons(c));

  // rectify: the only 待处理 row (record id=3 by STAMP, matched by status because list order is not DB id order)
  await E.clickActionButton(c, '待处理', '整改');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'rectify modal');
  await sleep(800);
  rec('handler', await E.selectOption(c, '处理人员', 'Sprint10 Manager（SP10-E002）', 'Sprint10'));
  rec('rectify-text', await E.fillByPlaceholder(c, '请输入整改措施', 'UI2 整改反馈：已开展安全头盔佩戴教育与现场复测，作业人员已落实防护要求。', 'textarea'));
  await c.screenshot(EV + '/viol-rect-filled.png');
  await E.realClickByText(c, '提交整改', '.n-modal button');
  let hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  rec('rectify-api', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rows-after-rectify', await E.dumpRowButtons(c));

  // review: the 待复查 row
  await E.clickActionButton(c, '待复查', '复查');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'review modal');
  await sleep(800);
  rec('review-result', await E.selectOption(c, '复查结果', '合格'));
  await E.fillByPlaceholder(c, '选填', 'UI2 复核：整改到位，复查合格。', 'textarea');
  await c.screenshot(EV + '/viol-review-filled.png');
  await E.realClickByText(c, '提交复查', '.n-modal button');
  hit = await E.waitApi(c, 'PUT', '/review', 12000);
  rec('review-api', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rows-final', await E.dumpRowButtons(c));
  await c.screenshot(EV + '/viol-after-review.png');
  fs.writeFileSync(EV + '/violation-flow-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 220)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/violation-flow-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

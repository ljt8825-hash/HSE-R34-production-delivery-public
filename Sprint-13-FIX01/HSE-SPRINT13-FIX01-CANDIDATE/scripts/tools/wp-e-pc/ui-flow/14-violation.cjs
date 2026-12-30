const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const fs = require('fs');
const BASE = E.BASE;
const STAMP = 'UI2-VIOL-' + Date.now();
const DESC = STAMP + '：骑行未佩戴安全头盔（E2E 浏览器闭环测试）';
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

async function clickByDesc(c, desc, btnLabel) {
  const lit = JSON.stringify(desc), blit = JSON.stringify(btnLabel);
  const r = await c.evaljs((L, B) => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    const main = trs.filter((t) => !t.querySelector('button'));
    const di = main.findIndex((r) => r.innerText.includes(L));
    if (di < 0) return null;
    const acts = trs.filter((t) => t.querySelector('button'));
    const btr = acts[di]; if (!btr) return null;
    const b = [...btr.querySelectorAll('button')].find((x) => x.innerText.trim() === B);
    if (!b) return null;
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [desc, btnLabel]);
  if (!r) throw new Error('row button not found: ' + btnLabel);
  await E.mouseClick(c, r.x, r.y);
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '新增'), 15000, 'list');
  await sleep(1000);
  c.resetNet();

  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'create modal');
  await sleep(1000);
  rec('type', await E.selectOption(c, '三违类型', '违章作业'));
  rec('level', await E.selectOption(c, '严重程度', '一般'));
  rec('source', await E.selectOption(c, '查处来源', '公司检查'));
  await E.fillByPlaceholder(c, 'YYYY-MM-DD', new Date().toISOString().slice(0, 10), 'input');
  rec('desc', await E.fillByPlaceholder(c, '请输入违章描述', DESC));
  await sleep(300);
  await c.screenshot(EV + '/viol-1-create-filled.png');
  await E.realClickByText(c, '保存', '.n-modal button');
  let hit = await E.waitApi(c, 'POST', '/violations', 12000);
  rec('create', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rows-after-create', await E.tableRows(c));
  await c.screenshot(EV + '/viol-2-after-create.png');

  // rectify
  await clickByDesc(c, STAMP, '整改');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'rectify modal');
  await sleep(1000);
  rec('handler', await E.selectOption(c, '处理人员', 'Sprint10 Admin', 'Sprint10'));
  rec('rectify', await E.fillByPlaceholder(c, '请输入整改措施', 'UI2 整改反馈：已开展安全头盔佩戴教育与现场复测，作业人员已落实防护要求。'));
  await c.screenshot(EV + '/viol-3-rect-filled.png');
  await E.realClickByText(c, '提交整改', '.n-modal button');
  hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  rec('rectify', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rows-after-rectify', await E.tableRows(c));

  // review
  await clickByDesc(c, STAMP, '复查');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'review modal');
  await sleep(1000);
  rec('review', await E.selectOption(c, '复查结果', '合格'));
  await c.screenshot(EV + '/viol-4-review-filled.png');
  await E.realClickByText(c, '提交复查', '.n-modal button');
  hit = await E.waitApi(c, 'PUT', '/review', 12000);
  rec('review', hit ? { status: hit.response.status, url: hit.response.url } : 'NO-API');
  await sleep(1500);
  rec('rows-final', await E.tableRows(c));
  await c.screenshot(EV + '/viol-5-after-review.png');
  fs.writeFileSync(EV + '/violation-result.json', JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, String(s.v).slice(0, 160)]) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(EV + '/violation-result.json', JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });

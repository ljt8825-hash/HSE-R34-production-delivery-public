const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);

  // 实测：动作行顺序与主记录行相反；acts[0] 绑定记录 id=2
  const r = await c.evaljs(() => {
    const acts = [...document.querySelectorAll('table tbody tr')].filter(tr => tr.querySelector('button'));
    const b = [...acts[0].querySelectorAll('button')].find(x => x.innerText.trim() === '整改');
    const rc = b.getBoundingClientRect();
    return { x: Math.round(rc.left + rc.width / 2), y: Math.round(rc.top + rc.height / 2) };
  });
  await E.mouseClick(c, r.x, r.y);
  await sleep(1200);

  const idCheck = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    let comp = m.__vueParentComponent, depth = 0, found = null;
    while (comp && depth < 15) { const ss = comp.setupState || {}; if (ss.rectifyingId !== undefined) { found = ss.rectifyingId; break; } comp = comp.parent; depth++; }
    return { rectifyingId: found };
  });
  console.log('RECTIFY TARGET', JSON.stringify(idCheck));
  if (String(idCheck.rectifyingId) !== '2') throw new Error('target record mismatch: ' + idCheck.rectifyingId);

  const sel = await E.selectOption(c, '处理人员', 'Sprint10 Admin', 'Sprint10');
  console.log('HANDLER SEL', JSON.stringify(sel));
  await E.typeIntoPlaceholder(c, '请输入整改措施', 'WP-D 整改反馈：已开展安全头盔佩戴教育与现场复测，作业人员已落实防护要求。', 'textarea');
  await sleep(300);
  await c.screenshot(EV + '/ui/r2-viol-rectify-filled.png');

  await E.realClickByText(c, '提交整改', '.n-modal button');
  const hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  console.log('RECTIFY RESP', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  await c.screenshot(EV + '/ui/r2-viol-after-rectify.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e => e.exception && e.exception.description)));
  process.exit(0);
})().catch(e => { console.error('[viol-r2] ERR', e); process.exit(1); });

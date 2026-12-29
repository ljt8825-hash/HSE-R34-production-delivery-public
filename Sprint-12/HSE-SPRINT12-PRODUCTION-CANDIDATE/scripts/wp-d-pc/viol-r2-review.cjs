const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);

  // 动作行顺序与主记录行相反；acts[0] 绑定记录 id=2
  const r = await c.evaljs(() => {
    const acts = [...document.querySelectorAll('table tbody tr')].filter(tr => tr.querySelector('button'));
    const b = [...acts[0].querySelectorAll('button')].find(x => x.innerText.trim() === '复查');
    if (!b) return { err: '复查 btn missing' };
    const rc = b.getBoundingClientRect();
    return { x: Math.round(rc.left + rc.width / 2), y: Math.round(rc.top + rc.height / 2) };
  });
  if (r.err) throw new Error(JSON.stringify(r));
  await E.mouseClick(c, r.x, r.y);
  await sleep(1200);

  const idCheck = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    let comp = m.__vueParentComponent, depth = 0, found = null;
    while (comp && depth < 15) { const ss = comp.setupState || {}; if (ss.reviewingId !== undefined) { found = ss.reviewingId; break; } comp = comp.parent; depth++; }
    return { reviewingId: found };
  });
  console.log('REVIEW TARGET', JSON.stringify(idCheck));
  if (String(idCheck.reviewingId) !== '2') throw new Error('review target mismatch: ' + idCheck.reviewingId);

  const sel = await E.selectOption(c, '复查结果', '合格');
  console.log('RESULT SEL', JSON.stringify(sel));
  await c.screenshot(EV + '/ui/r2-viol-review-filled.png');

  await E.realClickByText(c, '提交复查', '.n-modal button');
  const hit = await E.waitApi(c, 'PUT', '/review', 12000);
  console.log('REVIEW RESP', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  await c.screenshot(EV + '/ui/r2-viol-after-review.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e => e.exception && e.exception.description)));
  process.exit(0);
})().catch(e => { console.error('[viol-r2] ERR', e); process.exit(1); });

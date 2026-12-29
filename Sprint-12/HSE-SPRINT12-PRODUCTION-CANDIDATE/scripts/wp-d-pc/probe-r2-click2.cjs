const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);

  // click second action group's 整改
  const r = await c.evaljs(() => {
    const acts = [...document.querySelectorAll('table tbody tr')].filter(tr => tr.querySelector('button'));
    const act = acts[0];
    const b = [...act.querySelectorAll('button')].find(x => x.innerText.trim() === '整改');
    const rc = b.getBoundingClientRect();
    return { x: Math.round(rc.left + rc.width / 2), y: Math.round(rc.top + rc.height / 2) };
  });
  await E.mouseClick(c, r.x, r.y);
  await sleep(1200);

  const modalInfo = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    if (!m) return { open: false };
    let comp = m.__vueParentComponent;
    let depth = 0, found = null;
    while (comp && depth < 15) {
      const ss = comp.setupState || {};
      if (ss.rectifyingId !== undefined) { found = { rectifyingId: ss.rectifyingId, handlerId: ss.rectifyForm && ss.rectifyForm.handlerId, rectification: ss.rectifyForm && ss.rectifyForm.rectification }; break; }
      comp = comp.parent; depth++;
    }
    return { open: true, found, title: m.innerText.slice(0, 40) };
  });
  console.log('MODAL', JSON.stringify(modalInfo, null, 2));
  await c.screenshot(EV + '/ui/r2-probe-rectify-id.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

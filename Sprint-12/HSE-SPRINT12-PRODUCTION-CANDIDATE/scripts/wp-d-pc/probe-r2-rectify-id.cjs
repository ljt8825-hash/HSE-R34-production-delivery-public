const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

async function clickActionRow(c, mainId, btnText) {
  const lit = JSON.stringify(String(mainId));
  const blit = JSON.stringify(btnText);
  const r = await c.evaljs((lit, blit) => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    const mains = trs.filter(tr => !tr.querySelector('button'));
    const di = mains.findIndex(tr => [...tr.querySelectorAll('td')].some(td => td.innerText.trim() === lit));
    if (di < 0) return { err: 'main not found' };
    const acts = trs.filter(tr => tr.querySelector('button'));
    const act = acts[di]; if (!act) return { err: 'act row missing', di };
    const b = [...act.querySelectorAll('button')].find(x => x.innerText.trim() === blit);
    if (!b) return { err: 'btn missing' };
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), di };
  }, [lit, blit]);
  if (r.err) throw new Error(JSON.stringify(r));
  await E.mouseClick(c, r.x, r.y);
  return r;
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  await clickActionRow(c, '2', '整改');
  await sleep(1200);
  const modalInfo = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    if (!m) return { open: false };
    let comp = m.__vueParentComponent;
    let depth = 0, found = null;
    while (comp && depth < 15) {
      const ss = comp.setupState || {};
      if (ss.rectifyingId !== undefined) { found = { rectifyingId: ss.rectifyingId, handlerId: ss.rectifyForm && ss.rectifyForm.handlerId }; break; }
      comp = comp.parent; depth++;
    }
    return { open: true, found, title: m.innerText.slice(0, 30) };
  });
  console.log('MODAL', JSON.stringify(modalInfo, null, 2));
  await c.screenshot(EV + '/ui/r2-probe-rectify-modal.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

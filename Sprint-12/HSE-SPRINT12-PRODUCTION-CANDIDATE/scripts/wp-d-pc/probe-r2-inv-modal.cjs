const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

async function clickDrawerButton(c, label) {
  const r = await c.evaljs((label) => {
    const drawer = document.querySelector('.n-drawer');
    const btns = [...(drawer || document).querySelectorAll('button, .n-tabs-tab, [role=tab]')];
    const b = btns.find((x) => x.innerText.trim() === label);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, [label]);
  if (!r) throw new Error('not found: ' + label);
  await E.mouseClick(c, r.x, r.y);
  return r;
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1200);
  await E.clickRowButton(c, 'WP-D 事故登记', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);
  await clickDrawerButton(c, '维护调查记录');
  await sleep(1000);
  const info = await c.evaljs(() => {
    const m = document.querySelector('.n-modal');
    if (!m) return { modal: false };
    const items = [...m.querySelectorAll('.n-form-item')].map(it => ({
      label: (it.querySelector('.n-form-item-label')||{}).innerText || '',
      inputs: [...it.querySelectorAll('input')].map(i => ({ type: i.type, ph: i.placeholder, val: i.value })),
      areas: [...it.querySelectorAll('textarea')].map(t => ({ ph: t.placeholder, val: t.value })),
      hasDate: !!it.querySelector('.n-date-picker'),
    }));
    const btns = [...m.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean);
    return { modal: true, items, btns, text: m.innerText.slice(0, 300) };
  });
  console.log('MODAL', JSON.stringify(info, null, 2));
  await c.screenshot(EV + '/ui/r2-inv-modal.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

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
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: b.innerText.trim() };
  }, [label]);
  if (!r) throw new Error('drawer button not found: ' + label);
  await E.mouseClick(c, r.x, r.y);
  return r;
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1500);
  await E.clickRowButton(c, 'WP-D 事故登记', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1500);
  const btns = await c.evaljs(() => [...document.querySelectorAll('.n-drawer button')].map(b => b.innerText.trim()).filter(Boolean));
  console.log('DRAWER BTNS', JSON.stringify(btns));
  await clickDrawerButton(c, '结案');
  await sleep(800);
  await c.screenshot(EV + '/ui/58-acc-close-popconfirm.png');
  await E.clickPopConfirm(c, true);
  await sleep(1500);
  const closeResp = c.net.responses.filter(r => r.url.includes('/close'));
  console.log('CLOSE RESP', JSON.stringify(closeResp, null, 2));
  const drawer = await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.slice(0, 200));
  console.log('DRAWER', drawer);
  await c.screenshot(EV + '/ui/59-acc-after-close.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

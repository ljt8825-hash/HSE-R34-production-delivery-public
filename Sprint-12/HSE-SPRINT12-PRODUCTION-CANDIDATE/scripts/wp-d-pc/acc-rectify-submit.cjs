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
  await clickDrawerButton(c, '整改措施');
  await sleep(800);
  console.log('BTNS', JSON.stringify(await E.rowButtons(c)));
  // submit implementation
  await clickDrawerButton(c, '提交实施');
  await sleep(1000);
  await E.typeIntoPlaceholder(c, '请说明整改实际完成情况', 'WP-D 整改已实施完成：现场复查防护到位、教育完成。', 'textarea');
  await c.screenshot(EV + '/ui/55-acc-submit-modal.png');
  await E.realClickByText(c, '提交', '.n-modal button');
  let hit = await E.waitApi(c, '/rectifications/', 12000);
  console.log('SUBMIT', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  console.log('DRAWER-AFTER-SUBMIT', (await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.slice(0,300))));
  console.log('BTNS2', JSON.stringify(await E.rowButtons(c)));
  // verify pass
  await clickDrawerButton(c, '通过');
  await sleep(1000);
  await c.screenshot(EV + '/ui/56-acc-verify-modal.png');
  await E.realClickByText(c, '确认通过', '.n-modal button');
  hit = await E.waitApi(c, '/rectifications/', 12000);
  console.log('VERIFY', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  console.log('DRAWER-AFTER-VERIFY', (await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.slice(0,300))));
  await c.screenshot(EV + '/ui/57-acc-rect-verified.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e=>e.exception&&e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

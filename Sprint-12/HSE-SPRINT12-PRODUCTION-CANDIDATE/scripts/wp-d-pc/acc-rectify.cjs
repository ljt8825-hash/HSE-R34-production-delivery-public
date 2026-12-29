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
  await clickDrawerButton(c, '新增整改措施');
  await sleep(1000);
  await E.typeIntoPlaceholder(c, '请输入整改措施', 'WP-D 事故整改措施：排查同类风险，落实防护与教育。', 'textarea');
  await E.typeIntoPlaceholder(c, '生产责任单位', '安全管理部门', 'input');
  await E.typeIntoPlaceholder(c, '责任人姓名', '管理员', 'input');
  // datepicker: open panel, click current day
  const dp = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('.n-modal input')].find(i => i.placeholder === '选择日期');
    const r = inp.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
  });
  await E.mouseClick(c, dp.x, dp.y);
  await sleep(800);
  const today = await c.evaljs(() => {
    const t = document.querySelector('.n-date-panel-date--current');
    if (!t) return 'no-today';
    const r = t.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2), text: t.innerText.trim() };
  });
  console.log('TODAY', JSON.stringify(today));
  if (today && today.x != null) await E.mouseClick(c, today.x, today.y);
  await sleep(500);
  await c.screenshot(EV + '/ui/53-acc-rect-filled.png');
  await E.realClickByText(c, '保存', '.n-modal button');
  let hit = await E.waitApi(c, 'POST', '/rectifications', 12000);
  console.log('RECTIFY SAVE', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  const drawer = await c.evaljs(() => (document.querySelector('.n-drawer')||{}).innerText.slice(0, 400));
  console.log('DRAWER', drawer);
  console.log('BTNS', JSON.stringify(await E.rowButtons(c)));
  await c.screenshot(EV + '/ui/54-acc-rect-after-save.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e=>e.exception&&e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

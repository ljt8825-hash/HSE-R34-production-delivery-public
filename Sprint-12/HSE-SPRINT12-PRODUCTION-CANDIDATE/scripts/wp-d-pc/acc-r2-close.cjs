const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

function log(...a) { console.log('[acc-r2]', ...a); }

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
  if (!r) throw new Error('drawer button not found: ' + label);
  await E.mouseClick(c, r.x, r.y);
  return r;
}

async function drawerInfo(c) {
  return c.evaljs(() => {
    const d = document.querySelector('.n-drawer');
    if (!d) return { text: '', btns: [] };
    return { text: d.innerText, btns: [...d.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean) };
  });
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  c.resetNet();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].length > 1, 15000, 'rows');
  await sleep(1200);
  await E.clickRowButton(c, 'WP-D 事故登记', '查看');
  await waitFor(c, () => !!document.querySelector('.n-drawer'), 5000, 'drawer');
  await sleep(1200);

  // 1) 维护调查记录（5 项齐全）
  await clickDrawerButton(c, '维护调查记录');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'inv modal');
  await sleep(800);
  await E.typeIntoPlaceholder(c, '调查负责人姓名', '管理员', 'input');
  await E.typeIntoPlaceholder(c, '调查取证过程、询问记录、现场勘查情况', '现场勘查、询问当事人与目击者，调取当日作业记录，确认事件经过与现场防护情况。', 'textarea');
  await E.typeIntoPlaceholder(c, '现场证据、证人陈述、违章事实', '现场防护设施存在缺失，当事人未按规范佩戴防护用品，作业过程存在违章。', 'textarea');
  await E.typeIntoPlaceholder(c, '直接原因 / 间接原因 / 责任认定', '直接原因为现场防护缺失与个人违章；间接原因为现场监督教育不到位；认定为一般责任事故，责任班组为作业执行方。', 'textarea');
  await c.screenshot(EV + '/ui/r2-inv-filled.png');
  await E.realClickByText(c, '保存', '.n-modal button');
  let invHit = await E.waitApi(c, 'POST', '/investigations', 12000);
  log('INV SAVE', invHit ? JSON.stringify(invHit.response) : 'NO-API');
  await sleep(1500);
  let info = await drawerInfo(c);
  log('AFTER INV SAVE text:', info.text.match(/调查完整性[\s\S]{0,30}/)?.[0]);
  await c.screenshot(EV + '/ui/r2-after-inv-save.png');

  // 2) 开始调查
  await clickDrawerButton(c, '开始调查');
  await sleep(800);
  await c.screenshot(EV + '/ui/r2-start-investigating-pop.png');
  await E.clickPopConfirm(c, true);
  let st1 = await E.waitApi(c, 'PUT', '/accidents/', 12000);
  log('START INVESTIGATING', st1 ? JSON.stringify(st1.response) : 'NO-API');
  await sleep(1500);
  info = await drawerInfo(c);
  log('AFTER START INVESTIGATING:', info.text.match(/处理状态[\s\S]{0,20}/)?.[0]);
  await c.screenshot(EV + '/ui/r2-after-investigating.png');

  // 3) 开始处理
  await clickDrawerButton(c, '开始处理');
  await sleep(800);
  await c.screenshot(EV + '/ui/r2-start-processing-pop.png');
  await E.clickPopConfirm(c, true);
  let st2 = await E.waitApi(c, 'PUT', '/accidents/', 12000);
  log('START PROCESSING', st2 ? JSON.stringify(st2.response) : 'NO-API');
  await sleep(1500);
  info = await drawerInfo(c);
  log('AFTER START PROCESSING:', info.text.match(/处理状态[\s\S]{0,20}/)?.[0]);
  log('BTNS', JSON.stringify(info.btns));
  await c.screenshot(EV + '/ui/r2-after-processing.png');

  // 4) 整改措施页签核对已通过
  await clickDrawerButton(c, '整改措施');
  await sleep(1000);
  const rect = await c.evaljs(() => {
    const d = document.querySelector('.n-drawer');
    const rows = [...d.querySelectorAll('table tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText.trim()));
    return rows;
  });
  log('RECT ROWS', JSON.stringify(rect));

  // 5) 结案
  await clickDrawerButton(c, '结案');
  await sleep(800);
  await c.screenshot(EV + '/ui/r2-close-pop.png');
  await E.clickPopConfirm(c, true);
  let closeHit = await E.waitApi(c, 'POST', '/close', 15000);
  log('CLOSE RESP', closeHit ? JSON.stringify(closeHit.response) : 'NO-API');
  await sleep(2000);
  info = await drawerInfo(c);
  log('AFTER CLOSE:', info.text.match(/处理状态[\s\S]{0,20}/)?.[0]);
  await c.screenshot(EV + '/ui/r2-after-close.png');

  // 网络摘要
  const api = c.net.responses.filter(r => r.url.includes('/api/'));
  require('fs').writeFileSync(EV + '/r2-acc-close-net.json', JSON.stringify(api, null, 2));
  log('NET', JSON.stringify(api.map(r => ({ u: r.url.replace('http://127.0.0.1:5190', ''), s: r.status })), null, 2));
  log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e => e.exception && e.exception.description)));
  process.exit(0);
})().catch(e => { console.error('[acc-r2] ERR', e); process.exit(1); });

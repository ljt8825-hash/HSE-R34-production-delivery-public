const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

function clickRowButtonById(c, idText, btnText) {
  const lit = JSON.stringify(String(idText));
  const blit = JSON.stringify(btnText);
  const finder = `() => {
    const trs=[...document.querySelectorAll('table tbody tr')];
    const main=trs.filter((r)=>!r.querySelector('button'));
    const di=main.findIndex((r)=>[...r.querySelectorAll('td')].some((td)=>td.innerText.trim()===${lit}));
    if(di<0) return null;
    const btnTrs=trs.filter((t)=>t.querySelector('button'));
    const btr=btnTrs[di]; if(!btr) return null;
    const b=[...btr.querySelectorAll('button')].find((x)=>x.innerText.trim()===${blit});
    if(!b) return null;
    const r=b.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),text:b.innerText.trim()};
  }`;
  return c.evaljs('(' + finder + ')()');
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  const rows = await E.tableRows(c);
  console.log('ROWS', JSON.stringify(rows, null, 2));
  await c.screenshot(EV + '/ui/r2-viol-list.png');

  const r = await clickRowButtonById(c, '2', '整改');
  if (!r) throw new Error('整改 button not found');
  await E.mouseClick(c, r.x, r.y);
  await sleep(1000);
  await c.screenshot(EV + '/ui/r2-viol-rectify-modal.png');

  const sel = await E.selectOption(c, '处理人员', 'Sprint10 Admin', 'Sprint10');
  console.log('HANDLER SEL', JSON.stringify(sel));
  await E.typeIntoPlaceholder(c, '请输入整改措施', 'WP-D 整改反馈：已开展安全头盔佩戴教育与现场复测，作业人员已落实防护要求。', 'textarea');
  await sleep(300);
  await c.screenshot(EV + '/ui/r2-viol-rectify-filled.png');

  await E.realClickByText(c, '提交整改', '.n-modal button');
  const hit = await E.waitApi(c, 'PUT', '/rectify', 12000);
  console.log('RECTIFY RESP', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  console.log('BTNS-AFTER', JSON.stringify(await E.rowButtons(c)));
  await c.screenshot(EV + '/ui/r2-viol-after-rectify.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map(e => e.exception && e.exception.description)));
  process.exit(0);
})().catch(e => { console.error('[viol-r2] ERR', e); process.exit(1); });

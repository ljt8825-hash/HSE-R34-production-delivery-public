const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

// Click button in the action row matching record whose first cell == id (vxe dual-tr layout).
async function clickRowButtonById(c, idText, btnText) {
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
  const r = await c.evaljs('(' + finder + ')()');
  if (!r) throw new Error('row button not found: ' + idText + ' / ' + btnText);
  await E.mouseClick(c, r.x, r.y);
  return r;
}

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  console.log('BTNS', JSON.stringify(await E.rowButtons(c)));
  // 1) rectify
  await clickRowButtonById(c, '2', '整改');
  await sleep(1000);
  await c.screenshot(EV + '/ui/44-viol-rectify-modal.png');
  console.log('HANDLER:', await E.selectOption(c, '处理人员', 'Sprint10 Admin', 'Sprint10'));
  await E.typeIntoPlaceholder(c, '请输入整改措施', 'WP-D 整改反馈：已开展安全头盔佩戴教育，现场复测合格。', 'textarea');
  await sleep(300);
  await E.realClickByText(c, '提交整改', '.n-modal button');
  let hit = await E.waitApi(c, 'PUT', '/violations/', 12000);
  console.log('RECTIFY', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  await c.screenshot(EV + '/ui/45-viol-after-rectify.png');
  console.log('BTNS-AFTER-RECT', JSON.stringify(await E.rowButtons(c)));
  // 2) review
  await clickRowButtonById(c, '2', '复查');
  await sleep(1000);
  await c.screenshot(EV + '/ui/46-viol-review-modal.png');
  console.log('REVIEW:', await E.selectOption(c, '复查结果', '通过'));
  await E.realClickByText(c, '提交复查', '.n-modal button');
  hit = await E.waitApi(c, 'PUT', '/violations/', 12000);
  console.log('REVIEW', hit ? JSON.stringify(hit.response) : 'NO-API');
  await sleep(1500);
  await c.screenshot(EV + '/ui/47-viol-after-review.png');
  console.log('BODY-AFTER-REVIEW', (await c.evaljs(() => document.body.innerText.slice(0, 120))));
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

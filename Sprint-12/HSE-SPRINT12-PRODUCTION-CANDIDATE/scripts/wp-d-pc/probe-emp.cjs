const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  const finder = `() => {
    const trs=[...document.querySelectorAll('table tbody tr')];
    const main=trs.filter((r)=>!r.querySelector('button'));
    const di=main.findIndex((r)=>[...r.querySelectorAll('td')].some((td)=>td.innerText.trim()==='2'));
    const btr=trs.filter((t)=>t.querySelector('button'))[di];
    const b=[...btr.querySelectorAll('button')].find((x)=>x.innerText.trim()==='整改');
    b.click(); return 'ok';
  }`;
  await c.evaljs(finder);
  await sleep(1000);
  // open select
  const rect = await c.evaljs(() => {
    const items=[...document.querySelectorAll('.n-modal .n-form-item')];
    const it=items.find(x=>x.innerText.includes('处理人员'));
    const sel=it.querySelector('.n-base-select');
    const r=sel.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2), html: it.querySelector('input')? 'has-input':'no-input'};
  });
  console.log('RECT', JSON.stringify(rect));
  await E.mouseClick(c, rect.x, rect.y);
  await sleep(600);
  // type
  await c.evaljs(() => { const i=document.querySelector('.n-modal .n-form-item input'); i && i.focus(); });
  await c.send('Input.insertText', { text: 'Sprint10' });
  await sleep(1200);
  const opts = await c.evaljs(() => [...document.querySelectorAll('.n-base-select-option')].map(o=>o.innerText.trim()));
  console.log('OPTS', JSON.stringify(opts));
  console.log('NET', JSON.stringify(c.net.responses.filter(r=>r.url.includes('selector'))));
  await c.screenshot(EV + '/ui/44b-emp-options.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

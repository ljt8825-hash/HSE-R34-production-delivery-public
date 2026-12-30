const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelectorAll('button').length > 0), 15000, 'rows');
  await sleep(1200);
  c.resetNet();
  await E.clickActionButton(c, 'Sprint10 Admin', '整改');
  await waitFor(c, () => !!document.querySelector('.n-modal'), 5000, 'modal');
  await sleep(800);
  // click select
  await c.evaljs(() => { const it=[...document.querySelectorAll('.n-modal .n-form-item')].find(x=>x.innerText.includes('处理人员')); const s=it&&it.querySelector('.n-select'); const r=s.getBoundingClientRect(); window.__rr={x:r.left+r.width/2,y:r.top+r.height/2}; });
  const rr = await c.evaljs(() => window.__rr);
  await E.mouseClick(c, Math.round(rr.x), Math.round(rr.y));
  await sleep(700);
  // focus filter input and type
  await c.evaljs(() => { const it=[...document.querySelectorAll('.n-modal .n-form-item')].find(x=>x.innerText.includes('处理人员')); const i=it&&it.querySelector('input'); if(i) i.focus(); window.__i=!!i; });
  await c.send('Input.insertText', { text: 'Sprint10' });
  await sleep(1500);
  const opts = await c.evaljs(() => [...document.querySelectorAll('.n-base-select-option')].map(o=>({t:o.innerText.trim(), vis:o.offsetParent!==null})));
  const resp = c.net.responses.map(r=>r.url).filter(u=>/employ|select|staff/i.test(u));
  console.log('INPUT', await c.evaljs(()=>window.__i));
  console.log('OPTS', JSON.stringify(opts));
  console.log('APIS', JSON.stringify(resp));
  await c.screenshot(EV + '/probe-handler-opts.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

const { connect, sleep, BASE, OUT } = require('./flow-e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate(BASE + '/hazards/list');
  await sleep(6000);
  await c.evaljs(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim()==='新增'); b && b.click(); });
  await sleep(1200);
  const rect = await c.evaljs(() => {
    const it = [...document.querySelectorAll('.n-modal .n-form-item')].find(x => x.innerText.includes('隐患类型'));
    const sel = it.querySelector('.n-select, .n-base-select');
    const r = sel.getBoundingClientRect();
    return { x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2) };
  });
  console.log('rect', rect);
  if (rect) { await c.mouseClick(rect.x, rect.y); await sleep(800); }
  const opts = await c.evaljs(() => [...document.querySelectorAll('.n-base-select-option')].map(o => o.innerText.trim()));
  const bodyOpts = await c.evaljs(() => [...document.querySelectorAll('.n-select-menu, [class*=select] [class*=option]')].map(o => o.innerText.trim()).slice(0,20));
  console.log('options', JSON.stringify(opts));
  console.log('bodyOpts', JSON.stringify(bodyOpts));
  await c.screenshot('ui-flow-probe-select.png');
  c.c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

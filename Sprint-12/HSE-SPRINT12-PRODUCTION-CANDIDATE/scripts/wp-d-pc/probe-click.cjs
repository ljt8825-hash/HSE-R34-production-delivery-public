const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1000);
  const rect = await c.evaljs(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '新增');
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), disabled: b.disabled, cls: b.className };
  });
  console.log('rect', rect);
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await sleep(1500);
  const dlg = await c.evaljs(() => !!document.querySelector('.n-modal'));
  console.log('modal after real mouse:', dlg);
  console.log('exceptions', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

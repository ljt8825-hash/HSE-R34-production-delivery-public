const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  const geo = await c.evaljs(() => {
    const h = document.querySelector('[name=captcha-action]');
    const wrap = h.parentElement;
    const r = h.getBoundingClientRect(); const w = wrap.getBoundingClientRect();
    return { sx: r.x + r.width/2, y: r.y + r.height/2, ex: w.x + w.width - r.width - 3, left: h.style.left };
  });
  console.log('GEO', JSON.stringify(geo));
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.sx, y: geo.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 20; i++) {
    const x = geo.sx + ((geo.ex - geo.sx) * i) / 20;
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: geo.y, button: 'left', buttons: 1 });
    await sleep(20);
  }
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.ex, y: geo.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(500);
  const left = await c.evaljs(() => document.querySelector('[name=captcha-action]').style.left);
  console.log('LEFT AFTER', left);
  console.log('EXC', JSON.stringify(c.exceptions.map(e=>e.exception&&e.exception.description)));
  process.exit(0);
})().catch((e)=>{console.error(e);process.exit(1);});

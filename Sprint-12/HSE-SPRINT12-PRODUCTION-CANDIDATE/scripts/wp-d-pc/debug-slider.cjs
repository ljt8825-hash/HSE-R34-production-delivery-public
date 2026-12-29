const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  await c.evaljs(() => {
    window.__evts = [];
    ['mousedown', 'mousemove', 'mouseup'].forEach((t) =>
      document.addEventListener(t, (e) => window.__evts.push({ t, x: Math.round(e.pageX), target: e.target.getAttribute('name') || e.target.tagName }), true),
    );
  });
  const res = await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    const wrap = handle.parentElement;
    const h = handle.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    const startX = h.x + h.width / 2;
    const y = h.y + h.height / 2;
    const endX = w.x + w.width - h.width - 3;
    const fire = (el, type, x) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: x, pageX: x, clientY: y, pageY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1 }));
    fire(handle, 'mousedown', startX);
    for (let i = 1; i <= 20; i++) fire(wrap, 'mousemove', startX + ((endX - startX) * i) / 20);
    fire(wrap, 'mouseup', endX);
    return { handleLeft: handle.style.left, startX: Math.round(startX), endX: Math.round(endX) };
  });
  await new Promise((r) => setTimeout(r, 300));
  const evts = await c.evaljs(() => window.__evts.slice(0, 25));
  console.log('RES', JSON.stringify(res));
  console.log('EVTS', JSON.stringify(evts, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

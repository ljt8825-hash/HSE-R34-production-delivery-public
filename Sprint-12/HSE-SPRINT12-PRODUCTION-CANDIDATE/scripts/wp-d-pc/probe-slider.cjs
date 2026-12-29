const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const all = [...document.querySelectorAll('div,span,button')].filter((e) => /滑块|拖动|slider|sliderCaptcha/i.test(e.className + ' ' + e.innerText));
    return all.slice(0, 12).map((e) => {
      const r = e.getBoundingClientRect();
      return { tag: e.tagName, cls: e.className.slice(0, 70), text: e.innerText.trim().slice(0, 20), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), draggable: e.draggable };
    });
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const track = [...document.querySelectorAll('div')].find((e) => /请按住滑块拖动/.test(e.innerText) && e.className.includes('rounded-md'));
    if (!track) return { found: false };
    const rec = (e, depth) => {
      const r = e.getBoundingClientRect();
      return { tag: e.tagName, cls: e.className.slice(0, 50), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), txt: e.innerText.trim().slice(0, 12), children: depth < 3 ? [...e.children].map((ch) => rec(ch, depth + 1)) : [] };
    };
    return { found: true, track: rec(track, 0) };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

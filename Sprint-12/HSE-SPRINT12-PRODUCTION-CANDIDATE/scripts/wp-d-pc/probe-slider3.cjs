const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const handles = [...document.querySelectorAll('[name=captcha-action]')];
    const all = [...document.querySelectorAll('*')].filter((e) => e.getAttribute && e.getAttribute('name') === 'captcha-action');
    const rec = (e) => {
      const r = e.getBoundingClientRect();
      return { tag: e.tagName, name: e.getAttribute('name'), cls: String(e.className).slice(0, 45), left: e.style.left, x: Math.round(r.x), w: Math.round(r.width), children: [...e.children].map((ch) => rec(ch)) };
    };
    return { count: handles.length, nodes: all.map(rec) };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

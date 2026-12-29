const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const links = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => h && !h.startsWith('http'));
    const uniq = [...new Set(links)];
    return { url: location.href, links: uniq };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

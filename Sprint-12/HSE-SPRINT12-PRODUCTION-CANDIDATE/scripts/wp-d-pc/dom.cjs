const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => ({
    url: location.href,
    appHTML: (document.getElementById('app') || {}).outerHTML || 'no-app',
    inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, ph: i.placeholder, vis: i.offsetParent !== null })),
    bodyHTMLlen: document.body.innerHTML.length,
  }));
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

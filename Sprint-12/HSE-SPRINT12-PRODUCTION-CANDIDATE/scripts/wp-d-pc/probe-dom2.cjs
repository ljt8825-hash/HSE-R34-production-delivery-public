const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => ({
    url: location.href,
    inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, ph: i.placeholder, name: i.name })),
    buttons: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean),
    bodyText: document.body.innerText.slice(0, 150),
  }));
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

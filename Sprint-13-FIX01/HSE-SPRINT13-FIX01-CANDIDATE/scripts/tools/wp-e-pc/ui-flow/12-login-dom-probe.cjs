const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5193/auth/login');
  await new Promise(r => setTimeout(r, 1200));
  const d = await c.evaljs(() => {
    const els = [...document.querySelectorAll('[name]')].map(e => ({ name: e.getAttribute('name'), tag: e.tagName, cls: e.className.slice(0,40) }));
    const inputs = [...document.querySelectorAll('input')].map(i => ({ type: i.type, ph: i.placeholder }));
    return { els, inputs };
  });
  console.log(JSON.stringify(d, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

const { connect, httpGetJson } = require('./cdp.cjs');
(async () => {
  const t = await httpGetJson('/json/list');
  console.log('TARGETS', JSON.stringify(t.map(x=>({type:x.type,url:x.url}))));
  const c = await connect();
  const st = await c.evaljs(() => ({ href: location.href, body: document.body.innerText.slice(0,200), ls: Object.keys(localStorage) }));
  console.log(JSON.stringify(st, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

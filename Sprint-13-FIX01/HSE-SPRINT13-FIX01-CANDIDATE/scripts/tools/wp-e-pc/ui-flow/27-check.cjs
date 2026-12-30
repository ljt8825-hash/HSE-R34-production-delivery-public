const { connect, sleep } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5193/auth/login');
  await sleep(2500);
  const s = await c.evaljs(() => ({ url: location.href, body: document.body.innerText.slice(0, 150), inputs: [...document.querySelectorAll('input')].length }));
  console.log(JSON.stringify(s));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

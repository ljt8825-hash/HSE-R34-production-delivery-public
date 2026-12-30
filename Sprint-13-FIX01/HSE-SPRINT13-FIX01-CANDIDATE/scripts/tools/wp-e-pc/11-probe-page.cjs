const { attach, sleep, BASE } = require('./cdp-helper.cjs');
(async () => {
  const c = await attach();
  await c.navigate(BASE + '/auth/login');
  await sleep(8000);
  const probe = await c.evaluate(`({ href: location.href, ready: document.readyState, text: (document.body.innerText||'').slice(0,300), inputs: Array.from(document.querySelectorAll('input')).map(x=>x.type), hasCaptcha: !!document.querySelector('div[name="captcha-action"]') })`);
  await c.shot('probe-login.png');
  console.log(JSON.stringify(probe, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

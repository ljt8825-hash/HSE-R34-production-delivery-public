const { connect } = require('./cdp.cjs');
const { EV, sleep } = require('./flow.cjs');

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/auth/login');
  await sleep(6000);
  const info = await c.evaljs(() => ({
    url: location.href,
    title: document.title,
    bodyLen: document.body ? document.body.innerText.trim().length : 0,
    bodyHead: document.body ? document.body.innerText.slice(0, 400) : '',
    inputs: [...document.querySelectorAll('input')].map(i => ({ type: i.type, ph: i.placeholder, cls: (i.className||'').slice(0,60) })),
    buttons: [...document.querySelectorAll('button')].map(b => (b.innerText||'').trim()).filter(Boolean).slice(0, 20),
  }));
  console.log(JSON.stringify(info, null, 2));
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.slice(-5)));
  console.log('CONSOLE', JSON.stringify(c.consoleLog.slice(-10)));
  await c.screenshot(EV + '/ui/r2-probe-login.png');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

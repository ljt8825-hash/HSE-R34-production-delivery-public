const { connect } = require('./cdp.cjs');
const EV = 'F:/hse-sprint12/evidence/wp-d-pc';

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/');
  await new Promise((r) => setTimeout(r, 12000));
  const info = await c.evaljs(() => ({
    url: location.href,
    appChildren: document.getElementById('app') ? document.getElementById('app').childElementCount : -1,
    bodyText: document.body.innerText.slice(0, 300),
    scripts: [...document.querySelectorAll('script[src]')].map((s) => s.src),
  }));
  console.log('INFO', JSON.stringify(info, null, 2));
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description), null, 2));
  console.log('CONSOLE', JSON.stringify(c.consoleLog.slice(0, 20), null, 2));
  console.log('NET', JSON.stringify(c.net.responses.map((r) => ({ u: r.url, s: r.status })), null, 2));
  await c.screenshot(EV + '/ui/00-smoke-login.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

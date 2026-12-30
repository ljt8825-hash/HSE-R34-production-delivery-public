const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
const { EV, sleep } = require('./flow.cjs');
const fs = require('fs');
(async () => {
  const c = await connect();
  const st = await E.ensureLogin(c, 'admin', 'admin123');
  console.log('LOGIN', JSON.stringify(st));
  await sleep(1500);
  const probe = await c.evaljs(() => ({
    href: location.href, title: document.title,
    inputs: [...document.querySelectorAll('input')].map(i => i.placeholder),
    buttons: [...document.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean).slice(0, 30),
  }));
  console.log('PROBE', JSON.stringify(probe, null, 2));
  await c.screenshot(EV + '/probe-login.png');
  // verify Input.insertText availability on page session
  await c.send('Input.insertText', { text: 'x' }).catch(e => console.log('insertText ERR', e.message));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

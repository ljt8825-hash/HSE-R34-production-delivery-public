const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor, fillInputs } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.evaljs(() => localStorage.clear());
  await c.navigate('http://127.0.0.1:5190/auth/login');
  await sleep(1500);
  await fillInputs(c, [{ type: 'text', value: 'sprint10_manager' }, { type: 'password', value: 'admin123' }]);
  const filled = await c.evaljs(() => [...document.querySelectorAll('input')].map(i => ({ type: i.type, val: i.value })));
  console.log('FILLED', JSON.stringify(filled));
  await sleep(400);
  let sliderOk = 'none';
  try { sliderOk = await E.verifySlider(c); } catch (e) { sliderOk = 'ERR:' + e.message; }
  console.log('SLIDER', JSON.stringify(sliderOk));
  await E.realClickByText(c, '登录');
  await sleep(3500);
  const loginResp = c.net.responses.filter(r => r.url.includes('/auth/login'));
  console.log('LOGIN-RESP', JSON.stringify(loginResp, null, 2));
  const body = await c.evaljs(() => document.body.innerText.slice(0, 200));
  console.log('BODY', body);
  console.log('EXCEPT', JSON.stringify(c.exceptions.map(e=>e.exception&&e.exception.description)));
  await c.screenshot(EV + '/ui/debug-manager-login.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

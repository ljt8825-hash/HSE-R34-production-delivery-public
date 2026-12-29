const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor, fillInputs, clickButton, verifySlider, apiResponses, getLocalStorage } = require('./flow.cjs');

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/auth/login');
  await waitFor(c, () => [...document.querySelectorAll('input')].some((i) => i.type === 'text'), 20000, 'username input');
  await sleep(800);
  await fillInputs(c, [
    { type: 'text', value: 'admin' },
    { type: 'password', value: 'admin123' },
  ]);
  await sleep(500);
  const sliderOk = await verifySlider(c);
  console.log('SLIDER VERIFIED', sliderOk);
  await sleep(500);
  await c.screenshot(EV + '/ui/01-login-filled.png');
  await clickButton(c, '登录');
  await sleep(6000);
  const info = await c.evaljs(() => ({
    url: location.href,
    bodyText: document.body.innerText.slice(0, 200),
    inputs: [...document.querySelectorAll('input')].length,
  }));
  console.log('AFTER LOGIN', JSON.stringify(info, null, 2));
  const ls = await getLocalStorage(c);
  console.log('LS KEYS', Object.keys(ls));
  const token = ls.accessToken || Object.values(ls).find((v) => typeof v === 'string' && v.startsWith('ey'));
  console.log('TOKEN', token ? token.slice(0, 20) + '...' : 'NONE');
  console.log('NET', JSON.stringify((await apiResponses(c)).map((r) => ({ u: r.url, s: r.status })), null, 2));
  await c.screenshot(EV + '/ui/02-after-login.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

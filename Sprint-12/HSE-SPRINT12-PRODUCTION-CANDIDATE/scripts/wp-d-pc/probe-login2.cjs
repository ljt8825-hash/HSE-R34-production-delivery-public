const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/auth/login');
  await sleep(4000);
  const info = await c.evaljs(() => ({
    url: location.href,
    inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, ph: i.placeholder })),
    text: document.body.innerText.slice(0, 200),
  }));
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

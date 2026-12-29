const { connect } = require('./cdp.cjs');
const EV = 'F:/hse-sprint12/evidence/wp-d-pc';

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:15823/');
  // wait for SPA: poll for either login input or app root
  await new Promise((r) => setTimeout(r, 4000));
  const info = await c.evaljs(() => ({
    url: location.href,
    title: document.title,
    bodyText: document.body.innerText.slice(0, 300),
    inputs: [...document.querySelectorAll('input')].map((i) => ({
      type: i.type, placeholder: i.placeholder, name: i.name,
    })),
    buttons: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean),
  }));
  console.log(JSON.stringify(info, null, 2));
  await c.screenshot(EV + '/ui/00-smoke-login.png');
  // dump network api responses
  console.log('NET', JSON.stringify(c.net.responses.filter((r) => r.url.includes('/api')), null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

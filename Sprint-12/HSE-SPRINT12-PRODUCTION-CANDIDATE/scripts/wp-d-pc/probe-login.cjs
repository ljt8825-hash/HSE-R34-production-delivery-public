const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => ({
    url: location.href,
    inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, ph: i.placeholder, id: i.id, cls: i.className })),
    buttons: [...document.querySelectorAll('button')].map((b) => ({ text: b.innerText.trim(), cls: b.className.slice(0, 60), disabled: b.disabled })),
    slider: [...document.querySelectorAll('[class*=slider],[class*=Slider],[class*=captcha],[class*=Captcha]')].map((e) => ({ cls: e.className, text: e.innerText.trim().slice(0, 30) })),
  }));
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

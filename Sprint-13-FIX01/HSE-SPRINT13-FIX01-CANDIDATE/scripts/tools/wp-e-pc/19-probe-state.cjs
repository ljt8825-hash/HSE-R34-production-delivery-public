const fs = require('fs'); const path = require('path');
const { attach, sleep, BASE, OUT } = require('./cdp-flow.cjs');
(async () => {
  const c = await attach();
  const wait = Number(process.argv[2] || 6000);
  await sleep(wait);
  const st = await c.evaluate(`({ href: location.href, title: document.title,
    inputs: Array.from(document.querySelectorAll('input')).map(x=>({type:x.type,ph:x.placeholder})),
    buttons: Array.from(document.querySelectorAll('button')).map(b=>(b.innerText||'').trim()).filter(Boolean).slice(0,30),
    text: (document.body.innerText||'').slice(0,400) })`);
  fs.writeFileSync(path.join(OUT, 'state-probe.json'), JSON.stringify(st, null, 2));
  console.log(JSON.stringify(st, null, 2).slice(0, 2500));
  await c.shot('state-probe.png');
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

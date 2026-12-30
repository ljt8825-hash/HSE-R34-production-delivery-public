// WP-E PC: in already-logged-in browser, open the three list pages, reload once, verify the closed records render.
const fs = require('fs'); const path = require('path');
const { attach, sleep, OUT, NET } = require('./cdp-helper.cjs');
const STAMP = '1798582722058';

(async () => {
  const c = await attach();
  const out = { stamp: STAMP, pages: [] };
  const targets = [
    { name: 'hazard', url: '/hazards/list', contains: '隐患闭环测试' },
    { name: 'accident', url: '/accidents', contains: '事故闭环测试' },
    { name: 'violation', url: '/site/violation/records', contains: '三违闭环测试' },
  ];
  for (const t of targets) {
    await c.navigate('http://127.0.0.1:5193' + t.url);
    await sleep(10000);
    await c.navigate('http://127.0.0.1:5193' + t.url); // refresh once
    await sleep(10000);
    const row = await c.evaluate(`(() => { const txt = document.body.innerText || ''; return { href: location.href, hasStamp: txt.includes('${STAMP}'), hasKeyword: txt.includes('${t.contains}'), snippet: txt.slice(0, 400) }; })()`);
    await c.shot(`verify-${t.name}-list.png`);
    out.pages.push({ ...t, ...row });
  }
  fs.writeFileSync(path.join(NET, 'browser-verify.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.pages.map(p => ({ name: p.name, href: p.href, hasStamp: p.hasStamp, hasKeyword: p.hasKeyword })), null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

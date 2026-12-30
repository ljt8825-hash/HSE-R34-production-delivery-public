const { attach, sleep, BASE } = require('./cdp-helper.cjs');
(async () => {
  const c = await attach();
  await c.navigate(BASE + '/site/violation/records');
  await sleep(10000);
  const probe = await c.evaluate(`(() => {
    const txt = document.body.innerText || '';
    const rows = Array.from(document.querySelectorAll('tr')).map(r => r.innerText).filter(Boolean);
    return { href: location.href, hasStamp: txt.includes('1798582722058'), hasKeyword: txt.includes('三违闭环测试'), rowCount: rows.length, rows: rows.slice(0, 10), tail: txt.slice(0, 500) };
  })()`);
  await c.shot('probe-violation.png');
  console.log(JSON.stringify(probe, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

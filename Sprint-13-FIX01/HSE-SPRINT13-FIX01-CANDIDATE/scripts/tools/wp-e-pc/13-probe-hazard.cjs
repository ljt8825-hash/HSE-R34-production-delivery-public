const { attach, sleep, BASE } = require('./cdp-helper.cjs');
(async () => {
  const c = await attach();
  const errs = [];
  c.ws.on('message', (ev) => { const m = JSON.parse(ev.toString());
    if (m.method === 'Runtime.exceptionThrown') errs.push({ type: 'exception', text: (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300) });
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errs.push({ type: m.params.type, text: m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300) });
  });
  await c.navigate(BASE + '/hazards/list');
  await sleep(10000);
  const probe = await c.evaluate(`({ href: location.href, text: (document.body.innerText||'').slice(0,300), hasMain: !!document.querySelector('.vben-layout, .ant-layout, main, [class*="layout"]') })`);
  await c.shot('probe-hazard-blank.png');
  console.log(JSON.stringify({ probe, errs: errs.slice(0, 20) }, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

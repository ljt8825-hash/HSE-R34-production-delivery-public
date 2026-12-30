const { connect, sleep, BASE, OUT } = require('./flow-e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate(BASE + '/hazards/list');
  await sleep(6000);
  const probe = await c.evaljs(() => ({
    href: location.href,
    rows: [...document.querySelectorAll('table tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText.trim()).filter(Boolean)),
    buttons: [...document.querySelectorAll('button')].map(b => b.innerText.trim()).filter(Boolean).slice(0, 40),
    inputs: [...document.querySelectorAll('.n-modal input, .n-drawer input')].map(i => i.placeholder),
  }));
  console.log(JSON.stringify(probe, null, 2));
  await c.screenshot('ui-flow-probe-hazard-list.png');
  c.c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

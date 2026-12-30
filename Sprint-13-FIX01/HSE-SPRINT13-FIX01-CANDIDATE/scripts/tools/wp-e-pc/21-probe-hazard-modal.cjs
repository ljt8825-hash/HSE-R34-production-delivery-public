const { connect, sleep, BASE, OUT } = require('./flow-e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate(BASE + '/hazards/list');
  await sleep(6000);
  await c.realClickByText('新增');
  await sleep(1500);
  const probe = await c.evaljs(() => ({
    modal: !!document.querySelector('.n-modal'),
    inputs: [...document.querySelectorAll('.n-modal input')].map(i => ({ ph: i.placeholder, type: i.type })),
    textareas: [...document.querySelectorAll('.n-modal textarea')].map(i => i.placeholder),
    selects: [...document.querySelectorAll('.n-modal .n-select, .n-modal .n-base-select')].map(s => s.innerText.trim().slice(0, 30)),
    buttons: [...document.querySelectorAll('.n-modal button')].map(b => b.innerText.trim()),
  }));
  console.log(JSON.stringify(probe, null, 2));
  await c.screenshot('ui-flow-probe-hazard-modal.png');
  c.c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

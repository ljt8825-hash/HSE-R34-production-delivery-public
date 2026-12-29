const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  const called = await c.evaljs(() => {
    const btns = [...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '新增');
    let inst = btns[0].__vueParentComponent;
    while (inst && !(inst.setupState && typeof inst.setupState.openCreate === 'function')) inst = inst.parent;
    if (!inst) return 'no-comp';
    inst.setupState.openCreate();
    return 'called';
  });
  await sleep(2000);
  const dump = await c.evaljs(() => {
    const dlg = document.querySelector('.n-modal');
    const labels = [...document.querySelectorAll('.n-modal label')].map((l) => l.innerText.trim()).filter(Boolean);
    const inputs = [...document.querySelectorAll('.n-modal input')].map((i) => ({ type: i.type, ph: i.placeholder }));
    const btns = [...document.querySelectorAll('.n-modal button')].map((b) => b.innerText.trim()).filter(Boolean);
    return { hasDlg: !!dlg, labels, inputs, btns, text: dlg ? dlg.innerText.slice(0, 300) : '' };
  });
  console.log('CALLED', called);
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/11-hazard-create-dialog.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { sleep, waitFor, clickButton } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/hazards/list');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add button');
  await clickButton(c, '新增');
  await sleep(2000);
  const dump = await c.evaljs(() => {
    const dlg = document.querySelector('[role=dialog],.n-modal, .n-drawer');
    const inputs = [...document.querySelectorAll('[role=dialog] input, .n-modal input')].map((i) => ({ type: i.type, ph: i.placeholder, name: i.name }));
    const labels = [...document.querySelectorAll('[role=dialog] label, .n-modal label')].map((l) => l.innerText.trim()).filter(Boolean);
    const btns = [...document.querySelectorAll('[role=dialog] button, .n-modal button')].map((b) => b.innerText.trim()).filter(Boolean);
    const selects = [...document.querySelectorAll('[role=dialog] .n-select, .n-modal .n-select')].map((s) => s.innerText.trim().slice(0, 30));
    return { hasDlg: !!dlg, labels, inputs, selects, btns, dlgText: dlg ? dlg.innerText.slice(0, 500) : '' };
  });
  console.log(JSON.stringify(dump, null, 2));
  await c.screenshot('F:/hse-sprint12/evidence/wp-d-pc/ui/11-hazard-create-dialog.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

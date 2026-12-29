const { connect } = require('./cdp.cjs');
const { sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1000);
  await E.fillByPlaceholder(c, '请输入事故标题', 'WP-D 测试标题', 'input');
  await sleep(300);
  const info = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    let found = null;
    for (let i = 0; i < 15 && inst; i++) {
      const ss = inst.setupState || {};
      if (ss.formModel) { found = { name: inst.type && (inst.type.name || inst.type.__name), title: ss.formModel.title, hasOnSubmit: typeof ss.onSubmit === 'function' }; break; }
      inst = inst.parent;
    }
    return { found, inputVal: inp && inp.value };
  });
  const btns = await c.evaljs(() => [...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '保存').map((b) => ({ vis: b.offsetParent !== null, inModal: !!b.closest('.n-modal, .n-drawer'), disabled: b.disabled })));
  console.log('SAVE BTNS', JSON.stringify(btns, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

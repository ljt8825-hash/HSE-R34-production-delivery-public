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
  const info = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    const chain = [];
    for (let i = 0; i < 20 && inst; i++) {
      const ss = inst.setupState || {};
      const keys = Object.keys(ss);
      chain.push({ name: inst.type && (inst.type.name || inst.type.__name), hasForm: keys.includes('formModel'), keys: keys.slice(0, 15) });
      inst = inst.parent;
    }
    return chain;
  });
  // read formModel before typing
  const before = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    for (let i = 0; i < 20 && inst; i++) { const ss = inst.setupState || {}; if (ss.formModel) return { title: ss.formModel.title }; inst = inst.parent; }
    return null;
  });
  console.log('BEFORE', JSON.stringify(before));
  console.log('TYPE', await E.typeIntoPlaceholder(c, '请输入事故标题', 'WP-D 测试标题', 'input'));
  const after = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    for (let i = 0; i < 20 && inst; i++) { const ss = inst.setupState || {}; if (ss.formModel) return { title: ss.formModel.title, inputVal: inp.value }; inst = inst.parent; }
    return null;
  });
  console.log('AFTER', JSON.stringify(after));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

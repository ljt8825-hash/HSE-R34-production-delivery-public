const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    const indexComp = handle.__vueParentComponent.parent;
    indexComp.setupState.checkPass();
  });
  await sleep(600);
  const dump = await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    const indexComp = handle.__vueParentComponent.parent;
    const ss = indexComp.setupState;
    // walk up to find form model
    let p = indexComp.parent;
    const chain = [];
    for (let i = 0; i < 8 && p; i++) { chain.push(p.type && (p.type.name || p.type.__name) || 'anon'); p = p.parent; }
    return { modelValue: ss.modelValue, statePass: ss.state.isPassing, chain };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

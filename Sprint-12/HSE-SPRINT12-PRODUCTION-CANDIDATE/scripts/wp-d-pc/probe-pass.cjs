const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    const actionComp = handle.__vueParentComponent;
    const indexComp = actionComp.parent;
    const ss = indexComp.setupState;
    ss.checkPass();
    return {
      state: JSON.parse(JSON.stringify(ss.state || {})),
      modelValue: ss.modelValue,
    };
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

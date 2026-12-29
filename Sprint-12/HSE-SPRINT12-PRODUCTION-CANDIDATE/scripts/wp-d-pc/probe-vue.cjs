const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    let inst = handle && handle.__vueParentComponent;
    const out = [];
    let depth = 0;
    while (inst && depth < 6) {
      const name = inst.type && (inst.type.name || inst.type.__name || (inst.type.setup && 'anon'));
      const keys = inst.setupState ? Object.keys(inst.setupState) : [];
      out.push({ depth, name, keys: keys.slice(0, 20) });
      inst = inst.parent;
      depth++;
    }
    return out;
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

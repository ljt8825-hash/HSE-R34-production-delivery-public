const { connect } = require('./cdp.cjs');
const { sleep } = require('./flow.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const btns = [...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '新增');
    const out = { count: btns.length };
    if (btns[0]) {
      let inst = btns[0].__vueParentComponent;
      const chain = [];
      for (let i = 0; i < 10 && inst; i++) {
        const ss = inst.setupState || {};
        chain.push({ name: inst.type && (inst.type.name || inst.type.__name) || 'anon', hasOpenCreate: typeof ss.openCreate === 'function', keys: Object.keys(ss).slice(0, 12) });
        inst = inst.parent;
      }
      out.chain = chain;
    }
    return out;
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

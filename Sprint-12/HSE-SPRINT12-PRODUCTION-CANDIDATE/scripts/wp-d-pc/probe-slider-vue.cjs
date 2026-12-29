const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  const dump = await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    const actionComp = handle.__vueParentComponent;
    const indexComp = actionComp.parent;
    const ss = indexComp.setupState;
    const actionEl = ss.actionRef && ss.actionRef.value;
    const info = {
      state: JSON.parse(JSON.stringify(ss.state || {})),
      actionRefValue: !!actionEl,
      actionElHasGetStyle: !!(actionEl && typeof actionEl.getStyle === 'function'),
      actionElHasGetEl: !!(actionEl && typeof actionEl.getEl === 'function'),
      exposedKeys: actionEl ? Object.keys(actionEl) : [],
    };
    if (actionEl && typeof actionEl.getStyle === 'function') {
      try { info.style = actionEl.getStyle() ? actionEl.getStyle().cssText || actionEl.getStyle().left : 'undef'; } catch (e) { info.styleErr = String(e); }
    }
    return info;
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

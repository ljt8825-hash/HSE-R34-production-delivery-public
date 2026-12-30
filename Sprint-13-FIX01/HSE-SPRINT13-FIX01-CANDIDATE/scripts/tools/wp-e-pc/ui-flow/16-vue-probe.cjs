const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await new Promise(r => setTimeout(r, 3000));
  const dump = await c.evaljs(() => {
    const btns = [...document.querySelectorAll('table tbody tr button')].map(x => x.innerText.trim());
    const b = [...document.querySelectorAll('table tbody tr button')].find(x => x.innerText.trim() === '查看');
    if (!b) return { btns, note: 'no 查看' };
    let comp = b.__vueParentComponent; const out = []; let depth = 0;
    while (comp && depth < 12) {
      const props = comp.props || {};
      out.push({ depth, name: comp.type && (comp.type.name || comp.type.__name || comp.type.__file), propKeys: Object.keys(props), row: props.row ? { id: props.row.id, status: props.row.status } : null });
      comp = comp.parent; depth++;
    }
    return { btns, out };
  });
  console.log(JSON.stringify(dump, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

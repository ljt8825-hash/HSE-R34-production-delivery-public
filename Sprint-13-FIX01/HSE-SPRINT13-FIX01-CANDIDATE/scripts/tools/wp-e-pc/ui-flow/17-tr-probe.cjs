const { connect } = require('./cdp.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate(E.BASE + '/accidents');
  await new Promise(r => setTimeout(r, 3000));
  const dump = await c.evaljs(() => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    const data = [...document.querySelectorAll('table tbody tr')].map((tr, i) => ({
      i, cells: tr.querySelectorAll('td').length, btns: [...tr.querySelectorAll('button')].map(b => b.innerText.trim()),
      txt: tr.innerText.replace(/\s+/g, ' ').slice(0, 50),
    }));
    // recover grid records ordered
    let comp = [...document.querySelectorAll('button')][0].__vueParentComponent;
    let grid = null, depth = 0;
    while (comp && depth < 12) { if (comp.props && comp.props.data && Array.isArray(comp.props.data)) { grid = comp.props.data; break; } comp = comp.parent; depth++; }
    const recs = grid ? grid.map(r => ({ id: r.id, status: r.status, title: (r.title || r.description || '').slice(0, 24) })) : null;
    return { data, recs };
  });
  console.log(JSON.stringify(dump, null, 2));
  c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/site/violation/records');
  await waitFor(c, () => [...document.querySelectorAll('table tbody tr')].some(t => t.querySelector('button')), 15000, 'list');
  await sleep(1200);
  const dump = await c.evaljs(() => {
    const btns = [...document.querySelectorAll('table tbody tr button')].filter(b => b.innerText.trim() === '整改');
    return btns.map((b, i) => {
      let comp = b.__vueParentComponent;
      let row = null;
      let depth = 0;
      while (comp && depth < 12) {
        const props = comp.props || {};
        if (props.row && (props.row.id != null)) { row = { id: props.row.id, status: props.row.status, description: (props.row.description||'').slice(0,30) }; break; }
        comp = comp.parent; depth++;
      }
      const tr = b.closest('tr');
      return { i, row, trCells: [...tr.querySelectorAll('td')].map(td=>td.innerText.trim().slice(0,15)) };
    });
  });
  console.log(JSON.stringify(dump, null, 2));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

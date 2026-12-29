const { connect } = require('./cdp.cjs');
const fs = require('fs');
const { EV, sleep } = require('./flow.cjs');
const E = require('./e2e.cjs');

const USER = process.argv[2];
const PASS = process.argv[3] || 'admin123';
const OUT = EV + '/perm-' + USER + '.json';

async function getToken(c) {
  return c.evaljs(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.includes('core-access')) { try { return JSON.parse(localStorage.getItem(k)).accessToken || ''; } catch {} }
    }
    return '';
  });
}

async function api(c, token, path) {
  const r = await c.evaljs(async (p, t) => {
    const r = await fetch(p, { headers: { Authorization: 'Bearer ' + t } });
    let body = await r.text();
    return { status: r.status, body: body.slice(0, 800) };
  }, [path, token]);
  return r;
}

(async () => {
  const c = await connect();
  await c.evaljs(() => localStorage.clear());
  await E.ensureLogin(c, USER, PASS);
  await sleep(1800);
  const token = await getToken(c);
  const menus = await c.evaljs(() => [...document.querySelectorAll('.n-menu-item-content, .vben-menu-item, .n-sub-menu .n-sub-menu-title')].map((m) => m.innerText.trim()).filter(Boolean));
  const me = await c.evaljs(() => ({ url: location.href, body: document.body.innerText.slice(0, 120) }));
  const endpoints = ['/api/auth/codes', '/api/core/menus', '/api/core/users', '/api/core/roles', '/api/hse/employee/employees/selector'];
  const results = {};
  for (const ep of endpoints) results[ep] = await api(c, token, ep);
  const out = { user: USER, login: me, menus: [...new Set(menus)], api: results, exceptions: c.exceptions.map(e => e.exception && e.exception.description) };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await c.screenshot(EV + '/ui/perm-' + USER + '.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

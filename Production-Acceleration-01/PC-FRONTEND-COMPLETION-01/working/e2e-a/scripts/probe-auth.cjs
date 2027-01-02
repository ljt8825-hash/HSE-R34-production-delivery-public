'use strict';
(async () => {
  const rr = await fetch('http://127.0.0.1:5800/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'pcfe20270102a_admin', password: '[REDACTED_LOCAL_TEST_PASSWORD]' }) });
  const token = (await rr.json()).data.token;
  for (const p of ['/api/user/info', '/api/auth/codes']) {
    const r = await fetch('http://127.0.0.1:5800' + p, { headers: { Authorization: `Bearer ${token}` } });
    console.log(p, r.status, (await r.text()).slice(0, 200));
  }
})();

const fs = require('fs');
const http = require('http');
const EVID = 'F:/hse-sprint11/evidence/wp-c-pc';
const h = JSON.parse(fs.readFileSync(EVID + '/login-admin.json', 'utf8'));
const token = (h.data || h).accessToken;

function g(p) {
  return new Promise((resolve) => {
    const q = http.request({ host: '127.0.0.1', port: 15812, path: p, headers: { Authorization: 'Bearer ' + token } }, (res) => {
      let b = '';
      res.on('data', (c) => b += c);
      res.on('end', () => {
        let j; try { j = JSON.parse(b); } catch { j = { raw: b }; }
        const l = (j.data && j.data.list) || [];
        console.log(p, '->', res.statusCode, 'count=', l.length);
        l.slice(0, 5).forEach((x) => console.log('  ', JSON.stringify({ id: x.id, status: x.status, title: x.title || x.description || x.violationType || x.no })));
        resolve({ status: res.statusCode, j });
      });
    });
    q.on('error', (e) => console.log(p, 'ERR', e.message));
    q.end();
  });
}

(async () => {
  const a = await g('/api/accidents');
  const v = await g('/api/violations');
  fs.writeFileSync(EVID + '/accidents-list.json', JSON.stringify(a.j, null, 2));
  fs.writeFileSync(EVID + '/violations-list.json', JSON.stringify(v.j, null, 2));
})();

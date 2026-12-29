const fs = require('fs');
const login = JSON.parse(fs.readFileSync('F:/hse-sprint11/evidence/wp-c-pc/login-admin.json', 'utf8'));
const token = login.data ? login.data.accessToken : login.accessToken;
const http = require('http');
const paths = ['/api/core/users', '/api/users', '/api/auth/me', '/api/hazards', '/api/menus'];
for (const p of paths) {
  const req = http.request({ host: '127.0.0.1', port: 15812, path: p, method: 'GET', headers: { Authorization: 'Bearer ' + token } }, (res) => {
    let body = '';
    res.on('data', (c) => body += c);
    res.on('end', () => {
      console.log(p, '->', res.statusCode, body.slice(0, 160));
    });
  });
  req.on('error', (e) => console.log(p, 'ERR', e.message));
  req.end();
}

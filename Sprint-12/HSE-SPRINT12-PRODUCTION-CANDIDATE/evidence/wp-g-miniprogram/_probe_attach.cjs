const http = require('http');
const fs = require('fs');
const path = require('path');
const BASE = '127.0.0.1';
const PORT = 15826;
const OUT = 'F:/hse-sprint12/evidence/wp-g-miniprogram';

function raw(method, p, { token, headers, body } = {}) {
  return new Promise((resolve) => {
    const h = Object.assign({}, headers || {});
    if (token) h['Authorization'] = 'Bearer ' + token;
    const r = http.request({ host: BASE, port: PORT, path: p, method, headers: h, body, timeout: 15000 }, (res) => {
      let c = '';
      res.on('data', (x) => (c += x));
      res.on('end', () => { let j = c; try { j = JSON.parse(c); } catch (_) {} resolve({ status: res.statusCode, body: j }); });
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: -1, error: e.message }));
    if (body) r.write(body);
    r.end();
  });
}

async function login() {
  const r = await raw('POST', '/api/auth/login', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'sprint10_admin', password: '[REDACTED_SYNTHETIC_TEST_VALUE]' }) });
  return r.body && r.body.data && (r.body.data.accessToken || r.body.data.token);
}

// 1x1 透明 PNG（魔数 + 最小 IHDR/IDAT/IEND），合法可过魔数校验
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const results = {};
  const token = await login();
  results.login = token ? 'OK' : 'FAIL';

  // 无 token 访问附件
  results.attach_no_token = await raw('GET', '/api/mobile/v1/attachments/1/url');

  // multipart 上传
  const boundary = '----sp12mp' + Math.random().toString(16).slice(2);
  const parts = [];
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="slot"\r\n\r\nscene\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="probe.png"\r\nContent-Type: image/png\r\n\r\n`));
  parts.push(PNG);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  const body = Buffer.concat(parts);
  results.attach_upload = await raw('POST', '/api/mobile/v1/attachments/', {
    token,
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
    body,
  });

  const id = results.attach_upload.body && results.attach_upload.body.data && results.attach_upload.body.data.attachmentId;
  if (id) {
    results.attach_url = await raw('GET', `/api/mobile/v1/attachments/${id}/url`, { token });
  }
  // 不存在附件
  results.attach_url_missing = await raw('GET', '/api/mobile/v1/attachments/999999/url', { token });

  fs.writeFileSync(path.join(OUT, 'attach-contract-results.json'), JSON.stringify(results, null, 2));
  for (const [k, v] of Object.entries(results)) console.log(k, '->', v.status, v.body && v.body.errorCode || '');
  process.exit(0);
})();

const http = require('http');
const fs = require('fs');
const path = require('path');
const BASE = '127.0.0.1';
const PORT = 15826;
const OUT = 'F:/hse-sprint12/evidence/wp-g-miniprogram';

function req(method, path, opts = {}) {
  return new Promise((resolve) => {
    const headers = {};
    let body = null;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    if (opts.token) headers['Authorization'] = 'Bearer ' + opts.token;
    const r = http.request({ host: BASE, port: PORT, path, method, headers, body, timeout: 15000 }, (res) => {
      let chunks = '';
      res.on('data', (c) => (chunks += c));
      res.on('end', () => {
        let parsed = chunks;
        try { parsed = JSON.parse(chunks); } catch (_) { /* keep raw */ }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    r.on('timeout', () => { r.destroy(new Error('timeout')); });
    r.on('error', (e) => resolve({ status: -1, error: e.message }));
    if (body) r.write(body);
    r.end();
  });
}

(async () => {
  const results = {};
  // 1. 无 token 访问受保护 mobile/v1 路径
  results.me_no_token = await req('GET', '/api/mobile/v1/me');
  // 2. 无效 token
  results.me_bad_token = await req('GET', '/api/mobile/v1/me', { token: 'not-a-jwt' });
  // 3. wechat-auth/login 缺 code（契约级；真实 wx.code 无法离线取得）
  results.wx_login_empty_code = await req('POST', '/api/wechat-auth/login', { body: { code: '' } });
  // 4. wechat-auth/bind 缺参数
  results.wx_bind_missing = await req('POST', '/api/wechat-auth/bind', { body: {} });
  // 5. wechat-auth/refresh 非法 refreshToken
  results.wx_refresh_bad = await req('POST', '/api/wechat-auth/refresh', { body: { refreshToken: 'bad-refresh-token' } });
  // 6. PC 账号登录（用于换取受保护路径探测的 JWT，隔离库）
  results.pc_login = await req('POST', '/api/auth/login', { body: { username: 'sprint10_admin', password: '[REDACTED_SYNTHETIC_TEST_VALUE]' } });

  const token = results.pc_login && results.pc_login.body && results.pc_login.body.data && (results.pc_login.body.data.accessToken || results.pc_login.body.data.token);
  if (token) {
    results.me_with_token = await req('GET', '/api/mobile/v/me'.replace('/v/', '/v1/'), { token });
    results.menus_with_token = await req('GET', '/api/mobile/v1/menus', { token });
    results.summary_with_token = await req('GET', '/api/mobile/v1/summary', { token });
    results.hazard_list_with_token = await req('GET', '/api/mobile/v1/hazard/list', { token });
    results.inbox_with_token = await req('GET', '/api/mobile/v1/inbox', { token });
  }
  fs.writeFileSync(path.join(OUT, 'http-contract-results.json'), JSON.stringify(results, null, 2));
  for (const [k, v] of Object.entries(results)) {
    const ec = v.body && v.body.errorCode;
    console.log(k, '->', v.status, ec || '');
  }
  process.exit(0);
})();

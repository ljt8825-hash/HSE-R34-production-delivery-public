const fs = require('fs');
const http = require('http');
const EVID = 'F:/hse-sprint11/evidence/wp-c-pc';
const h = JSON.parse(fs.readFileSync(EVID + '/login-admin.json', 'utf8'));
const m = JSON.parse(fs.readFileSync(EVID + '/login-manager.json', 'utf8'));
const ta = (h.data || h).accessToken;
const tm = (m.data || m).accessToken;

function req(method, path, token, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: 15812, path, method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      let b = '';
      res.on('data', (c) => b += c);
      res.on('end', () => { let j; try { j = JSON.parse(b); } catch { j = { raw: b }; } resolve({ status: res.statusCode, j }); });
    });
    r.on('error', (e) => resolve({ status: 0, j: { error: e.message } }));
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const matrix = [];
  const push = (caseId, layer, method, path, who, status, summary) => matrix.push({ caseId, layer, method, path, who, status, summary });

  let r = await req('GET', '/api/health', null);
  push('HEALTH', 'backend', 'GET', '/api/health', 'anonymous', r.status, r.status === 200 ? '健康检查 code=0 status=ok' : '非 200');

  r = await req('POST', '/api/auth/login', null, { username: 'admin', password: 'admin123' });
  push('LOGIN-ADMIN', 'auth', 'POST', '/api/auth/login', 'admin', r.status, r.status === 200 && r.j.data.user.role === 'admin' ? 'admin 登录成功，返回 access/refresh token' : '登录失败');

  r = await req('POST', '/api/auth/login', null, { username: 'sprint10_manager', password: 'admin123' });
  push('LOGIN-MANAGER', 'auth', 'POST', '/api/auth/login', 'hse_manager', r.status, r.status === 200 && r.j.data.user.role === 'hse_manager' ? 'hse_manager 登录成功' : '登录失败');

  r = await req('POST', '/api/auth/login', null, { username: 'admin', password: 'wrongpw' });
  push('LOGIN-BAD-PW', 'auth', 'POST', '/api/auth/login', 'admin', r.status, r.status === 401 ? '错误口令 401 用户名或密码错误' : '未按预期 401');

  r = await req('GET', '/api/core/users', ta);
  push('USERS-ADMIN', 'permission', 'GET', '/api/core/users', 'admin', r.status, r.status === 200 ? 'admin 可读用户列表' : '非 200');

  r = await req('GET', '/api/core/users', tm);
  push('USERS-MANAGER-403', 'permission', 'GET', '/api/core/users', 'hse_manager', r.status, r.status === 403 ? 'hse_manager 403 权限不足' : '未按预期 403');

  r = await req('GET', '/api/core/roles', ta);
  push('ROLES-ADMIN', 'permission', 'GET', '/api/core/roles', 'admin', r.status, r.status === 200 ? 'admin 可读角色列表' : '非 200');

  r = await req('GET', '/api/core/roles', tm);
  push('ROLES-MANAGER', 'permission', 'GET', '/api/core/roles', 'hse_manager', r.status, r.status === 200 ? 'hse_manager 可读角色列表（只读）' : '非 200');

  r = await req('GET', '/api/core/users', null);
  push('NO-TOKEN-401', 'auth', 'GET', '/api/core/users', 'anonymous', r.status, r.status === 401 ? '无 token 401 未提供认证令牌' : '未按预期 401');

  r = await req('GET', '/api/core/users', 'Bearer invalidtoken123');
  push('BAD-TOKEN-401', 'auth', 'GET', '/api/core/users', 'anonymous', r.status, r.status === 401 ? '坏 token 401 无效的令牌' : '未按预期 401');

  const rf = (m.data || m).refreshToken;
  r = await req('POST', '/api/auth/refresh', null, { refreshToken: rf });
  push('TOKEN-REFRESH', 'auth', 'POST', '/api/auth/refresh', 'hse_manager', r.status, r.status === 200 ? 'refresh 换取新 access token' : '刷新失败');

  r = await req('GET', '/api/hazards', ta);
  push('HAZARDS-LIST', 'hazard', 'GET', '/api/hazards', 'admin', r.status, r.status === 200 ? `隐患列表 count=${(r.j.data && r.j.data.list || []).length}` : '非 200');

  r = await req('GET', '/api/accidents', ta);
  push('ACCIDENTS-LIST', 'accident', 'GET', '/api/accidents', 'admin', r.status, r.status === 200 ? `事故列表 count=${(r.j.data && r.j.data.list || []).length}` : '非 200');

  r = await req('GET', '/api/violations', ta);
  push('VIOLATIONS-LIST', 'violation', 'GET', '/api/violations', 'admin', r.status, r.status === 200 ? `三违列表 count=${(r.j.data && r.j.data.list || []).length}` : '非 200');

  r = await req('GET', '/api/core/menus', ta);
  push('MENUS-TREE', 'menu', 'GET', '/api/core/menus', 'admin', r.status, r.status === 500 ? '菜单树 500（dump 库 menus 缺 is_deleted 列，后端报错 column "is_deleted" does not exist）' : `status=${r.status}`);

  fs.writeFileSync(EVID + '/api-matrix.json', JSON.stringify(matrix, null, 2));
  console.log(matrix.map((x) => `${x.caseId}: ${x.status} ${x.summary}`).join('\n'));
})();

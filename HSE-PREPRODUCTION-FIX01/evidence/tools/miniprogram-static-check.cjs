'use strict';

/**
 * Mini-program TypeScript syntax check + unified request adapter unit test.
 * Uses existing TypeScript compiler from the code worktree; no new dependencies.
 */
const fs = require('fs');
const path = require('path');
const ts = require('F:/hse-preproduction-fix01/worktrees/code/server/node_modules/typescript');

const MP = 'F:/hse-preproduction-fix01/worktrees/code/miniprogram-preproduction-02/miniprogram';
const TMP = 'F:/hse-preproduction-fix01/tmp/mp-adapter-test';
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
}

// 1) Syntax transpile every TS file (WeChat DevTools compiles the TS, no full API typings in repo).
let tsFiles = 0;
let syntaxErrors = 0;
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (ent.name.endsWith('.ts') && !ent.name.endsWith('.d.ts')) {
      tsFiles++;
      const src = fs.readFileSync(full, 'utf8');
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, strict: true },
        reportDiagnostics: true,
        fileName: full,
      });
      const errors = (out.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
      if (errors.length) {
        syntaxErrors += errors.length;
        console.log('SYNTAX_ERROR ' + full + ' :: ' + errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '));
      }
    }
  }
}
walk(MP);
check('mini_typescript_syntax_all_files', syntaxErrors === 0, { files: tsFiles, errors: syntaxErrors });

// 2) Transpile adapter modules to CommonJS and require with wx stub.
for (const rel of ['utils/config.ts', 'utils/session.ts', 'utils/request.ts']) {
  const src = fs.readFileSync(path.join(MP, rel), 'utf8');
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
  const dest = path.join(TMP, rel.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out.outputText, 'utf8');
}

const calls = { request: [], upload: [], download: [], storage: {} };
global.wx = {
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getStorageSync: (k) => calls.storage[k],
  setStorageSync: (k, v) => { calls.storage[k] = v; },
  removeStorageSync: (k) => { delete calls.storage[k]; },
  reLaunch: () => {},
  request: (opts) => {
    calls.request.push(opts);
    if (opts.url.includes('/attachments/42/url')) {
      opts.success({ statusCode: 200, data: { success: true, data: { url: 'http://127.0.0.1:5698/signed' } } });
    } else if (opts.url.includes('/attachments/legacy/fld_legacy_1/url')) {
      opts.success({ statusCode: 200, data: { success: true, data: { url: 'http://127.0.0.1:5698/signed-legacy' } } });
    } else {
      opts.success({ statusCode: 200, data: { success: true, data: { items: [{ id: 1 }] } } });
    }
  },
  uploadFile: (opts) => {
    calls.upload.push(opts);
    opts.success({ statusCode: 201, data: JSON.stringify({ success: true, data: { attachmentId: '42' } }) });
  },
  downloadFile: (opts) => {
    calls.download.push(opts);
    opts.success({ statusCode: 200, tempFilePath: '/tmp/mock-photo.png' });
  },
};
global.getCurrentPages = () => [];
calls.storage['hse_mp_session'] = { token: 'local-test-token', expiresAt: Date.now() + 3600000, employee: { employee_code: 'E9003' } };

const adapter = require(path.join(TMP, 'utils', 'request.js'));

(async () => {
  check('map_me_to_v1', adapter.toUnifiedApiPath('/api/mobile/me') === '/api/mobile/v1/me');
  check('map_password_to_v1_account', adapter.toUnifiedApiPath('/api/mobile/auth/password') === '/api/mobile/v1/account/password');
  check('map_v1_unchanged', adapter.toUnifiedApiPath('/api/mobile/v1/attachments') === '/api/mobile/v1/attachments');

  const list = await adapter.request('/api/mobile/hazard/list?scope=mine');
  const listCall = calls.request[calls.request.length - 1];
  check('request_uses_v1_and_flattens_data',
    listCall.url.endsWith('/api/mobile/v1/hazard/list?scope=mine') && listCall.header.Authorization === 'Bearer local-test-token' && Array.isArray(list.data.items) && list.data.items[0].id === 1,
    { url: listCall.url, items: list.data.items });

  const uploaded = await adapter.uploadPhoto('/tmp/photo.png');
  const upCall = calls.upload[calls.upload.length - 1];
  check('upload_photo_returns_attachment_id', uploaded === '42' && upCall.url.endsWith('/api/mobile/v1/attachments') && upCall.name === 'file', { uploaded, url: upCall.url });

  const dl = await adapter.downloadPhoto('42');
  const urlCall = calls.request[calls.request.length - 1];
  const dlCall = calls.download[calls.download.length - 1];
  check('download_numeric_uses_attachment_url_and_no_auth_to_cos',
    dl === '/tmp/mock-photo.png' && urlCall.url.endsWith('/api/mobile/v1/attachments/42/url') && dlCall.url === 'http://127.0.0.1:5698/signed' && !dlCall.header,
    { dl, url: urlCall.url, downloadUrl: dlCall.url });

  const dlLegacy = await adapter.downloadPhoto('fld_legacy_1');
  const legacyCall = calls.request[calls.request.length - 1];
  check('download_legacy_uses_legacy_mapping_route',
    dlLegacy === '/tmp/mock-photo.png' && legacyCall.url.endsWith('/api/mobile/v1/attachments/legacy/fld_legacy_1/url'),
    { dlLegacy, url: legacyCall.url });

  // Auth helper transpile + mock wx.login → wechat-auth login/bind.
  for (const rel of ['utils/auth.ts']) {
    const src = fs.readFileSync(path.join(MP, rel), 'utf8');
    const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
    const dest = path.join(TMP, rel.replace(/\.ts$/, '.js'));
    fs.writeFileSync(dest, out.outputText, 'utf8');
  }
  global.wx.login = (opts) => opts.success({ code: 'mock:new' });
  const auth = require(path.join(TMP, 'utils', 'auth.js'));
  let loginSeen = null;
  calls.request.length = 0;
  global.wx.request = (opts) => {
    calls.request.push(opts);
    loginSeen = opts.data || {};
    opts.success({ statusCode: 200, data: { success: true, data: { bound: false, bindTicket: 'ticket-local-test' } } });
  };
  const login = await auth.wechatLogin();
  check('mini_wechat_login_requests_bind_ticket',
    login.bound === false && login.bindTicket === 'ticket-local-test' && loginSeen.code === 'mock:new' && calls.request[0].url.endsWith('/api/wechat-auth/login'),
    { bound: login.bound, url: calls.request[0].url, codeSent: loginSeen && loginSeen.code });
  const bindSeen = [];
  // completeLogin calls /v1/me; return employee profile for it.
  global.wx.request = (opts) => {
    bindSeen.push({ url: opts.url, body: opts.data || null });
    if (opts.url.endsWith('/api/mobile/v1/me')) {
      opts.success({ statusCode: 200, data: { success: true, employee: { employeeCode: 'E9003', employeeName: '预演新绑定员工', department: '安环部', role: 'employee' } } });
    } else {
      opts.success({ statusCode: 200, data: { success: true, data: { token: 't-bind', expiresIn: 7200, bound: true, employeeCode: 'E9003' } } });
    }
  };
  const bindData = await auth.bindEmployee('ticket-local-test', '13900009003', 'Preprod!2026Local');
  const session = await auth.completeLogin(bindData);
  void session;
  check('mini_bind_then_v1_me_persists_server_employee',
    bindSeen[0].url.endsWith('/api/wechat-auth/bind') && bindSeen[0].body.username === '13900009003' && bindSeen[1].url.endsWith('/api/mobile/v1/me') && calls.storage['hse_mp_session'].employee.employee_code === 'E9003' && calls.storage['hse_mp_session'].employee.role === 'employee',
    { calls: bindSeen.map((x) => x.url), employee: calls.storage['hse_mp_session'].employee });

  const failed = results.filter((r) => !r.ok);
  console.log(`SUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error('FATAL', e && e.stack ? e.stack : e); process.exitCode = 2; });



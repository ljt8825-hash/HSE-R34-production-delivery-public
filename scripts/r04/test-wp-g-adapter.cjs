/**
 * WP-G 契约测试：真实 TS 转译（config/session/request/api/client/mobileV1Domains/
 * mobileV1ThreeViolations/v1PageAdapter），wx 模拟层驱动（同 WP-B 机制，非手工复刻 mock）。
 * 运行: node scripts/r04/test-wp-g-adapter.cjs
 */
'use strict'
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const TS_ROOT = path.resolve(__dirname, '../../miniprogram/miniprogram');
const FILES = [
  'utils/config.ts', 'utils/session.ts', 'utils/request.ts', 'utils/api.ts',
  'api/client.ts', 'api/mobileV1Domains.ts', 'api/mobileV1ThreeViolations.ts', 'api/v1PageAdapter.ts',
];

function loadTypeScript() {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'server', 'node_modules', 'typescript'),
    'G:/hse-dashboard/安全看板vben/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript',
    'typescript',
  ];
  for (const c of candidates) { try { return require(c); } catch (_e) { /* next */ } }
  throw new Error('未找到 typescript 模块');
}
const ts = loadTypeScript();

const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpg-'));
for (const rel of FILES) {
  const srcPath = path.join(TS_ROOT, rel);
  const out = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const dest = path.join(buildDir, rel.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out.outputText);
}
for (const k of Object.keys(require.cache)) { if (k.startsWith(buildDir)) delete require.cache[k]; }

// wx 模拟层（同 WP-B：记录请求 + 内存存储）
const storage = new Map();
const wx = {
  _requests: [],
  request(opts) { wx._requests.push(opts); setTimeout(() => opts.success({ statusCode: 200, data: { success: true, code: 0, data: { echo: true } } }), 0); },
  uploadFile(opts) { setTimeout(() => opts.success({ statusCode: 201, data: JSON.stringify({ success: true, code: 0, data: { attachmentId: 'att_1' } }) }), 0); },
  getStorageSync: (k) => storage.get(k), setStorageSync: (k, v) => storage.set(k, v), removeStorageSync: (k) => storage.delete(k),
  navigateTo: () => {}, reLaunch: () => {}, showToast: () => {},
};
global.wx = wx;

const tv = require(path.join(buildDir, 'api', 'mobileV1ThreeViolations.js'));
const ad = require(path.join(buildDir, 'api', 'v1PageAdapter.js'));

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await test('G-11 三违封装真实转译可加载（submit/list/review 三函数）', async () => {
    for (const f of ['submitThreeViolation', 'listThreeViolations', 'reviewThreeViolation']) {
      assert.strictEqual(typeof tv[f], 'function', f + ' 缺失')
    }
  })
  await test('G-12 三违封装静态边界：走 request() 无 wx.request（剥离注释后）、无本地权限推断、C-03 声明', async () => {
    const raw = fs.readFileSync(path.join(TS_ROOT, 'api/mobileV1ThreeViolations.ts'), 'utf8')
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '') // 剥离注释后检查代码
    assert(!codeOnly.includes('wx.request'), '代码中不得出现 wx.request 直调')
    assert(!/role\s*==|isAdmin/.test(codeOnly))
    assert(/C-03/.test(raw))
  })
  await test('G-13 适配层：36 个旧端点全量登记且三态齐全', async () => {
    assert.strictEqual(ad.PAGE_API_MAPPING.length, 36)
    const statuses = new Set(ad.PAGE_API_MAPPING.map((m) => m.status))
    for (const s of ['READY', 'BLOCKED_GATE', 'NO_CONTRACT']) assert(statuses.has(s), '缺 ' + s)
    for (const m of ad.PAGE_API_MAPPING.filter((m) => m.status === 'NO_CONTRACT')) assert.strictEqual(m.blockedBy, 'PRODUCT_DECISION')
  })
  await test('G-14 BLOCKED_GATE 调用 → 受控错误（403 RULE_PENDING_*），不触达网络', async () => {
    const r = await ad.adaptLegacyCall('/api/mobile/patrol/submit', {})
    assert.strictEqual(r.ok, false); assert.strictEqual(r.status, 403)
    assert(/RULE_PENDING_/.test(r.errorCode))
    assert.strictEqual(wx._requests.length, 0, 'BLOCKED 调用不得发出任何网络请求')
    const r2 = await ad.adaptLegacyCall('/api/mobile/hazard/rectify', { hazardId: 'h1' })
    assert.strictEqual(r2.ok, false); assert(/C-03/.test(r2.errorCode + r2.message))
  })
  await test('G-15 NO_CONTRACT → PRODUCT_DECISION；未登记端点 → 404', async () => {
    const r = await ad.adaptLegacyCall('/api/mobile/inbox')
    assert.strictEqual(r.ok, false); assert(/PRODUCT_DECISION/.test(r.errorCode))
    const r2 = await ad.adaptLegacyCall('/api/mobile/not_registered_at_all')
    assert.strictEqual(r2.status, 404)
  })
  await test('G-16 READY 项语义正确：认证/附件引导走既有通道', async () => {
    const r = await ad.adaptLegacyCall('/api/mobile/auth/login')
    assert.strictEqual(r.status, 501); assert.strictEqual(r.errorCode, 'USE_EXISTING_CHANNEL')
  })
  await test('G-17 适配层复用 B 线五域（零第二套认证/请求实现）', async () => {
    const src = fs.readFileSync(path.join(TS_ROOT, 'api/v1PageAdapter.ts'), 'utf8')
    assert(src.includes("from './mobileV1Domains'"))
    assert(!src.includes('wx.request'))
    assert(!src.includes('refreshToken'))
  })

  console.log(`SUMMARY WP-G: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()

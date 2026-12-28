#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX01 WP-B：生产环境变量模板与代码实际读取名称一致性专项测试（纯 Node，零 DB/网络）
 *
 * 证明：
 * 1. 模板中全部业务写开关仅为代码实际读取的 4 个正式开关且显式 =false，无旧变量/错误名残留激活。
 * 2. 模板 HTTPS 开关为 HSE_ENFORCE_HTTPS=true，与 productionSecurity.js 实际读取一致。
 * 3. 隐患主表 HAZARD_MASTER_TABLE 默认空（未批准），R04_ORG_MAPPING_TABLE 默认空。
 * 4. 旧开关/错误开关即使设为 true 也绝不意外开启写入（featureFlags 严格读取 + 路由契约守卫双重验证）。
 * 5. 模板每一个激活变量名都能在 server/ 或 Cloudflare Worker 运行时代码源码中找到读取引用。
 * 6. scripts/deploy/check-secrets.cjs 的 checkEnvTemplate 对真实模板放行，对植入旧名/错误名/开启写的篡改模板拒绝。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_ONLY_Aa1!1ca77c84707b875ac672f97a1f263a6a6d0097fa';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'TEST_ONLY_Aa1!96c2a9bde73509f36ad6b8f7267a2cb684923d';

const ROOT = path.resolve(__dirname, '..', '..');
const TEMPLATE_PATH = path.join(ROOT, 'deploy', 'config', 'production.env.example');
const { isFeatureEnabled, getApprovedHazardMasterTable, isHazardWriteEnabled } = require('../../server/services/bizWrite/featureFlags');
const { httpsEnforcementMiddleware } = require('../../server/services/productionSecurity');
const { ALL_BIZ_ROUTE_CONTRACT, getContractEntry, evaluateBizWriteAccess } = require('../../server/middleware/bizWriteRouteContract');
const { BIZ_WRITE_MOBILE_ROUTES } = require('../../server/routes/mobileV1BizWrite');
const { BIZ_WRITE_PC_ROUTES } = require('../../server/routes/hseV1BizWrite');
const { checkEnvTemplate } = require('../deploy/check-secrets.cjs');

const CANONICAL_WRITE_FLAGS = [
  'HSE_WRITE_PATROL_ENABLED',
  'HSE_HAZARD_WRITE_ENABLED',
  'HSE_WRITE_THREE_VIOLATION_ENABLED',
  'HSE_WRITE_TRAINING_REVIEW_ENABLED',
];
const LEGACY_OR_WRONG_WRITE_FLAGS = [
  'HSE_BIZ_WRITE_ENABLED',
  'HSE_PATROL_WRITE_ENABLED',
  'HSE_THREE_VIOLATION_WRITE_ENABLED',
  'HSE_TRAINING_WRITE_ENABLED',
  'HSE_INDUCTION_WRITE_ENABLED',
  'HSE_REVIEW_WRITE_ENABLED',
  'HSE_WRITE_HAZARD_ENABLED',
];

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass += 1;
    console.log(`[PASS] ${name}`);
  } else {
    fail += 1;
    const msg = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
    failures.push({ name, detail: msg });
    console.log(`[FAIL] ${name} :: ${msg}`);
  }
}

function parseTemplate(rawText) {
  const kv = {};
  for (const line of String(rawText).split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    kv[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  return kv;
}

function hasOwn(obj, k) {
  return Object.prototype.hasOwnProperty.call(obj, k);
}

function runHttpsMw(env, reqOverrides = {}) {
  let nextCalled = false;
  let statusCode = null;
  let jsonBody = null;
  const headers = {};
  const req = { method: 'POST', url: '/api/mobile/v1/patrol/records', originalUrl: '/api/mobile/v1/patrol/records', headers: { host: 'hse.example.com' }, socket: {}, ...reqOverrides };
  const res = {
    setHeader(k, v) { headers[k] = v; },
    getHeader(k) { return headers[k]; },
    status(c) { statusCode = c; return this; },
    json(b) { jsonBody = b; return this; },
  };
  httpsEnforcementMiddleware(env)(req, res, () => { nextCalled = true; });
  return { nextCalled, statusCode, jsonBody };
}

function walkSource(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '__tests__', 'test', 'coverage', '.git'].includes(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkSource(p, out);
    else if (/\.(js|cjs)$/.test(ent.name) && !/\.unit\.test\.js$/.test(ent.name)) out.push(p);
  }
  return out;
}

const rawTemplate = fs.readFileSync(TEMPLATE_PATH, 'utf8');
const kv = parseTemplate(rawTemplate);

// 1. 业务写开关集合与默认值
for (const flag of CANONICAL_WRITE_FLAGS) {
  check(`模板显式包含正式写开关 ${flag}=false`, kv[flag] === 'false', { actual: kv[flag] });
}
const activeWriteEnabledKeys = Object.keys(kv).filter((k) => k.includes('WRITE') && k.endsWith('ENABLED'));
check('模板激活的全部写开关键恰好等于 4 个正式开关集合',
  activeWriteEnabledKeys.length === 4 && CANONICAL_WRITE_FLAGS.every((f) => activeWriteEnabledKeys.includes(f)),
  activeWriteEnabledKeys);
for (const legacy of LEGACY_OR_WRONG_WRITE_FLAGS) {
  check(`旧/错误写开关 ${legacy} 在模板中不作为激活变量存在`, !hasOwn(kv, legacy), kv[legacy]);
}

const contractFlags = [...new Set(ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.operation === 'write' && e.featureFlag).map((e) => e.featureFlag))].sort();
check('ALL_BIZ_ROUTE_CONTRACT 写路由 featureFlag 集合与 4 个正式开关完全一致',
  JSON.stringify(contractFlags) === JSON.stringify([...CANONICAL_WRITE_FLAGS].sort()), contractFlags);
check('mobileV1BizWrite BIZ_WRITE_MOBILE_ROUTES featureFlag 集合与正式开关一致',
  JSON.stringify([...new Set(BIZ_WRITE_MOBILE_ROUTES.filter((r) => r.featureFlag).map((r) => r.featureFlag))].sort()) === JSON.stringify([...CANONICAL_WRITE_FLAGS].sort()),
  BIZ_WRITE_MOBILE_ROUTES.map((r) => r.featureFlag));
for (const r of [...BIZ_WRITE_MOBILE_ROUTES, ...BIZ_WRITE_PC_ROUTES]) {
  if (r.method !== 'POST' && r.method !== 'PUT') continue;
  const area = BIZ_WRITE_PC_ROUTES.includes(r) ? 'hse' : 'mobile';
  const c = getContractEntry(area, r.method, r.path);
  check(`路由声明与契约一致 ${area} ${r.method} ${r.path} (${r.featureFlag})`,
    Boolean(c) && r.featureFlag === c.featureFlag, { declared: r.featureFlag, contract: c && c.featureFlag });
}

// 逐项行为证明：代码实际按该名称读取（而非碰巧模板写了字符串）
for (const flag of CANONICAL_WRITE_FLAGS) {
  const onEnv = { [flag]: 'true' };
  const probeContract = ALL_BIZ_ROUTE_CONTRACT.find((e) => e.featureFlag === flag);
  const decisionOn = evaluateBizWriteAccess({ ...probeContract }, { user: { id: 1, role: 'admin' } }, { env: onEnv });
  check(`行为验证：仅设置 ${flag}='true' 即可通过 ${flag} 功能开关门禁`, decisionOn.body === null || decisionOn.body.reason !== 'WRITE_FEATURE_DISABLED', decisionOn);
  check(`行为验证：${flag} 非严格小写 'true' 时仍关闭`, isFeatureEnabled(flag, { [flag]: 'TRUE' }) === false && isFeatureEnabled(flag, { [flag]: '1' }) === false);
}

// 2. HTTPS 开关
check('模板使用 HSE_ENFORCE_HTTPS=true 且激活', kv.HSE_ENFORCE_HTTPS === 'true');
check('模板不再激活 REQUIRE_HTTPS 旧名', !hasOwn(kv, 'REQUIRE_HTTPS'), kv.REQUIRE_HTTPS);
const httpsOn = runHttpsMw(kv);
check('httpsEnforcementMiddleware 读取模板配置：非 HTTPS 非健康请求返回 426 HTTPS_REQUIRED', !httpsOn.nextCalled && httpsOn.statusCode === 426 && httpsOn.jsonBody && httpsOn.jsonBody.errorCode === 'HTTPS_REQUIRED', httpsOn);
check('HSE_ENFORCE_HTTPS=false 时中间件放行', runHttpsMw({ ...kv, HSE_ENFORCE_HTTPS: 'false' }).nextCalled === true);
check('仅配置旧名 REQUIRE_HTTPS=true 不会被代码读取（证明必须用 HSE_ENFORCE_HTTPS）', runHttpsMw({ REQUIRE_HTTPS: 'true' }).nextCalled === true);
const prodSecSrc = fs.readFileSync(path.join(ROOT, 'server/services/productionSecurity.js'), 'utf8');
check('productionSecurity.js 源码读取 HSE_ENFORCE_HTTPS 且不读取 REQUIRE_HTTPS',
  prodSecSrc.includes('HSE_ENFORCE_HTTPS') && !/\.REQUIRE_HTTPS\b/.test(prodSecSrc));

// 3. 隐患主表 HSE-R30 WP-A：唯一正式主表 public.hazards；写开关默认关闭
check('HAZARD_MASTER_TABLE 激活且显式锁定 hazards', hasOwn(kv, 'HAZARD_MASTER_TABLE') && kv.HAZARD_MASTER_TABLE === 'hazards' && getApprovedHazardMasterTable(kv) === 'hazards', kv.HAZARD_MASTER_TABLE);
check('模板隐患写默认关闭（isHazardWriteEnabled=false）', isHazardWriteEnabled(kv) === false);
check('隐患写双闸门：主表为 hazards 且 flag=true 才开启；hazard_record/空值均 fail-closed',
  isHazardWriteEnabled(kv) === false &&
  isHazardWriteEnabled({ ...kv, HSE_HAZARD_WRITE_ENABLED: 'true' }) === true &&
  isHazardWriteEnabled({ ...kv, HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: 'hazard_record' }) === false &&
  isHazardWriteEnabled({ ...kv, HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: '' }) === false);
check('R04_ORG_MAPPING_TABLE 默认空字符串激活（显式禁用映射表猜测）', kv.R04_ORG_MAPPING_TABLE === '');
for (const nonRead of ['JWT_REFRESH_EXPIRES_IN', 'HAZARD_MASTER_WRITE_MODE', 'HISTORICAL_MIGRATION_AUTO_RUN']) {
  check(`代码未读取的 ${nonRead} 不作为激活变量存在`, !hasOwn(kv, nonRead), kv[nonRead]);
}

// 4. 旧变量/兼容变量绝不意外开启写入
for (const legacy of LEGACY_OR_WRONG_WRITE_FLAGS) {
  const legacyOnlyEnv = { ...kv };
  for (const f of CANONICAL_WRITE_FLAGS) delete legacyOnlyEnv[f];
  legacyOnlyEnv[legacy] = 'true';
  legacyOnlyEnv.HAZARD_MASTER_TABLE = 'hazards';
  const allCanonicalOff = CANONICAL_WRITE_FLAGS.every((f) => isFeatureEnabled(f, legacyOnlyEnv) === false);
  const hazardOff = isHazardWriteEnabled(legacyOnlyEnv) === false;
  const probeContract = ALL_BIZ_ROUTE_CONTRACT.find((e) => e.featureFlag === (legacy === 'HSE_PATROL_WRITE_ENABLED' ? 'HSE_WRITE_PATROL_ENABLED' : (legacy === 'HSE_THREE_VIOLATION_WRITE_ENABLED' ? 'HSE_WRITE_THREE_VIOLATION_ENABLED' : (legacy === 'HSE_TRAINING_WRITE_ENABLED' || legacy === 'HSE_INDUCTION_WRITE_ENABLED' || legacy === 'HSE_REVIEW_WRITE_ENABLED' ? 'HSE_WRITE_TRAINING_REVIEW_ENABLED' : 'HSE_HAZARD_WRITE_ENABLED'))));
  const access = evaluateBizWriteAccess({ ...probeContract }, { user: { id: 1, role: 'admin' } }, { env: legacyOnlyEnv });
  check(`仅旧变量 ${legacy}='true' 不开启任何正式写开关/隐患双闸/路由守卫`,
    allCanonicalOff && hazardOff && access.allowed === false && access.body && access.body.errorCode === 'WRITE_ENDPOINT_BLOCKED',
    { allCanonicalOff, hazardOff, access });
}

// 5. 模板每个激活键名都在运行时代码源码中被引用
const runtimeCorpus = [
  ...walkSource(path.join(ROOT, 'server')),
  ...walkSource(path.join(ROOT, 'grid-mobile-cloudflare', 'worker')),
  ...walkSource(path.join(ROOT, 'grid-mobile-cloudflare', 'pages')),
].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const missingInCode = Object.keys(kv).filter((k) => !runtimeCorpus.includes(k));
check('模板全部激活变量名均能在 server/Worker 运行时代码源码中找到引用', missingInCode.length === 0, { missingInCode, activeKeyCount: Object.keys(kv).length });

// 6. check-secrets checkEnvTemplate 正向与负向验证
const baseSecretCheck = checkEnvTemplate(TEMPLATE_PATH);
check('checkEnvTemplate 对生产模板判定通过且 keysChecked>=35', baseSecretCheck.ok === true && baseSecretCheck.keysChecked >= 35, baseSecretCheck);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix01-env-check-'));
try {
  const cases = [
    ['旧 HTTPS 名替换', (s) => s.replace(/^HSE_ENFORCE_HTTPS=true$/m, 'REQUIRE_HTTPS=true')],
    ['开启巡查写开关', (s) => s.replace(/^HSE_WRITE_PATROL_ENABLED=false$/m, 'HSE_WRITE_PATROL_ENABLED=true')],
    ['错名 HSE_WRITE_HAZARD_ENABLED 替代正式隐患开关', (s) => s.replace(/^HSE_HAZARD_WRITE_ENABLED=false$/m, 'HSE_WRITE_HAZARD_ENABLED=false')],
    ['旧 HSE_BIZ_WRITE_ENABLED 混入且缺失正式巡查开关', (s) => s.replace(/^HSE_WRITE_PATROL_ENABLED=false$/m, 'HSE_BIZ_WRITE_ENABLED=false')],
    ['将唯一主表改为 hazard_record（非唯一正式主表）', (s) => s.replace(/^HAZARD_MASTER_TABLE=hazards$/m, 'HAZARD_MASTER_TABLE=hazard_record')],
    ['将唯一主表置空（fail-closed）', (s) => s.replace(/^HAZARD_MASTER_TABLE=hazards$/m, 'HAZARD_MASTER_TABLE=')],
  ];
  for (const [label, mutate] of cases) {
    const p = path.join(tmpDir, `case-${cases.findIndex((c) => c[0] === label)}.env`);
    fs.writeFileSync(p, mutate(rawTemplate), 'utf8');
    const r = checkEnvTemplate(p);
    check(`checkEnvTemplate 拒绝篡改模板：${label}`, r.ok === false, r.errors);
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`SUMMARY: total=${pass + fail} pass=${pass} fail=${fail} skip=0`);
process.exit(fail === 0 ? 0 : 1);

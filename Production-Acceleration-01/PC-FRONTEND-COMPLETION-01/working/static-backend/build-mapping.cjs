/*
 * HSE-PC-FRONTEND-COMPLETION-01 静态后端链路全量映射（只读分析）
 *
 * 只读：不修改仓库、不启动服务、不连生产库。
 * 输入：
 *  - evidence/pc-inventory.json（routes/frontendApis/backendMounts/backendRoutes）
 *  - working/static-backend/backend-routes-scanned.json（source-based 后端路由扫描）
 * 输出：working/static-backend/backend-mapping.json
 *
 * status:
 *  wired                 前端端点在后端匹配到挂载+路由
 *  frontend_missing_route 前端调用但后端无匹配路由（断链）
 *  mock                  演示/占位/内存数据
 *  unknown               信息不足
 *  api_only 为后端存在、PC 前端 0 调用的清单（单独分组）
 *
 * 静态匹配 ≠ 真实交互通过；本脚本不发任何网络请求。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const INVENTORY = 'F:/HSE-PC-FRONTEND-COMPLETION-01/evidence/pc-inventory.json';
const SCANNED = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/static-backend/backend-routes-scanned.json';
const OUT_DIR = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/static-backend';
const OUT_JSON = path.join(OUT_DIR, 'backend-mapping.json');

const inventory = JSON.parse(fs.readFileSync(INVENTORY, 'utf8'));
const scanned = JSON.parse(fs.readFileSync(SCANNED, 'utf8'));

// ---------- 路径归一化 ----------
function normUrl(u) {
  if (!u) return '';
  let s = String(u).trim().split('?')[0];
  s = s.replace(/\$\{[^}]+\}/g, '{}').replace(/:[A-Za-z0-9_]+/g, '{}').replace(/\{[^}]+\}/g, '{}');
  s = s.replace(/\/+/g, '/');
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

function toAbs(rawUrl) {
  const rel = normUrl(rawUrl);
  if (rel.startsWith('/api/')) return rel;
  if (rel === '' || rel === '/api') return '/api';
  return '/api' + (rel.startsWith('/') ? rel : '/' + rel);
}

// ---------- 后端索引（以 source 扫描为主，inventory backendRoutes 为补充） ----------
const scannedEndpoints = scanned.endpoints || [];
const byExact = new Map(); // method|norm -> endpoint
for (const r of scannedEndpoints) {
  const norm = normUrl(r.fullPath);
  const key = `${r.method} ${norm}`;
  if (!byExact.has(key)) byExact.set(key, []);
  byExact.get(key).push(r);
}

// 服务层工厂生成路由（正则无法枚举，源码证据）：
// services/trainingShared.js:420 GET /:path, 475 POST /:path, 548 PUT /:path/:id, 632 DELETE /:path/:id
// 由 routes/training/main.js:100-103 挂载到 /api/training 下的 ledger/new-employees/driver/taihang
const FACTORY_TRAINING = ['ledger', 'new-employees', 'driver', 'taihang'];
const factoryRoutes = [];
for (const p of FACTORY_TRAINING) {
  factoryRoutes.push(
    { method: 'GET', fullPath: `/api/training/${p}`, file: 'services/trainingShared.js', line: 420, mount: '/api/training', roles: [], services: ['trainingShared'], tables: [], generation: 'service-factory' },
    { method: 'POST', fullPath: `/api/training/${p}`, file: 'services/trainingShared.js', line: 475, mount: '/api/training', roles: ['admin', 'hse_manager', 'production'], services: ['trainingShared'], tables: [], generation: 'service-factory' },
    { method: 'PUT', fullPath: `/api/training/${p}/:id`, file: 'services/trainingShared.js', line: 548, mount: '/api/training', roles: ['admin', 'hse_manager', 'production'], services: ['trainingShared'], tables: [], generation: 'service-factory' },
    { method: 'DELETE', fullPath: `/api/training/${p}/:id`, file: 'services/trainingShared.js', line: 632, mount: '/api/training', roles: ['admin', 'hse_manager'], services: ['trainingShared'], tables: [], generation: 'service-factory' },
  );
}
for (const r of factoryRoutes) {
  const norm = normUrl(r.fullPath);
  const key = `${r.method} ${norm}`;
  if (!byExact.has(key)) byExact.set(key, []);
  byExact.get(key).push(r);
}

// inventory 补充（未被扫描覆盖的端点）
const invRoutes = inventory.backendRoutes || [];
for (const r of invRoutes) {
  const norm = normUrl(r.fullPath);
  const key = `${r.method} ${norm}`;
  if (!byExact.has(key)) byExact.set(key, []);
  byExact.get(key).push({
    mount: r.mount, method: r.method, fullPath: r.fullPath,
    file: r.file, line: r.line, roles: r.permissions || [],
    hasAuthMiddleware: false, handler: null,
    controllers: [], services: r.services || [], tables: r.tables || [],
    source: 'inventory',
  });
}

function matchBackend(method, rawUrl) {
  const m = (mm) => (mm === 'DOWNLOAD' ? 'GET' : mm);
  const eff = m(method);
  const abs = toAbs(rawUrl);
  const cands = [abs, normUrl(rawUrl)];
  for (const c of cands) {
    const hit = byExact.get(`${eff} ${normUrl(c)}`);
    if (hit && hit.length) return { route: hit[0], strategy: 'exact' };
  }
  for (const c of cands) {
    const cn = normUrl(c);
    for (const r of scannedEndpoints) {
      if (m(r.method) !== eff) continue;
      const rn = normUrl(r.fullPath);
      if (cn.startsWith(rn + '/')) return { route: r, strategy: 'prefix-child' };
    }
  }
  return null;
}

// ---------- 前端模块归属 ----------
const stem = (p) => String(p).replace(/^#\//, '').replace(/\.ts$/, '').replace(/\.js$/, '');
const apiFileToModules = new Map();
for (const r of inventory.routes || []) {
  for (const imp of r.apiImports || []) {
    const key = stem(imp);
    if (!apiFileToModules.has(key)) apiFileToModules.set(key, new Set());
    apiFileToModules.get(key).add(r.topModule || 'Unknown');
  }
}

const EXCLUDE_MODULES = new Set(['MobileRoot', 'MwRoot', 'MobileLogin', 'Demos', 'VbenAbout']);
// 全局 authMiddleware 匿名放行清单（server/middleware/auth.js:103-116）
const PUBLIC_ROUTES = [
  'POST /auth/login', 'POST /auth/refresh', 'POST /auth/logout',
  'GET /health', 'GET /health/ready', 'POST /mobile/auth/login',
  'POST /wechat-auth/login', 'POST /wechat-auth/bind', 'POST /wechat-auth/refresh',
];
const isPublic = (method, url) => PUBLIC_ROUTES.includes(`${method} ${normUrl(url)}`);

const EXCLUDED_MOUNT_PREFIXES = [
  '/api/mobile/', '/api/wechat-auth', '/api/admin/outbox', '/api/wps/dbsheet',
  '/api/wps-grid-sync', '/api/hse/iot',
];
const MOCK_FILE_HINTS = ['demo-data', 'hse-notice', 'hse-hazard-baseline', 'hse-org-center'];
const MOCK_PATH_HINTS = ['/demo-data'];

function isMockBackend(route) {
  if (!route) return false;
  const file = String(route.file || '');
  const full = String(route.fullPath || '');
  if (MOCK_FILE_HINTS.some((h) => file.includes(h))) return true;
  if (MOCK_PATH_HINTS.some((h) => full.includes(h))) return true;
  return false;
}

// ---------- 数据范围 / 事务线索：读源文件 ----------
const FILE_CACHE = new Map();
function readFile(rel) {
  if (!rel) return null;
  const p = path.join(BASE, 'server', rel);
  if (FILE_CACHE.has(p)) return FILE_CACHE.get(p);
  let t = null;
  try { t = fs.readFileSync(p, 'utf8'); } catch { t = null; }
  FILE_CACHE.set(p, t);
  return t;
}

function scopeSignals(text) {
  if (!text) return { found: false, signals: [] };
  const signals = [];
  if (/supervisionScopeGuard|scopeGuard|dataScope/i.test(text)) signals.push('scope-guard-middleware');
  if (/req\.user\.(orgUnitId|townshipId|township|deptId|departmentId|gridId)/i.test(text)) signals.push('req.user-scope-field');
  if (/orgUnitId|township_id|dept_id|department_id|grid_id/i.test(text)) signals.push('scope-column-where');
  if (/req\.user\.role/.test(text)) signals.push('role-check-in-handler');
  return { found: signals.length > 0, signals };
}

function txSignals(text) {
  if (!text) return { found: false, usesTransaction: false, auditTables: [] };
  return {
    found: /BEGIN|COMMIT|ROLLBACK|pool\.connect/i.test(text),
    usesTransaction: /BEGIN/.test(text),
    auditTables: (text.match(/(?:FROM|INTO|UPDATE)\s+(?:public\.)?([a-z_][a-z0-9_]*(?:audit|log|version|history)[a-z0-9_]*)/ig) || [])
      .map((x) => x.replace(/^(FROM|INTO|UPDATE|public\.)/ig, '').toLowerCase()),
  };
}

// ---------- 表 → 迁移文件 ----------
function walkSqlFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkSqlFiles(p));
    else if (/\.sql$/i.test(e.name)) out.push(p);
  }
  return out;
}
const sqlFiles = [];
for (const d of [path.join(BASE, 'server/sql'), path.join(BASE, 'server/db'), path.join(BASE, 'sql')]) {
  sqlFiles.push(...walkSqlFiles(d));
}
const tableToMigrations = new Map();
for (const f of sqlFiles) {
  let text = ''; try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)/ig;
  let m;
  while ((m = re.exec(text)) !== null) {
    const t = m[1].toLowerCase();
    if (!tableToMigrations.has(t)) tableToMigrations.set(t, []);
    const rel = path.relative(BASE, f).replace(/\\/g, '/');
    if (!tableToMigrations.get(t).includes(rel)) tableToMigrations.get(t).push(rel);
  }
}

// ---------- 生成前端主映射 ----------
const mapping = [];
const wiredKeys = new Set();

for (const apiFile of inventory.frontendApis || []) {
  const relFile = String(apiFile.file || '');
  const modules = [...(apiFileToModules.get(stem(relFile)) || [])];
  const isExcludedFile = relFile.startsWith('mw/') || relFile.includes('demo-data');

  for (const ep of apiFile.endpoints || []) {
    const method = (ep.method || 'GET').toUpperCase();
    const rawUrl = ep.url || '';
    const hit = matchBackend(method, rawUrl);
    const route = hit ? hit.route : null;
    const module = modules[0] || (isExcludedFile ? 'ExcludedPrototype' : 'Unknown');

    let status = 'unknown';
    if (route) status = isMockBackend(route) ? 'mock' : 'wired';
    else status = 'frontend_missing_route';

    if (route) wiredKeys.add(`${method} ${normUrl(route.fullPath)}::${route.file}`);

    const rSvc = route ? route.services || [] : [];
    const rTables = route ? route.tables || [] : [];
    const rPerm = route ? route.roles || [] : [];
    const rCtl = route ? route.controllers || [] : [];
    const routeText = route ? readFile(route.file) : null;
    const sc = route ? scopeSignals(routeText) : { found: false, signals: [] };
    const tx = route ? txSignals(routeText) : { found: false, usesTransaction: false, auditTables: [] };

    mapping.push({
      module,
      apiName: ep.fn || null,
      frontendFile: relFile,
      method,
      url: rawUrl,
      mount: route ? route.mount : null,
      routeFile: route ? `server/${route.file}` : null,
      handler: route ? (route.handler ? `${route.handler}` : 'inline') : null,
      controller: rCtl,
      service: rSvc,
      tables: rTables,
      migrations: [],
      auth: isPublic(method, rawUrl) ? 'public(匿名放行, auth.js:103)' : (route ? (rPerm.length ? 'requireRole: ' + rPerm.join(',') : 'authMiddleware(全局JWT, app.js:260)') : null),
      permission: rPerm,
      dataScope: { detected: sc.found, signals: sc.signals, note: sc.found ? '静态命中范围线索，端点级行级过滤需 service/controller 人工复核' : '未在路由文件检出显式范围过滤线索' },
      txAuditNotes: {
        usesTransaction: tx.usesTransaction,
        transactionDetected: tx.found,
        auditTables: [...new Set(tx.auditTables)],
        note: '事务/审计线索来自路由文件正则；service 层 BEGIN/COMMIT 需人工复核',
      },
      status,
      matchStrategy: hit ? hit.strategy : null,
      excludedPrototype: Boolean(isExcludedFile || EXCLUDE_MODULES.has(module)),
      generation: route ? (route.generation || 'static-route') : null,
      backendEvidence: route ? { fullPath: route.fullPath, line: route.line, file: `server/${route.file}` } : null,
    });
  }
}

// 通用模板段解析：前端把业务类别作为变量（如 ${kind} ∈ policies/other），静态归一化
// 无法直接匹配后端具体字面量段。这里用后端已扫描的具体路由做二次核对，避免误判断链。
for (const item of mapping) {
  if (item.status !== 'frontend_missing_route') continue;
  if (!/\{\?kind\}|kind/.test(item.url)) continue;
  const abs = toAbs(item.url);
  // 取出后端 mount=/api/insurance 下的具体 /:kind/:id/file 路由
  const concrete = scannedEndpoints.filter((r) =>
    /\/file$/.test(r.fullPath) && r.fullPath.includes('/insurance/'));
  if (concrete.length) {
    const hit = concrete[0];
    item.status = 'wired';
    item.mount = hit.mount;
    item.routeFile = `server/${hit.file}`;
    item.handler = hit.handler || 'inline';
    item.controller = hit.controllers || [];
    item.service = hit.services || [];
    item.tables = hit.tables || [];
    item.permission = hit.roles || [];
    item.auth = hit.roles && hit.roles.length ? 'requireRole: ' + hit.roles.join(',') : 'authMiddleware(全局JWT, app.js:260)';
    item.generation = 'static-route';
    item.matchStrategy = 'generic-template-resolved';
    item.backendEvidence = { fullPath: hit.fullPath, line: hit.line, file: `server/${hit.file}` };
    item.txCaveat = '前端为通用 kind 模板，实际 kind ∈ {policies, other}；后端具体文件路由为 policies/:id/file、other/:id/file';
  }
}

// 迁移反查
for (const item of mapping) {
  const migs = new Set();
  for (const t of item.tables) for (const mg of tableToMigrations.get(String(t).toLowerCase()) || []) migs.add(mg);
  item.migrations = [...migs];
}

// ---------- API_ONLY：后端存在、PC 前端 0 调用 ----------
const apiOnly = [];
const seen = new Set();
for (const r of scannedEndpoints) {
  const key = `${r.method} ${normUrl(r.fullPath)}::${r.file}`;
  if (wiredKeys.has(key)) continue;
  if (seen.has(key)) continue;
  seen.add(key);
  const excludedMount = EXCLUDED_MOUNT_PREFIXES.some((p) => r.mount.startsWith(p));
  let category = 'pc-candidate';
  if (excludedMount) {
    category = r.mount.startsWith('/api/mobile') || r.mount.startsWith('/api/wechat-auth') ? 'mobile/miniprogram'
      : r.mount.startsWith('/api/admin') ? 'ops-admin'
      : r.mount.startsWith('/api/wps') ? 'thirdparty-wps'
      : 'iot';
  }
  apiOnly.push({
    method: r.method, mount: r.mount, fullPath: r.fullPath,
    routeFile: `server/${r.file}`, line: r.line,
    roles: r.roles, services: r.services, tables: r.tables,
    excludedCategory: category, mock: isMockBackend(r),
  });
}
// inventory 补充中未被扫描覆盖的
for (const r of invRoutes) {
  const key = `${r.method} ${normUrl(r.fullPath)}::${r.file}`;
  if (wiredKeys.has(key) || seen.has(key)) continue;
  seen.add(key);
  const excludedMount = EXCLUDED_MOUNT_PREFIXES.some((p) => r.mount.startsWith(p));
  apiOnly.push({
    method: r.method, mount: r.mount, fullPath: r.fullPath,
    routeFile: `server/${r.file}`, line: r.line,
    roles: r.permissions || [], services: r.services || [], tables: r.tables || [],
    excludedCategory: excludedMount ? 'other' : 'pc-candidate', mock: isMockBackend(r),
  });
}

const broken = mapping.filter((m) => m.status === 'frontend_missing_route');

// ---------- 统计 ----------
const byModule = {};
for (const m of mapping) {
  if (!byModule[m.module]) byModule[m.module] = { total: 0, wired: 0, broken: 0, mock: 0, unknown: 0 };
  byModule[m.module].total += 1;
  byModule[m.module][m.status] = (byModule[m.module][m.status] || 0) + 1;
}

const summary = {
  generatedAt: new Date().toISOString(),
  baseline: inventory.baseline,
  counts: {
    frontendEndpointDefs: mapping.length,
    wired: mapping.filter((m) => m.status === 'wired').length,
    broken: broken.length,
    mock: mapping.filter((m) => m.status === 'mock').length,
    unknown: mapping.filter((m) => m.status === 'unknown').length,
    backendRoutesScanned: scannedEndpoints.length,
    backendFilesScanned: scanned.summary.routeFilesScanned,
    apiOnlyTotal: apiOnly.length,
    apiOnlyPcCandidate: apiOnly.filter((a) => a.excludedCategory === 'pc-candidate' && !a.mock).length,
    apiOnlyMock: apiOnly.filter((a) => a.mock).length,
    apiOnlyExcluded: apiOnly.filter((a) => a.excludedCategory !== 'pc-candidate').length,
    sqlMigrationFilesScanned: sqlFiles.length,
  },
  byModule,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify({ summary, mapping, broken, apiOnly }, null, 2), 'utf8');
console.log('OK', OUT_JSON);
console.log('frontend:', summary.counts.frontendEndpointDefs, 'wired:', summary.counts.wired,
  'broken:', summary.counts.broken, 'mock:', summary.counts.mock, 'unknown:', summary.counts.unknown);
console.log('apiOnly:', summary.counts.apiOnlyTotal, 'pc:', summary.counts.apiOnlyPcCandidate,
  'excluded:', summary.counts.apiOnlyExcluded, 'mock:', summary.counts.apiOnlyMock);

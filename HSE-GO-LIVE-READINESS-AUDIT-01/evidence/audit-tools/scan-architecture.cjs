'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = 'F:/hse-preproduction-fix07/worktrees/security-fix02';
const OUT = 'F:/hse-go-live-readiness-audit-01/evidence/audit-tools/architecture-scan.json';
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(REPO, rel));
const walk = (dir, filter) => {
  const out = [];
  const stack = [path.join(REPO, dir)];
  while (stack.length) {
    const d = stack.pop();
    if (!fs.existsSync(d)) continue;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) stack.push(p);
      else if (!filter || filter(p)) out.push(p);
    }
  }
  return out.sort();
};
const rel = (p) => path.relative(REPO, p).replace(/\\/g, '/');

// ---- baseline ----
const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();
const baseline = {
  head: git('rev-parse', 'HEAD'),
  tree: git('rev-parse', 'HEAD^{tree}'),
  parent: git('rev-parse', 'HEAD^'),
  statusPorcelain: git('status', '--porcelain'),
  expectedRemoteCommit: 'e912b04bcc5e2feb767af83577d74eeb3f6f979d',
  expectedTree: '24690aa7f48caaaeceebdd52dea24482f71c2c00',
};
baseline.treeMatchesExpected = baseline.tree === baseline.expectedTree;

// ---- PC ----
const pcInv = JSON.parse(fs.readFileSync('F:/hse-go-live-readiness-audit-01/evidence/audit-tools/pc-route-inventory.json', 'utf8'));
const hiddenParentModules = new Set(['dashboard.ts', 'demos.ts', 'mobile.ts', 'vben.ts', 'hse-advanced.ts', 'hse-center.ts']);
const pcRoutes = pcInv.routes.map((r) => ({
  ...r,
  effectiveMenuVisible: !hiddenParentModules.has(r.moduleFile) && !r.hideInMenu,
}));
const pc = {
  moduleFiles: pcInv.moduleFiles.length,
  componentRoutes: pcRoutes.length,
  effectiveMenuVisible: pcRoutes.filter(r => r.effectiveMenuVisible).length,
  hiddenOrNonMenu: pcRoutes.filter(r => !r.effectiveMenuVisible).length,
  routeModules: pcRoutes.reduce((acc, r) => { acc[r.moduleFile] = (acc[r.moduleFile] || 0) + 1; return acc; }, {}),
  withApiExtraction: pcRoutes.filter(r => r.view && r.view.apiUrls.length > 0).length,
  withoutApiExtraction: pcRoutes.filter(r => r.view && r.view.apiUrls.length === 0).length,
  placeholderPages: pcRoutes.filter(r => r.view && r.view.markers.devPlaceholder > 0).map(r => ({ path: r.path, file: r.sourceFile.relPath, markers: r.view.markers.devPlaceholder })),
  todoPages: pcRoutes.filter(r => r.view && r.view.markers.todo > 0).map(r => ({ path: r.path, file: r.sourceFile.relPath, markers: r.view.markers.todo })),
  mockPages: pcRoutes.filter(r => r.view && r.view.markers.mock > 0).map(r => ({ path: r.path, file: r.sourceFile.relPath, markers: r.view.markers.mock })),
  publicRoutesNoAuthority: pcRoutes.filter(r => r.effectiveMenuVisible && r.authority.length === 0).map(r => ({ path: r.path, name: r.name, file: r.sourceFile.relPath })),
};
const frontendSrc = path.join(REPO, '安全看板vben/apps/web-naive/src/views');
const explicitGapHits = [];
for (const p of walk('安全看板vben/apps/web-naive/src/views', p => p.endsWith('.vue'))) {
  const text = fs.readFileSync(p, 'utf8');
  const m = text.match(/内存版|未落库|未接后端|未接入|本地模拟|详情页开发中|功能开发中|建设中|占位页面|暂不落库|不会持久化|刷新丢失|前端内存|模拟数据|仅前端|只在前端|未调用接口|演示数据|预留|待接入|待开发|无后端|仅本地/);
  if (m) explicitGapHits.push({ file: rel(p), keyword: m[0] });
}
pc.explicitGapHits = explicitGapHits;

// ---- miniprogram current + pre02 ----
function mpScan(baseDir) {
  const app = JSON.parse(read(`${baseDir}/app.json`));
  const pages = app.pages || [];
  const tsFiles = walk(`${baseDir}`, p => p.endsWith('.ts')).filter(p => !p.includes('/node_modules/'));
  let legacyRequestRefs = []; let v1RequestRefs = []; let directFeishuRefs = []; let directPgRefs = [];
  for (const p of tsFiles) {
    const t = fs.readFileSync(p, 'utf8');
    // strip comments to avoid counting migration notes
    const code = t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    if (!p.replace(/\\/g, '/').endsWith('/api/client.ts')) {
      for (const m of code.matchAll(/['"`](\/api\/mobile\/(?!v1(?:[/'"`?]|$))[^'"`\s]*)['"`]/g)) legacyRequestRefs.push({ file: rel(p), api: m[1] });
    }
    for (const m of code.matchAll(/['"`](\/api\/mobile\/v1\/[^'"`\s]*)['"`]/g)) v1RequestRefs.push({ file: rel(p), api: m[1] });
    if (/open\.feishu\.cn|bitable\/v1|tenant_access_token/i.test(code)) directFeishuRefs.push(rel(p));
    if (/new\s+Pool\s*\(|pg\.Pool|postgres:\/\//i.test(code)) directPgRefs.push(rel(p));
  }
  return {
    baseDir,
    pageCount: pages.length,
    pages,
    v1RefFiles: [...new Set(v1RequestRefs.map(x => x.file))].length,
    v1RefCount: v1RequestRefs.length,
    legacyRefFiles: [...new Set(legacyRequestRefs.map(x => x.file))].length,
    legacyRefCount: legacyRequestRefs.length,
    legacyRefs: legacyRequestRefs,
    directFeishuRefFiles: [...new Set(directFeishuRefs)],
    directPgRefFiles: [...new Set(directPgRefs)],
  };
}
const miniprogram = {
  current: mpScan('miniprogram/miniprogram'),
  preproduction02: mpScan('miniprogram-preproduction-02/miniprogram'),
};

// ---- outbox ----
const enqueueFiles = walk('server', p => p.endsWith('.js') && !p.includes('__tests__') && !p.endsWith('.test.js'))
  .filter(p => /enqueueOutbox|enqueueOutboxNextRevision/.test(fs.readFileSync(p, 'utf8'))).map(rel);
const publisherSource = read('server/services/outboxPublishers.js');
const publishers = [...publisherSource.matchAll(/const\s+(enqueue\w+Outbox)\s*=\s*makePublisher\(AGGREGATE_TYPES\.([A-Z_]+)/g)].map(m => ({ fn: m[1], aggregate: m[2] }));
const contractsSource = read('server/constants/r03Contracts.js');
const aggregateBlock = (/const AGGREGATE_TYPES = Object\.freeze\(\{([\s\S]*?)\}\)/.exec(contractsSource) || ['', ''])[1];
const aggregateTypes = [...aggregateBlock.matchAll(/^\s+[A-Z_]+:\s*'([a-z_]+)'/gm)].map(m => m[1]);
const enqueuedAggregates = [...new Set(['server/services/hazardService.js', 'server/services/activityService.js', 'server/services/mobileV1OpsService.js', 'server/services/inductionLedgerService.js'].flatMap(f => [...fs.readFileSync(path.join(REPO, f), 'utf8').matchAll(/aggregateType:\s*(?:policy\.aggregateType\s*\|\|\s*)?AGGREGATE_TYPES\.([A-Z_]+)/g)].map(m => m[1].toLowerCase())))];
const usedPublishers = publishers.map(pub => ({ ...pub, calledOutsidePublisherFile: false, note: 'outboxPublishers.js 为薄封装；实际服务直接调用 syncOutboxService.enqueueOutbox，未引用该薄封装' }));
const envExample = read('deploy/fix07/env.production.example');
const envFlags = {};
for (const line of envExample.split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (m) envFlags[m[1]] = m[2];
}
const outbox = {
  aggregateTypes,
  enqueuedAggregates,
  publishers,
  usedPublishers,
  enqueueFiles: enqueueFiles.filter(f => !f.includes('outboxPublishers')),
  productionEnvFlags: {
    FEISHU_SYNC_ENABLED: envFlags.FEISHU_SYNC_ENABLED,
    OUTBOX_IN_PROCESS_WORKER_ENABLED: envFlags.OUTBOX_IN_PROCESS_WORKER_ENABLED,
    OUTBOX_WORKER_ENABLED: envFlags.OUTBOX_WORKER_ENABLED,
    SCHEDULER_ENABLED: envFlags.SCHEDULER_ENABLED,
    HEALTH_CHECK_ENABLED: envFlags.HEALTH_CHECK_ENABLED,
    WPS_GRID_SYNC: envFlags.WPS_GRID_SYNC,
  },
  feishuTargetsBlankInTemplate: /^FEISHU_APP_ID=$/m.test(envExample) && /^FEISHU_APP_SECRET=$/m.test(envExample) && /^FEISHU_BITABLE_APP_TOKEN=$/m.test(envExample) && /^FEISHU_SYNC_ALLOWED_TARGETS=$/m.test(envExample),
};

// ---- legacy H5 / Worker ----
const workerDir = path.join(REPO, 'grid-mobile-cloudflare/worker');
const workerFiles = walk('grid-mobile-cloudflare/worker', p => p.endsWith('.js'));
const feishuAdapter = read('grid-mobile-cloudflare/worker/storage/feishuAdapter.js');
const workerIndex = read('grid-mobile-cloudflare/worker/index.js');
const legacy = {
  workerFiles: workerFiles.map(rel),
  storageBackendPinnedToFeishu: /backend:\s*'feishu'/.test(feishuAdapter),
  feishuCreateEndpoint: /bitable\/v1\/apps\/.*\/records\/batch_create/.test(feishuAdapter),
  feishuUpdateEndpoint: /bitable\/v1\/apps\/.*\/records\//.test(feishuAdapter),
  workerCreateRecordCalls: (workerIndex.match(/adapter\.createRecords\s*\(/g) || []).length,
  workerUpdateRecordCalls: (workerIndex.match(/adapter\.updateRecord\s*\(/g) || []).length,
  workerUploadMediaCalls: (workerIndex.match(/uploadMedia\s*\(/g) || []).length,
  workerPostgresRefs: workerFiles.filter(p => /postgres|pg\.Pool|new\s+Pool|DATABASE_URL|DB_HOST/i.test(fs.readFileSync(p, 'utf8'))).map(rel),
  workerRoutes: [...workerIndex.matchAll(/p\s*===\s*'([^']+)'/g)].map(m => m[1]).filter(x => x.startsWith('/api/') || x.startsWith('/wps/')),
  legacyH5ApiPaths: [...new Set([...walk('grid-mobile-cloudflare/frontend', p => /\.(js|html)$/.test(p)).flatMap(p => [...fs.readFileSync(p, 'utf8').matchAll(/['"](\/api\/mobile\/[^'"?]+)/g)].map(m => m[1]))])].sort(),
};

// ---- demo-data production exposure ----
const demoRoute = read('server/routes/demo-data.js');
const appJs = read('server/app.js');
const production = {
  demoDataMount: (appJs.match(/app\.use\('\/api\/demo-data'[^\n]*/g) || []),
  demoDataRouteHasRoleGuard: /requireRole|requirePermission/.test(demoRoute),
  demoDataRuntimeDdl: /CREATE TABLE|ALTER TABLE|TRUNCATE|DELETE FROM/i.test(demoRoute),
  demoDataUsesPool: /getPool|query\(/i.test(demoRoute),
  healthAnonymousMinimal: (() => { const m = /app\.get\('\/api\/health'[\s\S]{0,900}/.exec(appJs); return !!m && !/database\s*:/.test(m[0]); })(),
  deployTemplateChecksExist: exists('deploy/fix07/validate-deploy-templates.cjs'),
  migrationFiles: fs.readdirSync(path.join(REPO, 'server/db/migrations')).filter(f => /^\d+.*\.sql$/.test(f)).sort(),
  baselineCreateTableCount: (read('server/db/migrations/000_baseline_schema.sql').match(/^CREATE TABLE/gm) || []).length,
  pitrOrWalArchiveScripts: walk('deploy', p => /\.(sh|cjs)$/.test(p)).concat(walk('server/scripts', p => /\.sh$/.test(p))).filter(p => /pg_basebackup|archive_mode|WAL|PITR/i.test(fs.readFileSync(p, 'utf8'))).map(rel),
};

const result = { generatedAt: new Date().toISOString(), repo: REPO, baseline, pc, miniprogram, outbox, legacy, production };
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  baseline: { head: baseline.head, tree: baseline.tree, parent: baseline.parent, clean: baseline.statusPorcelain === '', treeMatchesExpected: baseline.treeMatchesExpected },
  pc: { moduleFiles: pc.moduleFiles, componentRoutes: pc.componentRoutes, effectiveMenuVisible: pc.effectiveMenuVisible, hiddenOrNonMenu: pc.hiddenOrNonMenu, withApiExtraction: pc.withApiExtraction, withoutApiExtraction: pc.withoutApiExtraction, placeholderPageCount: pc.placeholderPages.length, mockPageCount: pc.mockPages.length, explicitGapHitCount: pc.explicitGapHits.length, publicRoutesNoAuthority: pc.publicRoutesNoAuthority.length },
  miniprogram: { currentPages: miniprogram.current.pageCount, currentV1Refs: miniprogram.current.v1RefCount, currentLegacyRefs: miniprogram.current.legacyRefCount, currentDirectFeishu: miniprogram.current.directFeishuRefFiles.length, currentDirectPg: miniprogram.current.directPgRefFiles.length, pre02Pages: miniprogram.preproduction02.pageCount, pre02LegacyRefs: miniprogram.preproduction02.legacyRefCount, pre02LegacyRefFiles: miniprogram.preproduction02.legacyRefFiles, pre02DirectFeishu: miniprogram.preproduction02.directFeishuRefFiles.length },
  outbox: { aggregateTypes: outbox.aggregateTypes, enqueuedAggregates: outbox.enqueuedAggregates, publishers: outbox.publishers, usedPublishers: outbox.usedPublishers, productionEnvFlags: outbox.productionEnvFlags, feishuTargetsBlankInTemplate: outbox.feishuTargetsBlankInTemplate },
  legacy: { storageBackendPinnedToFeishu: legacy.storageBackendPinnedToFeishu, createRecordCalls: legacy.workerCreateRecordCalls, updateRecordCalls: legacy.workerUpdateRecordCalls, workerPostgresRefs: legacy.workerPostgresRefs.length, legacyH5ApiPathCount: legacy.legacyH5ApiPaths.length },
  production: { demoDataMount: production.demoDataMount, demoDataRouteHasRoleGuard: production.demoDataRouteHasRoleGuard, demoDataRuntimeDdl: production.demoDataRuntimeDdl, demoDataUsesPool: production.demoDataUsesPool, pitrOrWalArchiveScripts: production.pitrOrWalArchiveScripts.length, migrationFiles: production.migrationFiles, baselineCreateTableCount: production.baselineCreateTableCount },
}, null, 2));

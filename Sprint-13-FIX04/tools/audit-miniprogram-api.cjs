'use strict';
const fs = require('fs');
const path = require('path');
const repoMp = process.argv[2];
const legacyMp = process.argv[3];
const serverRoutes = process.argv[4];
const outFile = process.argv[5];

function walk(dir, acc = []) {
  if (!dir || !fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|js|vue|json)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
function endpoints(dir) {
  const set = new Set();
  for (const f of walk(dir)) {
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    const re = /\/api\/mobile\/[A-Za-z0-9_\/-]+/g;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.startsWith('//') || line.startsWith('*') || line.startsWith('/*') || line.startsWith('<!--')) continue;
      let m;
      while ((m = re.exec(line))) {
        const ep = m[0].replace(/\/$/, '');
        if (ep !== '/api/mobile/v1') set.add(ep);
      }
    }
  }
  return [...set].sort();
}
function expressRoutes(dir) {
  const set = new Set();
  for (const f of walk(dir)) {
    const text = fs.readFileSync(f, 'utf8');
    const re = /router\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;
    let m;
    while ((m = re.exec(text))) {
      const method = m[1].toUpperCase();
      const p = m[2];
      // 归一化 v1 各 router 挂载前缀
      let full = null;
      if (f.endsWith('mobileV1.js')) full = '/api/mobile/v1' + (p === '/' ? '' : p);
      else if (f.endsWith('mobileAuth.js')) full = '/api/mobile/auth' + (p === '/' ? '' : p);
      else if (f.endsWith('mobileV1Profile.js') || f.endsWith('mobileV1Legacy.js')) full = '/api/mobile/v1' + p;
      else if (f.endsWith('mobileV1Attachments.js')) full = '/api/mobile/v1/attachments' + p;
      else if (f.endsWith('mobileV1Wechat.js')) full = '/api/mobile/v1/wechat' + p;
      if (full) set.add(`${method} ${full.replace(/\/+$/, '') || '/'}`);
    }
  }
  return [...set].sort();
}
function normalizeLegacy(ep) {
  return ep.replace('/api/mobile/v1', '/api/mobile');
}
const repoEndpoints = endpoints(path.join(repoMp, 'miniprogram'));
const legacyEndpoints = endpoints(path.join(legacyMp, 'miniprogram'));
const routes = expressRoutes(path.join(serverRoutes, 'routes'));
const routePaths = new Set(routes.map((r) => r.split(' ')[1]));
// 将具体接口（不含路径参数）与 Express 路由模板做匹配：无动态参数时直接匹配，动态参数用前缀匹配
function matched(ep) {
  if (routePaths.has(ep)) return true;
  for (const r of routePaths) {
    const base = r.split('/:')[0];
    if (r.includes(':') && ep.startsWith(base)) return true;
  }
  // 附件 router 路径 /attachments/:id /download
  if (ep.includes('/attachments/')) return routes.some((x) => x.includes('/attachments/'));
  return false;
}
function toV1(ep) {
  if (ep.startsWith('/api/mobile/v1')) return ep;
  if (ep === '/api/mobile/auth/login') return ep; // 保留独立登录入口
  return ep.replace('/api/mobile', '/api/mobile/v1');
}
const repoMapped = repoEndpoints.map((ep) => {
  const v1 = toV1(ep);
  return { endpoint: ep, expectedV1: v1, matchedExpressRoute: matched(v1), coveredV1: v1 === ep };
});
const legacyMissingOnExpress = legacyEndpoints.filter((ep) => {
  const v1 = toV1(ep);
  return !matched(v1);
});
const out = {
  generatedAt: new Date().toISOString(),
  paths: { repoMiniprogram: repoMp, legacyMiniprogram: legacyMp },
  summary: {
    repoMiniprogramEndpointCount: repoEndpoints.length,
    repoNonV1EndpointCount: repoEndpoints.filter((e) => !e.startsWith('/api/mobile/v1')).length,
    repoMatchedCount: repoMapped.filter((x) => x.matchedExpressRoute).length,
    legacyDDriveEndpointCount: legacyEndpoints.length,
    legacyDDriveNonV1Count: legacyEndpoints.filter((e) => !e.startsWith('/api/mobile/v1')).length,
    legacyEndpointsMissingInExpressV1: legacyMissingOnExpress.length,
    expressRouterDeclaredRoutes: routes.length,
  },
  repoMiniprogramEndpoints: repoEndpoints,
  repoMappedToExpressV1: repoMapped,
  legacyDDriveEndpoints: legacyEndpoints,
  legacyDDriveNonV1: legacyEndpoints.filter((e) => !e.startsWith('/api/mobile/v1')),
  legacyEndpointsMissingInExpressV1: legacyMissingOnExpress,
  expressRoutes: routes,
};
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(path.resolve(outFile), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ok: true, summary: out.summary, outFile }));
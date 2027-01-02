#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const WT = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const WEB = path.join(WT, '安全看板vben/apps/web-naive/src');
const SERVER = path.join(WT, 'server');
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/evidence/pc-inventory.json';
const vbeReq = createRequire(path.join(WT, '安全看板vben/package.json'));
const ts = vbeReq('typescript');

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__tests__') continue;
      walk(p, exts, out);
    } else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out.sort();
}
const zhPage = JSON.parse(fs.readFileSync(path.join(WEB, 'locales/langs/zh-CN/page.json'), 'utf8'));
function resolveTitle(key) {
  if (!key) return null;
  const parts = key.replace(/^page\./, '').split('.');
  let cur = zhPage;
  for (const p of parts) { if (cur && typeof cur === 'object' && p in cur) cur = cur[p]; else return null; }
  return typeof cur === 'string' ? cur : null;
}
function getProp(obj, name) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return null;
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) {
      const n = p.name && p.name.getText ? p.name.getText().replace(/^['"]|['"]$/g, '') : '';
      if (n === name) return p.initializer || p.name;
    }
  }
  return null;
}
function strVal(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((s) => '${' + s.expression.getText() + '}' + s.literal.text).join('');
  return null;
}
function extractViewButtonInfo(componentRel) {
  const compPath = path.join(WEB, componentRel);
  if (!fs.existsSync(compPath)) return { viewExists: false, viewLines: 0, buttons: [], apiImports: [], placeholderHits: [] };
  const txt = fs.readFileSync(compPath, 'utf8');
  const buttons = [];
  const tagRe = /<([A-Za-z][\w-]*button)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = tagRe.exec(txt)) !== null) {
    const attrs = m[2] || '';
    const label = m[3].replace(/<[^>]+>/g, ' ').replace(/\{\{[\s\S]*?\}\}/g, '{{…}}').replace(/\s+/g, ' ').trim().slice(0, 40);
    const handlerMatch = attrs.match(/(?:@click|v-on:click)\s*=\s*["']([^"']+)["']/i);
    const labelAttr = attrs.match(/\blabel\s*=\s*["']([^"']+)["']/i);
    const text = label || (labelAttr ? labelAttr[1] : '');
    if (text) buttons.push({ label: text.slice(0, 40), handler: handlerMatch ? handlerMatch[1].slice(0, 80) : null });
  }
  const apiImports = [];
  const impRe = /from\s+['"]([^'"]*api[^'"]*)['"]/g;
  while ((m = impRe.exec(txt)) !== null) apiImports.push(m[1]);
  const placeholderHits = [];
  const phRe = /(演示数据|演示|占位|开发中|敬请期待|coming\s+soon|TODO|FIXME|假数据|静态数据|mock\s*数据|Mock)/gi;
  while ((m = phRe.exec(txt)) !== null) { const s = m[0]; if (!placeholderHits.includes(s)) placeholderHits.push(s); }
  return { viewExists: true, viewLines: txt.split(/\r?\n/).length, buttons, apiImports: [...new Set(apiImports)].sort(), placeholderHits };
}

// ---------- routes ----------
const routeFiles = walk(path.join(WEB, 'router/routes/modules'), ['.ts']);
routeFiles.push(path.join(WEB, 'router/routes/core.ts'));
const routes = [];
function extractRoutesFromFile(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, txt, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const relFile = path.relative(WEB, file).replace(/\\/g, '/');
  function visit(node, parentPath, topName, topTitle) {
    if (ts.isObjectLiteralExpression(node)) {
      const pathNode = getProp(node, 'path');
      const rawPath = strVal(pathNode);
      const meta = getProp(node, 'meta');
      const compNode = getProp(node, 'component');
      const name = strVal(getProp(node, 'name'));
      if (rawPath && (meta || compNode || getProp(node, 'children') || getProp(node, 'redirect'))) {
        const fullPath = rawPath.startsWith('/') ? rawPath : (parentPath ? `${parentPath.replace(/\/$/, '')}/${rawPath}` : `/${rawPath}`);
        const titleNode = getProp(meta, 'title');
        let titleKey = null; let title = null;
        if (titleNode) {
          if (ts.isCallExpression(titleNode)) { const a = titleNode.arguments[0]; titleKey = a && strVal(a); title = resolveTitle(titleKey) || titleKey; }
          else { title = strVal(titleNode); }
        }
        const authNode = getProp(meta, 'authority');
        let authority = [];
        if (authNode && ts.isArrayLiteralExpression(authNode)) authority = authNode.elements.map((e) => strVal(e)).filter(Boolean);
        const hideInMenu = strVal(getProp(meta, 'hideInMenu')) === 'true' || (getProp(meta, 'hideInMenu') && getProp(meta, 'hideInMenu').kind === ts.SyntaxKind.TrueKeyword);
        const ignoreAccess = getProp(meta, 'ignoreAccess') && getProp(meta, 'ignoreAccess').kind === ts.SyntaxKind.TrueKeyword;
        let componentRel = null;
        if (compNode) {
          const texts = [];
          (function scan(n) { if (ts.isStringLiteral(n)) texts.push(n.text); ts.forEachChild(n, scan); })(compNode);
          const imp = texts.find((s) => s.startsWith('#/views/'));
          if (imp) componentRel = imp.replace('#/', '');
        }
        const currentTopName = topName || name || null;
        const currentTopTitle = topTitle || title || null;
        if (componentRel) {
          const vinfo = extractViewButtonInfo(componentRel);
          routes.push({
            file: relFile, topModule: currentTopName, topTitle: currentTopTitle, name, fullPath, rawPath,
            titleKey, title: title || titleKey, authority, hideInMenu: Boolean(hideInMenu), ignoreAccess: Boolean(ignoreAccess),
            component: componentRel, componentFile: path.join(WEB, componentRel).replace(/\\/g, '/'),
            ...vinfo,
          });
        }
        for (const child of node.properties) {
          if (ts.isPropertyAssignment(child) && child.name.getText().replace(/^['"]|['"]$/g, '') === 'children') visit(child.initializer, fullPath, currentTopName, currentTopTitle);
          else ts.forEachChild(child, (c) => visit(c, fullPath, currentTopName, currentTopTitle));
        }
        return;
      }
    }
    ts.forEachChild(node, (c) => visit(c, parentPath, topName, topTitle));
  }
  visit(sf, '', null, null);
}
for (const f of routeFiles) extractRoutesFromFile(f);

// ---------- frontend api ----------
const apiFiles = walk(path.join(WEB, 'api'), ['.ts']);
const frontendApis = [];
for (const file of apiFiles) {
  const txt = fs.readFileSync(file, 'utf8');
  const consts = {};
  for (const m of txt.matchAll(/(?:const|let)\s+([A-Za-z_]\w*)\s*=\s*['"`]([^'"`]+)['"`]/g)) consts[m[1]] = m[2];
  const subst = (u) => u.replace(/\$\{([A-Za-z_]\w*)\}/g, (x, k) => (k in consts ? consts[k] : x));
  const exportsIdx = [];
  for (const m of txt.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_]\w*)|export\s+const\s+([A-Za-z_]\w*)\s*=/g)) {
    exportsIdx.push({ name: m[1] || m[2], idx: m.index });
  }
  const endpoints = [];
  const pushEp = (fn, method, url) => {
    const norm = subst(url);
    if (endpoints.some((e) => e.fn === fn && e.method === method && e.url === norm)) return;
    endpoints.push({ fn: fn || null, method: method.toUpperCase(), url: norm });
  };
  const callRe = /requestClient\.(get|post|put|delete|patch|download|upload)(?:<[\s\S]*?>)?\s*\(\s*([`'"])((?:\\.|(?!\2)[\s\S])*?)\2/g;
  for (const m of txt.matchAll(callRe)) {
    const pos = m.index;
    let fn = null;
    for (const e of exportsIdx) if (e.idx < pos) fn = e.name;
    pushEp(fn, m[1], m[3]);
  }
  for (const m of txt.matchAll(/requestClient\(\s*\{[\s\S]{0,400}?url\s*:\s*([`'"])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
    const pos = m.index;
    let fn = null; for (const e of exportsIdx) if (e.idx < pos) fn = e.name;
    const seg = m[0];
    const mm = seg.match(/method\s*:\s*['"](\w+)['"]/);
    pushEp(fn, mm ? mm[1] : 'GET', m[2]);
  }
  if (endpoints.length) frontendApis.push({ file: path.relative(WEB, file).replace(/\\/g, '/'), exportCount: exportsIdx.length, exports: exportsIdx.map((e) => e.name), endpoints });
}

// ---------- backend mounts/routes ----------
const appTxt = fs.readFileSync(path.join(SERVER, 'app.js'), 'utf8');
const requireMap = {};
for (const m of appTxt.matchAll(/(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) requireMap[m[1]] = m[2];
const mounts = [];
for (const line of appTxt.split(/\r?\n/)) {
  if (!line.includes('app.use(')) continue;
  const m = line.match(/app\.use\(\s*['"]([^'"]+)['"]\s*,([\s\S]*)/);
  if (!m) continue;
  const mount = m[1]; const rest = m[2];
  let reqPath = null;
  const reqM = rest.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
  if (reqM) reqPath = reqM[1];
  else {
    for (const [k, v] of Object.entries(requireMap)) {
      if (new RegExp(`\\b${k}\\b`).test(rest) && v.startsWith('./')) { reqPath = v; break; }
    }
  }
  if (!reqPath) continue;
  if (!reqPath.startsWith('./')) continue;
  let resolved = path.resolve(SERVER, reqPath);
  if (!fs.existsSync(resolved)) { if (fs.existsSync(resolved + '.js')) resolved += '.js'; else if (fs.existsSync(resolved + '.cjs')) resolved += '.cjs'; else if (fs.existsSync(path.join(resolved, 'index.js'))) resolved = path.join(resolved, 'index.js'); }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) continue;
  if (!resolved.startsWith(SERVER)) continue;
  mounts.push({ mount, reqPath, file: path.relative(SERVER, resolved).replace(/\\/g, '/'), statement: line.trim().slice(0, 220) });
}
const RESERVED_TABLES = new Set(['select','where','lateral','values','set','dual','unnest','generate_series','jsonb_array_elements','jsonb_each','regexp_split_to_table','public']);
function resolveLocal(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  let base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, base + '.js', base + '.cjs', base + '.json', path.join(base, 'index.js')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile() && cand.startsWith(SERVER) && !cand.includes('node_modules')) return cand;
  }
  return null;
}
function collectGraph(file) {
  const visited = new Set(); const queue = [[file, 0]];
  while (queue.length) {
    const [f, depth] = queue.shift();
    if (visited.has(f) || depth > 4) continue;
    visited.add(f);
    if (!/\.(js|cjs|mjs)$/.test(f)) continue;
    let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const m of txt.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const r = resolveLocal(f, m[1]);
      if (r) queue.push([r, depth + 1]);
    }
  }
  return [...visited];
}
function tablesFromFiles(files) {
  const set = new Set();
  for (const f of files) {
    if (!/\.(js|cjs)$/.test(f) || !/\/(services|controllers|routes)\//.test(f.replace(/\\/g, '/'))) continue;
    let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const re = /(?:FROM|JOIN|INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE(?:\s+IF\s+EXISTS)?)\s+(?:ONLY\s+)?(?:public\.)?["']?([a-z_][a-z0-9_]*)["']?/gi;
    for (const m of txt.matchAll(re)) {
      const t = m[1].toLowerCase();
      if (!RESERVED_TABLES.has(t) && !/^(select|values|where|set|and|or|not|null)$/.test(t)) set.add(t);
    }
  }
  return [...set].sort();
}
const fileInfoCache = new Map();
function fileInfo(absFile) {
  if (fileInfoCache.has(absFile)) return fileInfoCache.get(absFile);
  const graph = collectGraph(absFile);
  const relFiles = graph.map((f) => path.relative(SERVER, f).replace(/\\/g, '/'));
  const info = { graphRelFiles: relFiles, services: relFiles.filter((f) => f.startsWith('services/')), controllers: relFiles.filter((f) => f.startsWith('controllers/')), tables: tablesFromFiles(graph) };
  fileInfoCache.set(absFile, info);
  return info;
}
const backendRoutes = [];
for (const mount of mounts) {
  const abs = path.join(SERVER, mount.file);
  const txt = fs.readFileSync(abs, 'utf8');
  const info = fileInfo(abs);
  const lines = txt.split(/\r?\n/);
  const re = /router\.(get|post|put|delete|patch)\s*\(\s*([`'"])((?:\\.|(?!\2)[\s\S])*?)\2/g;
  let m; let count = 0;
  while ((m = re.exec(txt)) !== null) {
    const pos = m.index;
    const lineNo = txt.slice(0, pos).split(/\r?\n/).length;
    const context = lines.slice(Math.max(0, lineNo - 1), Math.min(lines.length, lineNo + 8)).join(' ');
    const perms = [];
    for (const pm of context.matchAll(/require(?:Permission|AnyPermission|AllPermissions|Role|AnyRole|Roles|OneOfRoles)\s*\(([^)]*)\)/g)) {
      const quoted = [...pm[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
      if (quoted.length) perms.push({ guard: pm[0].slice(0, pm[0].indexOf('(')), values: quoted });
    }
    const routePath = m[3];
    const full = (mount.mount.replace(/\/$/, '') + '/' + routePath.replace(/^\//, '')).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
    backendRoutes.push({ mount: mount.mount, method: m[1].toUpperCase(), path: routePath, fullPath: full, file: mount.file, line: lineNo, permissions: perms, middlewareContext: context.replace(/\s+/g, ' ').slice(0, 320), services: info.services, tables: info.tables });
    count++;
  }
  mount.routeCount = count;
}
frontendApis.sort((a,b)=>a.file.localeCompare(b.file));
backendRoutes.sort((a,b)=>a.fullPath.localeCompare(b.fullPath)||a.method.localeCompare(b.method));
// orphan views: vue files not referenced by route components (exclude components/ subfolders)
const allVue = walk(path.join(WEB, 'views'), ['.vue']).map((f) => 'views/' + path.relative(path.join(WEB, 'views'), f).replace(/\\/g, '/'));
const usedViews = new Set(routes.map((r) => r.component));
const orphanViews = allVue.filter((v) => !usedViews.has(v) && !v.includes('/components/') && !v.endsWith('.spec.ts'));

const out = {
  generatedAt: new Date().toISOString(),
  baseline: { repo: 'ljt8825-hash/HSE', branch: 'integration/hse-go-live-acceleration-03', head: '6a8889649e1d0484aa800010bfd473417ada8596', tree: '75ae5b66c65ed1cd53a1af283094761b604ee0b4', parent: 'f1517b8996484d9effd83282116a7981562f5d5e' },
  counts: {
    routeFiles: routeFiles.length, leafRoutes: routes.length, uniqueComponents: new Set(routes.map((r) => r.component)).size,
    routesHiddenInMenu: routes.filter((r) => r.hideInMenu).length, routesPublicIgnoreAccess: routes.filter((r) => r.ignoreAccess).length,
    frontendApiFiles: frontendApis.length, frontendEndpointDefs: frontendApis.reduce((a, b) => a + b.endpoints.length, 0),
    backendMountsWithRouteFile: mounts.length, backendRouteFiles: new Set(backendRoutes.map((r) => r.file)).size, backendRoutes: backendRoutes.length,
    allVueViews: allVue.length, orphanVueViews: orphanViews.length,
  },
  routes, frontendApis, backendMounts: mounts.map((m) => ({ mount: m.mount, file: m.file, routeCount: m.routeCount || 0 })), backendRoutes, orphanViews,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.counts, null, 2));
console.log('topModules:', JSON.stringify([...new Set(routes.map((r) => r.topModule + ':' + r.topTitle))], null, 2));

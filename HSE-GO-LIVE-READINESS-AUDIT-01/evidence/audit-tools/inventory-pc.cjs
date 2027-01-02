const fs = require('fs');
const path = require('path');

const REPO = 'F:/hse-preproduction-fix07/worktrees/security-fix02';
const APP = path.join(REPO, '安全看板vben/apps/web-naive');
const SRC = path.join(APP, 'src');
const MODDIR = path.join(SRC, 'router/routes/modules');

function findObjectStart(src, idx) {
  let depth = 0;
  for (let i = idx; i >= 0; i--) {
    const c = src[i];
    if (c === '}') depth++;
    else if (c === '{') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}
function extractString(block, key) {
  const m = new RegExp(`${key}:\\s*['"]([^'"]+)['"]`).exec(block);
  return m ? m[1] : '';
}
function extractAuthority(block) {
  const m = /authority:\s*\[([^\]]*)\]/.exec(block);
  if (!m) return [];
  return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map(x => x[1]);
}

const files = fs.readdirSync(MODDIR).filter(f => f.endsWith('.ts') && f !== 'mw.ts');
const all = [];
for (const f of files) {
  const file = path.join(MODDIR, f);
  const src = fs.readFileSync(file, 'utf8');
  const re = /component:\s*\(\)\s*=>\s*import\(\s*['"](#\/views\/[^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    const start = findObjectStart(src, m.index);
    const block = src.slice(start, m.index + m[0].length);
    const importPath = m[1];
    const relPath = importPath.replace(/^#\//, 'src/');
    all.push({
      moduleFile: f,
      name: extractString(block, 'name'),
      path: extractString(block, 'path'),
      title: extractString(block, 'title'),
      authority: extractAuthority(block),
      hideInMenu: /hideInMenu:\s*true/.test(block),
      keepAlive: /keepAlive:\s*true/.test(block),
      component: importPath,
      sourceFile: { importPath, relPath, absPath: path.join(APP, relPath) },
    });
  }
  // Non-component menu/redirect entries (for route tree completeness)
  const routeRe = /name:\s*['"]([^'"]+)['"][\s\S]{0,260}?path:\s*['"]([^'"]+)['"]/g;
  // skip; leaf component routes are the audit unit
}

const viewCache = new Map();
function analyzeFile(abs) {
  if (!abs || !fs.existsSync(abs)) return null;
  if (viewCache.has(abs)) return viewCache.get(abs);
  const text = fs.readFileSync(abs, 'utf8');
  const lines = text.split(/\r?\n/).length;
  const apiImports = [...text.matchAll(/from\s+['"]([^'"]*api[^'"]*)['"]/g)].map(m => m[1]);
  let apiUrls = new Set();
  const apiFiles = [];
  for (const imp of apiImports) {
    let p = null;
    if (imp.startsWith('#/')) p = path.join(SRC, imp.slice(2));
    else if (imp.startsWith('.')) p = path.resolve(path.dirname(abs), imp);
    if (!p) continue;
    const candidates = [p + '.ts', path.join(p, 'index.ts'), p];
    const real = candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile());
    if (!real) continue;
    apiFiles.push(path.relative(APP, real));
    const at = fs.readFileSync(real, 'utf8');
    for (const mm of at.matchAll(/requestClient\s*\.\s*(get|post|put|delete|patch|download)(?:\s*<[\s\S]*?>)?\s*\(\s*([`'"])([\s\S]*?)\2/g)) {
      const u = mm[3].replace(/\s+/g, ' ').trim().slice(0, 160);
      if (u) apiUrls.add(`${mm[1].toUpperCase()} ${u}`);
    }
    for (const mm of at.matchAll(/['"`](\/api\/[^'"`\s?]+)/g)) apiUrls.add(mm[1]);
  }
  const localUrls = [...text.matchAll(/['"`](\/api\/[^'"`\s?]+)/g)].map(x => x[1]);
  localUrls.forEach(u => apiUrls.add(u));
  const res = {
    lines,
    bytes: Buffer.byteLength(text),
    apiImports,
    apiFiles: [...new Set(apiFiles)],
    apiUrls: [...apiUrls].sort(),
    markers: {
      todo: (text.match(/\bTODO\b|\bFIXME\b/g) || []).length,
      devPlaceholder: (text.match(/开发中|敬请期待|暂未开放|建设中|占位页面|功能开发/g) || []).length,
      mock: (text.match(/\bmock\b|模拟数据|假数据|mockData/gi) || []).length,
      alert: (text.match(/\balert\(/g) || []).length,
      tryCatch: (text.match(/\btry\s*\{/g) || []).length,
      useMessage: (text.match(/useMessage|message\.(error|warning|success|info)/g) || []).length,
      onMounted: (text.match(/onMounted\s*\(/g) || []).length,
      button: (text.match(/<n-button|<NButton|n-button/g) || []).length,
      dataTable: (text.match(/<n-data-table|<NDataTable|n-data-table/g) || []).length,
      form: (text.match(/<n-form|<NForm|n-form/g) || []).length,
      modalDrawer: (text.match(/<n-modal|<n-drawer|<NModal|<NDrawer|n-modal|n-drawer/g) || []).length,
      upload: (text.match(/upload|上传/gi) || []).length,
      exportImport: (text.match(/导出|导入/g) || []).length,
      deleteAction: (text.match(/删除|批量删除/g) || []).length,
    },
  };
  viewCache.set(abs, res);
  return res;
}

for (const r of all) r.view = analyzeFile(r.sourceFile.absPath);

// inspect route glob count (all modules incl hidden)
const output = { generatedAt: new Date().toISOString(), repo: REPO, app: APP, moduleFiles: files, componentRouteCount: all.length, routes: all };
fs.writeFileSync('F:/hse-go-live-readiness-audit-01/evidence/audit-tools/pc-route-inventory.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify({ moduleFiles: files.length, componentRoutes: all.length, missingViewFiles: all.filter(r => !r.view).map(r => r.sourceFile.relPath) }, null, 2));
all.forEach((r, i) => {
  console.log([String(i + 1).padStart(2, '0'), r.path, r.title, (r.authority || []).join('+'), r.hideInMenu ? 'HIDDEN' : 'MENU', r.sourceFile.relPath, r.view ? `${r.view.lines}L/${r.view.apiUrls.length}api/try=${r.view.markers.tryCatch}/msg=${r.view.markers.useMessage}/todo=${r.view.markers.todo}/dev=${r.view.markers.devPlaceholder}/mock=${r.view.markers.mock}` : 'NOFILE'].join(' | '));
});

// Read-only scanner for backend module inventory. Does NOT touch the repo.
const fs = require('fs');
const path = require('path');

const REPO = 'F:\\hse-production-acceleration-01\\worktrees\\business-integration-frontend-01';
const SERVER = path.join(REPO, 'server');
const OUT = path.join(__dirname, 'raw-inventory.json');

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (ext.some(x => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

// ---- mount prefixes from app.js ----
const appJs = fs.readFileSync(path.join(SERVER, 'app.js'), 'utf8');
const mounts = [];
const mountRe = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*(?:require\(['"]([^'"]+)['"]\)|([a-zA-Z0-9_$]+Routes|[a-zA-Z0-9_$]+))/g;
let m;
while ((m = mountRe.exec(appJs))) {
  mounts.push({ prefix: m[1], require: m[2] || m[3] });
}

// ---- route endpoint extraction ----
const routeFiles = walk(path.join(SERVER, 'routes'), ['.js'])
  .filter(f => !f.includes('.bak-') && !f.endsWith('.test.js'));

const endpointRe = /(?:router|r|subRouter|sub|routerSub)\.(get|post|put|delete|patch)\(\s*['"`]([^'"`]+)['"`]/;
const guardRe = /requireRole\(\s*['"]([^'"]+)['"]/g;
const permRe = /requirePermission\(\s*['"]([^'"]+)['"]/g;

const endpoints = [];
for (const f of routeFiles) {
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  const rel = path.relative(SERVER, f).replace(/\\/g, '/');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const em = line.match(endpointRe);
    if (em) {
      // guards are on the same declaration line (declarations are one-liners in this codebase)
      const block = line;
      const roles = [...block.matchAll(guardRe)].map(x => x[1]);
      const perms = [...block.matchAll(permRe)].map(x => x[1]);
      endpoints.push({
        file: rel,
        line: i + 1,
        method: em[1].toUpperCase(),
        path: em[2],
        auth: 'jwt',
        roles,
        permission: perms,
      });
    }
  }
}

// ---- controllers / services ----
function list(dir) {
  return walk(path.join(SERVER, dir), ['.js'])
    .filter(f => !f.includes('.bak-') && !f.endsWith('.test.js'))
    .map(f => path.relative(SERVER, f).replace(/\\/g, '/'));
}

// ---- SQL tables ----
const sqlDirs = [path.join(SERVER, 'db', 'migrations'), path.join(SERVER, 'sql'), path.join(REPO, 'sql')];
const sqlFiles = sqlDirs.flatMap(d => walk(d, ['.sql']));
const tableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)/gi;
const tables = {};
for (const f of sqlFiles) {
  const txt = fs.readFileSync(f, 'utf8');
  const rel = path.relative(REPO, f).replace(/\\/g, '/');
  const t = [...txt.matchAll(tableRe)].map(x => x[1]);
  if (t.length) tables[rel] = [...new Set(t)];
}

// ---- tests ----
const testDirs = ['__tests__', 'tests', 'test'];
const tests = {};
for (const d of testDirs) {
  tests[d] = walk(path.join(SERVER, d), ['.test.js', '.test.cjs', '.spec.js'])
    .map(f => path.relative(SERVER, f).replace(/\\/g, '/'));
}

// ---- outbox / workers ----
const workers = list('workers');
const outboxServices = walk(path.join(SERVER, 'services'), ['.js'])
  .filter(f => /outbox|syncOutbox|feishuSync|feishuBitable|feishuOutbox/.test(f))
  .map(f => path.relative(SERVER, f).replace(/\\/g, '/'));

const result = { mounts, endpoints, controllers: list('controllers'), services: list('services'), tables, tests, workers, outboxServices, sqlFiles: sqlFiles.map(f => path.relative(REPO, f).replace(/\\/g, '/')) };
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log('mounts', mounts.length, 'endpoints', endpoints.length, 'controllers', result.controllers.length, 'services', result.services.length, 'sqlFiles', sqlFiles.length);

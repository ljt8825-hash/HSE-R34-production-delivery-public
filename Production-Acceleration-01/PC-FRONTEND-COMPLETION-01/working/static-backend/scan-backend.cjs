/*
 * 只读后端路由扫描器（source-based）
 * 解析 server/app.js 挂载表 + 递归展开聚合子路由，抽取 method/path/中间件/handler。
 * 不 require、不启动服务、不连库。仅正则/字符串读取。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const SERVER = path.join(BASE, 'server');

function read(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } }

function resolveRequire(fromFile, rel) {
  if (!rel.startsWith('.')) return null; // 第三方包，忽略
  const dir = path.dirname(fromFile);
  let target = path.join(dir, rel);
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  if (fs.existsSync(target + '.js')) return target + '.js';
  if (fs.existsSync(path.join(target, 'index.js'))) return path.join(target, 'index.js');
  if (fs.existsSync(path.join(target, 'main.js'))) return path.join(target, 'main.js');
  return null;
}

const METHOD_RE = /router\s*\.\s*(get|post|put|delete|patch|all)\s*\(\s*(?:\[(.*?)\]|['"`]([^`'"]+)['"`])/g;
const USE_RE = /router\s*\.\s*use\s*\(\s*(?:['"`]([^`'"]+)['"`])?\s*,?\s*require\s*\(\s*['"`]([^`'"]+)['"`]\s*\)/g;
const APP_USE_RE = /app\s*\.\s*use\s*\(\s*['"`]([^`'"]+)['"`][^;]*?require\s*\(\s*['"`]([^`'"]+)['"`]\s*\)/g;

// 提取 requireRole('a','b') 参数（在中间件位置出现的文本）
function extractRoleArgs(chunk) {
  const roles = [];
  const re = /requireRole\s*\(\s*([^)]*)\)/g;
  let m;
  while ((m = re.exec(chunk)) !== null) {
    const args = m[1].match(/['"`]([^`'"]+)['"`]/g) || [];
    for (const a of args) roles.push(a.replace(/['"`]/g, ''));
  }
  return [...new Set(roles)];
}

const SQL_TABLE_RE = /(?:FROM|INTO|UPDATE|JOIN)\s+(?:public\.)?([a-z_][a-z0-9_]*)/ig;

function extractTables(text) {
  const tables = new Set();
  let m;
  SQL_TABLE_RE.lastIndex = 0;
  const NOISE = /^(select|where|set|values|from|into|update|join|information_schema|pg_catalog|public|jsonb|json|array|row|record)$/i;
  while ((m = SQL_TABLE_RE.exec(text)) !== null) {
    const t = m[1].toLowerCase();
    if (!NOISE.test(t)) tables.add(t);
  }
  return [...tables];
}

function extractRequires(text) {
  const reqs = [];
  const re = /require\s*\(\s*['"`]([^`'"]+)['"`]\s*\)/g;
  let m;
  while ((m = re.exec(text)) !== null) reqs.push(m[1]);
  return reqs;
}

// 扫描一个路由文件，返回 { endpoints: [], subMounts: [{prefix, require}] }
function scanRouteFile(file, prefix) {
  const text = read(file);
  const out = { endpoints: [], subMounts: [], controllers: [], services: [], tables: [] };
  if (text == null) return out;
  const lines = text.split(/\r?\n/);

  let m;
  USE_RE.lastIndex = 0;
  while ((m = USE_RE.exec(text)) !== null) {
    out.subMounts.push({ prefix: m[1] || '/', require: m[2] });
  }

  const reqs = extractRequires(text);
  for (const r of reqs) {
    if (/controllers\//.test(r)) out.controllers.push(r);
    else if (/services\//.test(r)) out.services.push(r);
  }
  out.tables = extractTables(text);

  // 端点：跨行读取，用 METHOD_RE 找到起始位置后，定位到该行/若干行内的 handler
  METHOD_RE.lastIndex = 0;
  while ((m = METHOD_RE.exec(text)) !== null) {
    const method = m[1].toUpperCase();
    let relPaths = [];
    if (m[2] !== undefined) {
      relPaths = (m[2].match(/['"`]([^`'"]+)['"`]/g) || []).map((s) => s.replace(/['"`]/g, ''));
    } else {
      relPaths = [m[3]];
    }
    const before = text.slice(0, m.index);
    const lineNo = before.split(/\r?\n/).length;
    const lineText = lines[lineNo - 1] || '';
    const roles = extractRoleArgs(lineText);
    const hasAuthMiddleware = /authMiddleware/.test(lineText);
    let handler = null;
    const hm = lineText.match(/(?:ctl|controller|ctrl|service|svc)\s*\.\s*([A-Za-z0-9_]+)/);
    if (hm) handler = hm[1];
    else if (/async\s*\(/.test(lineText)) handler = 'inline-async';
    for (const relPath of relPaths) {
      out.endpoints.push({
        method,
        relPath,
        fullPath: joinPath(prefix, relPath),
        file,
        line: lineNo,
        roles,
        hasAuthMiddleware,
        handler,
      });
    }
  }
  return out;
}

function joinPath(a, b) {
  const clean = (x) => String(x || '').replace(/\/+/g, '/').replace(/\/$/, '');
  return clean(a) + clean(b);
}

function main() {
  const appText = read(path.join(SERVER, 'app.js')) || '';
  // 变量 require 映射：const authRoutes = require('./routes/auth');
  const varRequire = new Map();
  const VAR_RE = /(?:const|let|var)\s+([A-Za-z0-9_]+)\s*=\s*require\s*\(\s*['"`]([^`'"]+)['"`]\s*\)/g;
  let vm;
  while ((vm = VAR_RE.exec(appText)) !== null) {
    varRequire.set(vm[1], vm[2]);
  }
  // 顶层挂载：两种形式
  //  app.use('/mount', require('./x'))
  //  app.use('/mount', varName)
  const topMounts = [];
  let m;
  APP_USE_RE.lastIndex = 0;
  while ((m = APP_USE_RE.exec(appText)) !== null) {
    topMounts.push({ mount: m[1], require: m[2] });
  }
  const APP_USE_VAR_RE = /app\s*\.\s*use\s*\(\s*['"`]([^`'"]+)['"`]\s*,\s*([A-Za-z0-9_]+)\s*\)/g;
  let mv;
  while ((mv = APP_USE_VAR_RE.exec(appText)) !== null) {
    const req = varRequire.get(mv[2]);
    if (req) topMounts.push({ mount: mv[1], require: req });
  }

  const endpoints = [];
  const fileCache = new Set();
  const fileMeta = new Map(); // real -> {controllers, services, tables}

  function walk(mount, relFile, depth) {
    if (depth > 6) return;
    const real = resolveRequire(path.join(SERVER, 'app.js'), relFile);
    if (!real || fileCache.has(real)) return;
    fileCache.add(real);
    const scanned = scanRouteFile(real, mount);
    fileMeta.set(real, { controllers: scanned.controllers, services: scanned.services, tables: scanned.tables });
    for (const ep of scanned.endpoints) {
      ep.mount = mount;
      ep.relFile = relFile;
      ep.controllers = scanned.controllers;
      ep.services = scanned.services;
      ep.tables = scanned.tables;
      endpoints.push(ep);
    }
    for (const sub of scanned.subMounts) {
      const subFile = resolveRequire(real, sub.require);
      if (subFile) walk(joinPath(mount, sub.prefix), './' + path.relative(SERVER, subFile).replace(/\\/g, '/'), depth + 1);
    }
  }

  for (const t of topMounts) walk(t.mount, t.require, 0);

  // 传播：读取 controller/service 文件，合并其表与 service 依赖
  function resolveFrom(baseFile, rel) {
    if (!rel.startsWith('.')) return null;
    const t = resolveRequire(baseFile, rel);
    return t;
  }
  const extraTables = new Map(); // real -> Set tables
  for (const [real, meta] of fileMeta) {
    const tset = new Set(meta.tables);
    for (const c of [...meta.controllers, ...meta.services]) {
      const cf = resolveFrom(real, c);
      if (!cf) continue;
      const ctext = read(cf) || '';
      for (const t of extractTables(ctext)) tset.add(t);
      // controller 再依赖的 service
      for (const r of extractRequires(ctext)) {
        if (/services\//.test(r)) {
          const sf = resolveFrom(cf, r);
          if (sf) {
            const stext = read(sf) || '';
            for (const t of extractTables(stext)) tset.add(t);
            if (!meta.services.includes(r)) meta.services.push(r);
          }
        }
      }
    }
    extraTables.set(real, [...tset]);
  }
  for (const ep of endpoints) {
    ep.tables = extraTables.get(ep.file) || ep.tables;
  }

  // 输出
  const rel = endpoints.map((e) => ({
    mount: e.mount,
    method: e.method,
    fullPath: e.fullPath,
    file: path.relative(SERVER, e.file).replace(/\\/g, '/'),
    line: e.line,
    roles: e.roles,
    hasAuthMiddleware: e.hasAuthMiddleware,
    handler: e.handler,
    controllers: (e.controllers || []).map((c) => c.replace(/^.*\//, '')),
    services: (e.services || []).map((s) => s.replace(/^.*\//, '')),
    tables: e.tables || [],
  }));

  const summary = {
    appMounts: topMounts.length,
    routeFilesScanned: fileCache.size,
    endpoints: rel.length,
  };
  const out = { summary, endpoints: rel };
  const dest = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/static-backend/backend-routes-scanned.json';
  fs.writeFileSync(dest, JSON.stringify(out, null, 2), 'utf8');
  console.log('appMounts', summary.appMounts, 'files', summary.routeFilesScanned, 'endpoints', summary.endpoints);
  // 按挂载统计
  const byMount = {};
  for (const e of rel) byMount[e.mount] = (byMount[e.mount] || 0) + 1;
  console.log(JSON.stringify(byMount, null, 2));
}

main();

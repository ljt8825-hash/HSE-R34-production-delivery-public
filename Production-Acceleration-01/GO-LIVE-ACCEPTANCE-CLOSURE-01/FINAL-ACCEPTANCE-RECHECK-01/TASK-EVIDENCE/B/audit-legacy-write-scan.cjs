'use strict';
/*
 * 任务 B：全仓库隐患旧台账写路径静态扫描器（只读，不连接数据库）。
 * 扫描 server 范围内四个旧台账表：
 *   hazard_record / rectification_task / rectification_action / review_record
 * 分类每条命中：
 *   WRITE  = 该行同时出现写动词（INSERT INTO / UPDATE / DELETE FROM / TRUNCATE / ON CONFLICT）与旧表名
 *   READ   = 其余（SELECT/JOIN/计数/注释/列名引用）
 * 排除：node_modules、__tests__、test/tests、*.test.js、db/audit、sql/_migration_backups、*.bak*
 */
const fs = require('fs');
const path = require('path');

const SERVER_ROOT = path.join(__dirname, '..', '..', '..', 'worktrees', 'wt-b', 'server');
const LEGACY = ['hazard_record', 'rectification_task', 'rectification_action', 'review_record'];
const WRITE_VERB = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE|ON\s+CONFLICT)\b/i;
const SCAN_DIRS = ['routes', 'services', 'controllers', 'workers', 'scripts', 'db', 'sql'];

const EXCLUDE_DIR_PARTS = ['node_modules', '__tests__', 'test', 'tests', 'audit', '_migration_backups'];
const EXCLUDE_FILE_RE = /(\.test\.js$|\.spec\.js$|\.bak)/i;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (EXCLUDE_DIR_PARTS.includes(e.name)) continue;
      walk(full, out);
    } else if (/\.(js|cjs|ts|sql)$/i.test(e.name)) {
      if (EXCLUDE_FILE_RE.test(e.name)) continue;
      out.push(full);
    }
  }
  return out;
}

function stripComments(line) {
  return line.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const files = [];
const summary = { filesWithLegacyRef: 0, writeHits: 0, readHits: 0, byTable: {} };
for (const t of LEGACY) summary.byTable[t] = { write: 0, read: 0 };

for (const dir of SCAN_DIRS) {
  for (const file of walk(path.join(SERVER_ROOT, dir))) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const refs = [];
    lines.forEach((raw, idx) => {
      const line = stripComments(raw);
      const tables = LEGACY.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(line));
      if (!tables.length) return;
      const isWrite = WRITE_VERB.test(line);
      for (const table of tables) {
        refs.push({
          line: idx + 1,
          table,
          kind: isWrite ? 'WRITE' : 'READ',
          snippet: raw.trim().slice(0, 200),
        });
        summary.byTable[table][isWrite ? 'write' : 'read'] += 1;
      }
    });
    if (refs.length) {
      summary.filesWithLegacyRef += 1;
      summary.writeHits += refs.filter((r) => r.kind === 'WRITE').length;
      summary.readHits += refs.filter((r) => r.kind === 'READ').length;
      files.push({
        file: path.relative(SERVER_ROOT, file).replace(/\\/g, '/'),
        refs,
      });
    }
  }
}

const report = {
  scannedAt: new Date().toISOString(),
  serverRoot: SERVER_ROOT,
  legacyTables: LEGACY,
  excludeDirParts: EXCLUDE_DIR_PARTS,
  summary,
  files,
};

const outPath = path.join(__dirname, 'legacy-ledger-write-inventory.json');
fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(`files=${summary.filesWithLegacyRef} writeHits=${summary.writeHits} readHits=${summary.readHits}`);
console.log('byTable=', JSON.stringify(summary.byTable));
console.log('out=', outPath);

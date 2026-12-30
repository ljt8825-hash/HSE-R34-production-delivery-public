#!/usr/bin/env node
/**
 * FIX04 WP-A — 候选仓库数据库迁移/DDL 文件清单与风险静态盘点（只读，不连接数据库）。
 * 用法：node deploy/fix04/inventory-migrations.cjs --out migration-inventory.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
if (!outFile) { console.error('用法: node deploy/fix04/inventory-migrations.cjs --out <json>'); process.exit(2); }

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function classify(rel) {
  if (rel.startsWith('server/db/migrations/')) return 'core_migration';
  if (rel.includes('/pending-approval/')) return 'pending_approval';
  if (rel.startsWith('server/sql/')) return 'legacy_sql_or_doc';
  if (rel.startsWith('server/db/')) return 'db_doc_or_config';
  return 'other';
}
function flags(text) {
  const up = text.toUpperCase();
  const has = (re) => re.test(up);
  return {
    createTable: has(/\bCREATE\s+TABLE\b/),
    alterTable: has(/\bALTER\s+TABLE\b/),
    dropTable: has(/\bDROP\s+TABLE\b/),
    dropColumn: has(/\bDROP\s+COLUMN\b/),
    truncate: has(/\bTRUNCATE\b/),
    deleteDml: has(/\bDELETE\s+FROM\b/),
    updateDml: has(/\bUPDATE\s+\w/),
    createIndex: has(/\bCREATE\s+(UNIQUE\s+)?INDEX\b/),
    createUniqueConstraint: has(/\bADD\s+CONSTRAINT\b[\s\S]{0,80}\bUNIQUE\b|\bCREATE\s+UNIQUE\s+INDEX\b/),
    grantOrRevoke: has(/\bGRANT\b|\bREVOKE\b/),
    transaction: has(/\bBEGIN\b/) && has(/\bCOMMIT\b/),
    rollbackStatement: has(/\bROLLBACK\b/),
    externalApprovalMarker: /EXTERNAL_APPROVAL_REQUIRED|APPROVAL_REQUIRED|PENDING_APPROVAL/i.test(text),
  };
}

const roots = [
  path.join(root, 'server', 'db', 'migrations'),
  path.join(root, 'server', 'sql'),
  path.join(root, 'deploy', 'fix04'),
];
const files = [];
for (const base of roots) {
  for (const file of walk(base)) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    if (!/\.(sql|json|md|cjs|js|sh)$/i.test(file)) continue;
    if (rel.startsWith('deploy/fix04/') && !/\.sql$/i.test(file)) continue;
    const buf = fs.readFileSync(file);
    const text = buf.toString('utf8');
    const cls = classify(rel);
    if (cls === 'db_doc_or_config' && !/\.sql$/i.test(file)) continue;
    const risk = flags(text);
    files.push({
      path: rel,
      classification: cls,
      sha256: sha256(buf),
      bytes: buf.length,
      riskFlags: risk,
      requiresDbaReview: cls === 'pending_approval' || cls === 'core_migration' || Object.values(risk).some(Boolean),
    });
  }
}
files.sort((a, b) => a.path.localeCompare(b.path));
const counts = {};
for (const f of files) counts[f.classification] = (counts[f.classification] || 0) + 1;
const summary = {
  totalFiles: files.length,
  byClassification: counts,
  pendingApprovalFiles: files.filter((f) => f.classification === 'pending_approval').map((f) => f.path),
  dangerousFlagFiles: files.filter((f) => f.riskFlags.dropTable || f.riskFlags.dropColumn || f.riskFlags.truncate || f.riskFlags.deleteDml || f.riskFlags.updateDml || f.riskFlags.grantOrRevoke).map((f) => f.path),
  coreMigrationFiles: files.filter((f) => f.classification === 'core_migration' && f.path.endsWith('.sql')).map((f) => f.path),
};
const out = {
  tool: 'HSE-Sprint-13-FIX04/inventory-migrations.cjs',
  generatedAt: new Date().toISOString(),
  readOnlyStaticInventory: true,
  summary,
  files,
};
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(path.resolve(outFile), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ok: true, totalFiles: files.length, summary: { byClassification: counts, pendingApprovalFiles: summary.pendingApprovalFiles.length, dangerousFlagFiles: summary.dangerousFlagFiles.length }, outFile }));
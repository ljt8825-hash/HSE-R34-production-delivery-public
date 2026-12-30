#!/usr/bin/env node
/**
 * Sprint-11 WP-E 发布门禁 — 两份数据库指纹比对
 *
 * 用法：
 *   node deploy/tests/sprint11/db-compare.cjs --source source.json --target restore.json
 * 退出码：0 = 完全一致；1 = 存在差异（缺失表/行数/校验和）；2 = 参数或文件错误。
 */
'use strict';

const fs = require('fs');

function main() {
  const args = process.argv.slice(2);
  const srcIdx = args.indexOf('--source');
  const tgtIdx = args.indexOf('--target');
  if (srcIdx < 0 || tgtIdx < 0) { console.error('需要 --source 与 --target'); process.exit(2); }
  const src = JSON.parse(fs.readFileSync(args[srcIdx + 1], 'utf8'));
  const tgt = JSON.parse(fs.readFileSync(args[tgtIdx + 1], 'utf8'));

  const srcMap = new Map(src.tables.map((t) => [t.table, t]));
  const tgtMap = new Map(tgt.tables.map((t) => [t.table, t]));

  const onlyInSource = [...srcMap.keys()].filter((k) => !tgtMap.has(k));
  const onlyInTarget = [...tgtMap.keys()].filter((k) => !srcMap.has(k));
  const rowDiff = [];
  const checksumDiff = [];
  for (const k of srcMap.keys()) {
    if (!tgtMap.has(k)) continue;
    const s = srcMap.get(k); const t = tgtMap.get(k);
    if (s.count !== t.count) rowDiff.push({ table: k, source: s.count, target: t.count });
    if ((s.checksum || null) !== (t.checksum || null)) checksumDiff.push({ table: k, source: s.checksum, target: t.checksum });
  }

  const report = {
    source: { db: src.source.database, tableCount: src.tableCount, totalRows: src.totalRows },
    target: { db: tgt.source.database, tableCount: tgt.tableCount, totalRows: tgt.totalRows },
    onlyInSource, onlyInTarget, rowDiff, checksumDiff,
    identical: onlyInSource.length === 0 && onlyInTarget.length === 0 && rowDiff.length === 0 && checksumDiff.length === 0,
  };
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.identical ? 0 : 1);
}

main().catch((err) => { console.error(err.message || err); process.exit(2); });

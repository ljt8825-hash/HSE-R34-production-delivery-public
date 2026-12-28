#!/usr/bin/env node
/**
 * R03 WP0 可重复核验脚本：只读重扫 D 盘源目录与仓库 miniprogram/ 目录，逐文件比对 manifest SHA256/size。
 * 用法：node scripts/r03/verify-miniprogram-preservation.cjs [repoRoot]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function walkFiles(root) {
  const out = new Map();
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.set(rel, full);
    }
  }
  walk(root);
  return out;
}

function main() {
  const repoRoot = process.argv[2] || path.resolve(__dirname, '..', '..');
  const manifestPath = path.join(repoRoot, 'scripts', 'r03', 'preservation', 'd-miniprogram-sha256-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const srcRoot = manifest.sourceRoot;
  const dstRoot = path.join(repoRoot, 'miniprogram');
  const srcMap = walkFiles(srcRoot);
  const dstMap = walkFiles(dstRoot);

  const results = [];
  for (const entry of manifest.files) {
    const sPath = srcMap.get(entry.path);
    const dPath = dstMap.get(entry.path);
    const sHash = sPath ? sha256(fs.readFileSync(sPath)) : null;
    const dHash = dPath ? sha256(fs.readFileSync(dPath)) : null;
    results.push({ path: entry.path, srcMatch: sHash === entry.sha256, dstMatch: dHash === entry.sha256 });
  }
  const srcUnchanged = srcMap.size === manifest.preCopyCount && results.every((r) => r.srcMatch);
  const dstIntact = dstMap.size === manifest.preCopyCount && results.every((r) => r.dstMatch);
  const report = {
    verifiedAt: new Date().toISOString(),
    manifestFiles: manifest.preCopyCount,
    srcFileCountNow: srcMap.size,
    dstFileCountNow: dstMap.size,
    sourceDUnchanged: srcUnchanged,
    targetRepoMiniprogramIntact: dstIntact,
    srcMismatches: results.filter((r) => !r.srcMatch).map((r) => r.path),
    dstMismatches: results.filter((r) => !r.dstMatch).map((r) => r.path),
    pass: srcUnchanged && dstIntact,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main();

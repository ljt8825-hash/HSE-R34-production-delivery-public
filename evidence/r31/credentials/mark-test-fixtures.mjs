import fs from 'node:fs';
import path from 'node:path';

const [workspace, findingsPath] = process.argv.slice(2);
if (!workspace || !findingsPath) {
  console.error('usage: node mark-test-fixtures.mjs <workspace> <findings-json>');
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const targets = new Map();
for (const f of report.findings || []) {
  const key = `${f.file}\u0000${f.line}`;
  if (!targets.has(key)) targets.set(key, { file: f.file, line: f.line, variable: f.variable });
}
let changedLines = 0;
let changedFiles = 0;
const files = new Map();
for (const t of targets.values()) {
  if (!files.has(t.file)) files.set(t.file, []);
  files.get(t.file).push(t);
}
for (const [rel, items] of files) {
  const abs = path.join(workspace, rel);
  const raw = fs.readFileSync(abs, 'utf8');
  const lines = raw.split('\n');
  let fileChanged = false;
  for (const t of items) {
    const idx = t.line - 1;
    const before = lines[idx];
    if (before === undefined) throw new Error(`missing line ${rel}:${t.line}`);
    const key = t.variable;
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const occRe = new RegExp(`${escaped}(?=\\s*(?:[:=]|\\|\\|))`, 'gi');
    let last = null;
    let om;
    while ((om = occRe.exec(before)) !== null) last = om;
    if (!last) throw new Error(`key not found in ${rel}:${t.line}`);
    const start = last.index + last[0].length;
    const rest = before.slice(start);
    const literalRe = /(['"`])([^'"`\n]{6,})\1/;
    const m = literalRe.exec(rest);
    if (!m) throw new Error(`literal not found in ${rel}:${t.line}`);
    const newRest = rest.replace(literalRe, (full, q, v) => (v.startsWith('TEST_ONLY_') ? full : `${q}TEST_ONLY_${v}${q}`));
    lines[idx] = before.slice(0, start) + newRest;
    if (lines[idx] !== before) {
      fileChanged = true;
      changedLines++;
    }
  }
  if (fileChanged) {
    fs.writeFileSync(abs, lines.join('\n'), 'utf8');
    changedFiles++;
  }
}
console.log(JSON.stringify({ changedFiles, changedLines, plaintextPrinted: false }));
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PKG = 'F:/hse-go-live-readiness-audit-01';
const ZIP = 'HSE-GO-LIVE-READINESS-AUDIT-01.zip';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function walk(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    const rel = path.relative(base, p).replace(/\\/g, '/');
    if (ent.isDirectory()) walk(p, base, out);
    else if (ent.isFile()) out.push({ abs: p, rel });
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}
const excluded = new Set(['REMOTE_VERIFY.json', 'SHA256SUMS', 'FILE_SIZES', ZIP]);
const payload = walk(PKG).filter(f => !excluded.has(f.rel));
const shaOf = new Map();
for (const f of payload) shaOf.set(f.rel, sha256(fs.readFileSync(f.abs)));
fs.writeFileSync(path.join(PKG, 'SHA256SUMS'), payload.map(f => `${shaOf.get(f.rel)}  ${f.rel}`).join('\n') + '\n');
const sizeExcluded = new Set(['REMOTE_VERIFY.json', 'SHA256SUMS', 'FILE_SIZES', ZIP]);
const sizeFiles = walk(PKG).filter(f => !sizeExcluded.has(f.rel));
fs.writeFileSync(path.join(PKG, 'FILE_SIZES'), sizeFiles.map(f => `${fs.statSync(f.abs).size}\t${f.rel}`).join('\n') + '\n');
console.log(JSON.stringify({ payloadFiles: payload.length, sha256Files: payload.length, fileSizesFiles: sizeFiles.length, sha256SumsBytes: fs.statSync(path.join(PKG, 'SHA256SUMS')).size, fileSizesBytes: fs.statSync(path.join(PKG, 'FILE_SIZES')).size }, null, 2));

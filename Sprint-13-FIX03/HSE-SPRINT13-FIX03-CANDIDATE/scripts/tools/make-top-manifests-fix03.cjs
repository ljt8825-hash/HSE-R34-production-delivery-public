/* Build unique top-level manifests for public repo dir Sprint-13-FIX03/ (FIX03 unique names to avoid clobbering concurrent workline files):
 *  - release/SHA256SUMS-FIX03   (paths relative to Sprint-13-FIX03/)
 *  - release/FILE-SIZES-FIX03.tsv
 * Covers package dir files + ZIP + ZIP sha256 + README-FIX03.md (manifests themselves excluded: self-reference).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = 'F:/hse-sprint13-fix03-gate';
const RELEASE = path.join(ROOT, 'release');
const REL = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE');
const ZIP = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE.zip');
const ZIPSHA = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE.zip.sha256');
const README = path.join(RELEASE, 'README-FIX03.md');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rows = [];
for (const f of walk(REL).sort()) rows.push([`HSE-SPRINT13-FIX03-CANDIDATE/${path.relative(REL, f).replace(/\\/g, '/')}`, f]);
rows.push(['HSE-SPRINT13-FIX03-CANDIDATE.zip', ZIP]);
rows.push(['HSE-SPRINT13-FIX03-CANDIDATE.zip.sha256', ZIPSHA]);
rows.push(['README-FIX03.md', README]);
const sums = []; const sizes = ['size_bytes\tpath'];
for (const [rel, local] of rows) {
  const buf = fs.readFileSync(local);
  sums.push(`${sha256(buf)}  ${rel}`);
  sizes.push(`${buf.length}\t${rel}`);
}
fs.writeFileSync(path.join(RELEASE, 'SHA256SUMS-FIX03'), sums.join('\n') + '\n');
fs.writeFileSync(path.join(RELEASE, 'FILE-SIZES-FIX03.tsv'), sizes.join('\n') + '\n');
console.log(JSON.stringify({ files: rows.length, sumsBytes: fs.statSync(path.join(RELEASE, 'SHA256SUMS-FIX03')).size, sizesBytes: fs.statSync(path.join(RELEASE, 'FILE-SIZES-FIX03.tsv')).size }));
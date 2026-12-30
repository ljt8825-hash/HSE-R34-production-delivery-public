/* Re-verify >1MB and 0-byte files from public repo via contents API raw media type, patch F:/hse-sprint13-fix03-gate/remote-verify.json */
const { execFileSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const PRE = 'Sprint-13-FIX03';
const PKG = 'HSE-SPRINT13-FIX03-CANDIDATE';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ROOT = 'F:/hse-sprint13-fix03-gate';
const RELEASE = `${ROOT}/release`;
const REL = `${RELEASE}/${PKG}`;
const vj = JSON.parse(fs.readFileSync(`${ROOT}/remote-verify.json`, 'utf8'));
const commit = vj.commit;
const pending = vj.rows.filter((r) => r.pending_raw === true);
console.log('pending raw rows:', pending.length);
let rawDir = `${ROOT}/upload-tmp/raw-readback`;
fs.mkdirSync(rawDir, { recursive: true });
for (const r of pending) {
  const encPath = r.path.split('/').map(encodeURIComponent).join('/');
  const endpoint = `repos/${REPO}/contents/${encPath}?ref=${commit}`;
  const raw = execFileSync('gh', ['api', '--allow-escape-sequences', '-H', 'Accept: application/vnd.github.raw', endpoint], { maxBuffer: 1024 * 1024 * 64 });
  let local;
  const relLocal = r.path.replace(new RegExp(`^${PRE}/${PKG}/`), '');
  if (relLocal === r.path) {
    // top-level file
    if (r.path === `${PRE}/${PKG}.zip`) local = fs.readFileSync(`${RELEASE}/${PKG}.zip`);
    else if (r.path === `${PRE}/${PKG}.zip.sha256`) local = fs.readFileSync(`${RELEASE}/${PKG}.zip.sha256`);
    else if (r.path === `${PRE}/SHA256SUMS-FIX03`) local = fs.readFileSync(`${RELEASE}/SHA256SUMS-FIX03`);
    else if (r.path === `${PRE}/FILE-SIZES-FIX03.tsv`) local = fs.readFileSync(`${RELEASE}/FILE-SIZES-FIX03.tsv`);
    else if (r.path === `${PRE}/README-FIX03.md`) local = fs.readFileSync(`${RELEASE}/README-FIX03.md`);
    else throw new Error('unknown remote path ' + r.path);
  } else local = fs.readFileSync(`${REL}/${relLocal}`);
  const ls = sha256(local); const rs = sha256(raw);
  const ok = ls === rs && local.length === raw.length;
  r.readback_method = r.local_size === 0
    ? 'contents API raw media type (application/vnd.github.raw) — 0-byte file, base64 body omitted'
    : 'contents API raw media type (application/vnd.github.raw) — >1MB file, base64 body omitted';
  r.remote_size = raw.length; r.remote_sha256 = rs; r.match = ok; r.pending_raw = false;
  if (r.path === `${PRE}/${PKG}.zip`) { fs.writeFileSync(`${ROOT}/upload-tmp/remote-zip-readback.zip`, raw); r.raw_readback_saved = `${ROOT}/upload-tmp/remote-zip-readback.zip`; r.magic = raw.slice(0, 2).toString('latin1'); }
  console.log(ok ? 'OK ' : 'MISMATCH ', r.local_size, r.path, ls.slice(0, 12), rs.slice(0, 12));
}
const zipshaRow = vj.rows.find((r) => r.path === `${PRE}/${PKG}.zip.sha256`);
if (zipshaRow) zipshaRow.remote_equals_local_content = zipshaRow.match === true;
vj.mismatch = vj.rows.filter((r) => !r.match).length;
vj.all_match = vj.mismatch === 0 && vj.rows.length === vj.total;
vj.notes = `Files verified: ${vj.rows.length - pending.length} via contents API base64 decode; ${pending.length} (zero-byte and/or >1MB files) via contents API raw media type readback (identical size & SHA256).`;
vj.verified_at_second_pass = new Date().toISOString();
fs.writeFileSync(`${ROOT}/remote-verify.json`, JSON.stringify(vj, null, 2));
console.log(JSON.stringify({ total: vj.total, mismatch: vj.mismatch, all_match: vj.all_match }));
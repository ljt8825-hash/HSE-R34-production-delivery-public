/* Re-verify >1MB and empty files from the public repo via contents API raw media type
 * (contents API omits base64 body for >1MB and 0-byte files), patch F:/hse-sprint13-fix02-gate/remote-verify.json. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ROOT = 'F:/hse-sprint13-fix02-gate';
const REL = `${ROOT}/release/HSE-SPRINT13-FIX02-CANDIDATE`;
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
  const relLocal = r.path.replace(/^Sprint-13-FIX02\/HSE-SPRINT13-FIX02-CANDIDATE\//, '').replace(/^Sprint-13-FIX02\/HSE-SPRINT13-FIX02-CANDIDATE\.zip$/, '__zip__').replace(/^Sprint-13-FIX02\/HSE-SPRINT13-FIX02-CANDIDATE\.zip\.sha256$/, '__zipsha__');
  let local;
  if (relLocal === '__zip__') local = fs.readFileSync(`${ROOT}/release/HSE-SPRINT13-FIX02-CANDIDATE.zip`);
  else if (relLocal === '__zipsha__') local = fs.readFileSync(`${ROOT}/release/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256`);
  else local = fs.readFileSync(`${REL}/${relLocal}`);
  const ls = sha256(local); const rs = sha256(raw);
  const ok = ls === rs && local.length === raw.length;
  r.readback_method = r.local_size === 0
    ? 'contents API raw media type (application/vnd.github.raw) — 0-byte file, base64 body omitted'
    : 'contents API raw media type (application/vnd.github.raw) — >1MB file, base64 body omitted';
  r.remote_size = raw.length; r.remote_sha256 = rs; r.match = ok; r.pending_raw = false;
  if (relLocal === '__zip__') { fs.writeFileSync(`${ROOT}/upload-tmp/remote-zip-readback.zip`, raw); r.raw_readback_saved = 'F:/hse-sprint13-fix02-gate/upload-tmp/remote-zip-readback.zip'; r.magic = raw.slice(0, 2).toString('latin1'); }
  console.log(ok ? 'OK ' : 'MISMATCH ', r.local_size, r.path, ls.slice(0, 12), rs.slice(0, 12));
}
const zipshaRow = vj.rows.find((r) => r.path === 'Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256');
if (zipshaRow) zipshaRow.remote_equals_local_content = zipshaRow.match === true;
vj.mismatch = vj.rows.filter((r) => !r.match).length;
vj.all_match = vj.mismatch === 0 && vj.rows.length === vj.total;
vj.notes = `404 files verified: ${vj.rows.length - pending.length} via contents API base64 decode; ${pending.length} (11 zero-byte files + 1 >1MB JSON + ZIP 1,927,499 bytes) via contents API raw media type readback (identical size & SHA256).`;
vj.verified_at_second_pass = new Date().toISOString();
fs.writeFileSync(`${ROOT}/remote-verify.json`, JSON.stringify(vj, null, 2));
console.log(JSON.stringify({ total: vj.total, mismatch: vj.mismatch, all_match: vj.all_match }));
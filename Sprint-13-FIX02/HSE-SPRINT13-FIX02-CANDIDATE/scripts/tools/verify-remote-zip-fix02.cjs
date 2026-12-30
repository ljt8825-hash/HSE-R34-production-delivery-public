/* Re-verify the >1MB ZIP via raw media type (contents API returns no base64 body for >1MB files),
 * then patch F:/hse-sprint13-fix02-gate/remote-verify.json summary accordingly. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const ROOT = 'F:/hse-sprint13-fix02-gate';
const LOCAL_ZIP = `${ROOT}/release/HSE-SPRINT13-FIX02-CANDIDATE.zip`;
const LOCAL_ZIPSHA = `${ROOT}/release/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256`;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const commit = process.argv[2] || JSON.parse(fs.readFileSync(`${ROOT}/upload-result.json`, 'utf8')).new_commit;
const endpoint = `repos/${REPO}/contents/Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip?ref=${commit}`;
const raw = execFileSync('gh', ['api', '-H', 'Accept: application/vnd.github.raw', endpoint], { maxBuffer: 1024 * 1024 * 128 });
fs.mkdirSync(`${ROOT}/upload-tmp`, { recursive: true });
fs.writeFileSync(`${ROOT}/upload-tmp/remote-zip-readback.zip`, raw);
const local = fs.readFileSync(LOCAL_ZIP);
const ls = sha256(local); const rs = sha256(raw);
const ok = ls === rs && local.length === raw.length;
console.log(JSON.stringify({ commit, raw_bytes: raw.length, local_bytes: local.length, magic: raw.slice(0, 2).toString('latin1'), local_sha256: ls, remote_sha256: rs, match: ok }));
const zipshaRemote = execFileSync('gh', ['api', `repos/${REPO}/contents/Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256?ref=${commit}`, '--jq', '.content'], { maxBuffer: 1024 * 1024 }).toString('utf8');
const zipshaBuf = Buffer.from(zipshaRemote.replace(/\s/g, ''), 'base64');
const zipshaOk = zipshaBuf.toString('utf8') === fs.readFileSync(LOCAL_ZIPSHA, 'utf8');
console.log('zip.sha256 remote matches local:', zipshaOk, JSON.stringify(zipshaBuf.toString('utf8').trim()));
// patch remote-verify.json
const vj = JSON.parse(fs.readFileSync(`${ROOT}/remote-verify.json`, 'utf8'));
for (const r of vj.rows) {
  if (r.path === 'Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip') {
    r.readback_method = 'contents API raw media type (application/vnd.github.raw) — base64 body not returned by contents API for files >1MB';
    r.remote_size = raw.length; r.remote_sha256 = rs; r.match = ok; r.pending_raw = false; r.raw_readback_saved = `${ROOT}/upload-tmp/remote-zip-readback.zip`;
  }
  if (r.path === 'Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256') {
    r.remote_equals_local_content = zipshaOk;
  }
}
vj.mismatch = vj.rows.filter((r) => !r.match).length;
vj.all_match = vj.mismatch === 0 && vj.rows.length === vj.total;
vj.notes = `All ${vj.total - 1} small files verified via contents API base64 decode (size + SHA256); ZIP (${local.length} bytes > 1MB limit) verified via contents API raw media type readback (identical size & SHA256); zip.sha256 content equality=${zipshaOk}.`;
fs.writeFileSync(`${ROOT}/remote-verify.json`, JSON.stringify(vj, null, 2));
console.log(JSON.stringify({ total: vj.total, mismatch: vj.mismatch, all_match: vj.all_match }));

/* Read back every uploaded Sprint-13 file from the public repo via contents API at the uploaded commit,
 * decode base64, compare size + SHA256 with local bytes. Writes F:/hse-sprint13-fix02-gate/remote-verify.json
 * Note: files >1MB (ZIP) return empty base64 via contents API -> re-verified by verify-remote-zip-s13.cjs via raw media type. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const ROOT = 'F:/hse-sprint13-fix02-gate';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE');
const ZIP = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE.zip');
const ZIPSHA = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function ghApi(endpoint, retries = 5) {
  let lastErr;
  for (let a = 1; a <= retries; a++) {
    try {
      const out = execFileSync('gh', ['api', endpoint], { maxBuffer: 1024 * 1024 * 128 }).toString('utf8');
      return JSON.parse(out);
    } catch (e) {
      lastErr = e;
      console.error(`retry ${a}/${retries} ${endpoint}: ${(e.stderr || e.message || '').toString().slice(0, 200)}`);
      const until = Date.now() + 1500 * a;
      while (Date.now() < until) { /* backoff */ }
    }
  }
  throw lastErr;
}
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

(async () => {
  const up = JSON.parse(fs.readFileSync(path.join(ROOT, 'upload-result.json'), 'utf8'));
  const commit = up.new_commit;
  console.log('verify commit', commit);
  const pairs = [];
  for (const f of walk(REL).sort()) {
    const rel = path.relative(REL, f).replace(/\\/g, '/');
    pairs.push({ local: f, remote: `Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE/${rel}` });
  }
  pairs.push({ local: ZIP, remote: 'Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip' });
  pairs.push({ local: ZIPSHA, remote: 'Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256' });
  const rows = [];
  let mismatch = 0; let totalBytes = 0;
  const t0 = Date.now();
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    const encPath = p.remote.split('/').map(encodeURIComponent).join('/');
    const j = ghApi(`repos/${REPO}/contents/${encPath}?ref=${commit}`);
    const localBuf = fs.readFileSync(p.local);
    const ls = sha256(localBuf);
    if (!j.content) {
      // >1MB file: base64 body omitted by contents API; mark for raw readback
      rows.push({ path: p.remote, local_size: localBuf.length, remote_size: -1, api_size: j.size, local_sha256: ls, remote_sha256: null, git_blob_sha: j.sha, match: false, pending_raw: true });
      mismatch++;
      console.log('pending raw readback (no content):', p.remote, localBuf.length);
      continue;
    }
    const remoteBuf = Buffer.from((j.content || '').replace(/\s/g, ''), 'base64');
    const rs = sha256(remoteBuf);
    const ok = ls === rs && localBuf.length === remoteBuf.length && j.size === localBuf.length;
    if (!ok) mismatch++;
    totalBytes += localBuf.length;
    rows.push({ path: p.remote, local_size: localBuf.length, remote_size: remoteBuf.length, api_size: j.size, local_sha256: ls, remote_sha256: rs, git_blob_sha: j.sha, match: ok });
    if (!ok) console.error('MISMATCH', p.remote);
    if ((i + 1) % 25 === 0 || i === pairs.length - 1) console.log(`verified ${i + 1}/${pairs.length} (${Math.round((Date.now() - t0) / 1000)}s) mismatch=${mismatch}`);
  }
  const result = { repo: REPO, commit, verified_at: new Date().toISOString(), total: rows.length, mismatch, total_local_bytes: totalBytes, all_match: mismatch === 0, rows };
  fs.writeFileSync(path.join(ROOT, 'remote-verify.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ total: rows.length, mismatch, all_match: rows.length > 0 && mismatch === 0, total_local_bytes: totalBytes }));
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });

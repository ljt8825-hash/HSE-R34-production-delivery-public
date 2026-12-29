/* Upload Sprint-13 release package to public repo ljt8825-hash/HSE-R34-production-delivery-public under Sprint-13/ via Git Data API */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const ROOT = 'F:/hse-sprint13';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT13-PRODUCTION-CANDIDATE');
const ZIP = path.join(ROOT, 'release', 'HSE-SPRINT13-PRODUCTION-CANDIDATE.zip');
const ZIPSHA = path.join(ROOT, 'release', 'HSE-SPRINT13-PRODUCTION-CANDIDATE.zip.sha256');
const TMP = path.join(ROOT, 'upload-tmp');
const PREFIX = 'Sprint-13';
fs.mkdirSync(TMP, { recursive: true });
const payloadPath = path.join(TMP, 'gh-payload.json');

function ghApi(method, endpoint, body, retries = 5) {
  let lastErr;
  for (let a = 1; a <= retries; a++) {
    try {
      if (body !== undefined) fs.writeFileSync(payloadPath, JSON.stringify(body));
      const args = ['api', '--method', method, endpoint];
      if (body !== undefined) args.push('--input', payloadPath);
      const out = execFileSync('gh', args, { maxBuffer: 1024 * 1024 * 128 }).toString('utf8');
      return JSON.parse(out);
    } catch (e) {
      lastErr = e;
      const msg = (e.stderr || e.message || '').toString().slice(0, 300);
      console.error(`retry ${a}/${retries} ${method} ${endpoint}: ${msg}`);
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
  const headRef = ghApi('GET', `repos/${REPO}/git/ref/heads/main`);
  const head = headRef.object.sha;
  console.log('base commit', head);
  const headCommit = ghApi('GET', `repos/${REPO}/git/commits/${head}`);
  const baseTree = headCommit.tree.sha;
  console.log('base tree', baseTree, 'commit message:', (headCommit.message || '').split('\n')[0]);

  const files = walk(REL).sort();
  const items = [];
  const manifest = [];
  const t0 = Date.now();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const rel = path.relative(REL, f).replace(/\\/g, '/');
    const remote = `${PREFIX}/HSE-SPRINT13-PRODUCTION-CANDIDATE/${rel}`;
    const buf = fs.readFileSync(f);
    const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { encoding: 'base64', content: buf.toString('base64') });
    items.push({ path: remote, mode: '100644', type: 'blob', sha: blob.sha });
    manifest.push({ path: remote, size: buf.length, blob: blob.sha });
    if ((i + 1) % 20 === 0 || i === files.length - 1) console.log(`blob ${i + 1}/${files.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
  for (const [local, remote] of [[ZIP, `${PREFIX}/HSE-SPRINT13-PRODUCTION-CANDIDATE.zip`], [ZIPSHA, `${PREFIX}/HSE-SPRINT13-PRODUCTION-CANDIDATE.zip.sha256`]]) {
    const buf = fs.readFileSync(local);
    const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { encoding: 'base64', content: buf.toString('base64') });
    items.push({ path: remote, mode: '100644', type: 'blob', sha: blob.sha });
    manifest.push({ path: remote, size: buf.length, blob: blob.sha });
    console.log('blob', remote, buf.length, blob.sha);
  }

  const tree = ghApi('POST', `repos/${REPO}/git/trees`, { base_tree: baseTree, tree: items });
  console.log('new tree', tree.sha, 'entries', items.length);
  const commit = ghApi('POST', `repos/${REPO}/git/commits`, {
    message: 'Add HSE Sprint-13 production candidate evidence (independent verification package: reports, ZIP, SHA256SUMS, redacted evidence) — COMPLETED, WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE; production admission NOT_READY',
    tree: tree.sha,
    parents: [head],
  });
  console.log('new commit', commit.sha);
  const updated = ghApi('PATCH', `repos/${REPO}/git/refs/heads/main`, { sha: commit.sha, force: false });
  console.log('ref updated', updated.object ? updated.object.sha : JSON.stringify(updated).slice(0, 200));
  const result = { repo: REPO, base_commit: head, base_tree: baseTree, new_commit: commit.sha, new_tree: tree.sha, change_count: items.length, prefix: PREFIX, manifest };
  fs.writeFileSync(path.join(ROOT, 'upload-result.json'), JSON.stringify(result, null, 2));
  console.log('DONE files=', items.length);
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });

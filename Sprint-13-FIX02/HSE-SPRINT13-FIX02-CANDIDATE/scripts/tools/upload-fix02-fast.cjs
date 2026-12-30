/* Fast, concurrency-tolerant upload of Sprint-13-FIX02 package to public repo via Git Data API.
 * - Computes git blob SHA1 locally; first tries to create the tree directly referencing those blob SHAs
 *   (blobs already exist from earlier upload attempts); only if that fails, checks each blob via
 *   GET /git/blobs/{sha} and uploads missing ones, then retries.
 * - On each attempt: read current main head + tree; create tree with base_tree; create commit; PATCH ref force:false.
 * - If ref moved concurrently (PATCH non-fast-forward), retries with the new head as parent/base_tree.
 * Writes F:/hse-sprint13-fix02-gate/upload-result.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const ROOT = 'F:/hse-sprint13-fix02-gate';
const REL = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE');
const ZIP = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE.zip');
const ZIPSHA = path.join(ROOT, 'release', 'HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256');
const TMP = path.join(ROOT, 'upload-tmp');
const PREFIX = 'Sprint-13-FIX02';
fs.mkdirSync(TMP, { recursive: true });
const payloadPath = path.join(TMP, 'gh-payload.json');

function ghApi(method, endpoint, body, { retries = 4, allowFail = false } = {}) {
  let lastErr;
  for (let a = 1; a <= retries; a++) {
    try {
      const args = ['api', '--method', method, endpoint];
      if (body !== undefined) { fs.writeFileSync(payloadPath, JSON.stringify(body)); args.push('--input', payloadPath); }
      const out = execFileSync('gh', args, { maxBuffer: 1024 * 1024 * 256, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
      return JSON.parse(out);
    } catch (e) {
      lastErr = e;
      const msg = (e.stderr || e.message || '').toString().slice(0, 300);
      if (allowFail) { const err = new Error(msg); err.ghStderr = msg; throw err; }
      console.error(`retry ${a}/${retries} ${method} ${endpoint}: ${msg}`);
      if (a === retries) break;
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
const gitBlobSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex');

(async () => {
  const files = walk(REL).sort();
  const pairs = files.map((f) => [f, `${PREFIX}/HSE-SPRINT13-FIX02-CANDIDATE/${path.relative(REL, f).replace(/\\/g, '/')}`]);
  pairs.push([ZIP, `${PREFIX}/HSE-SPRINT13-FIX02-CANDIDATE.zip`]);
  pairs.push([ZIPSHA, `${PREFIX}/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256`]);
  const items = []; const manifest = []; const pending = [];
  for (const [local, remote] of pairs) {
    const buf = fs.readFileSync(local);
    const sha = gitBlobSha(buf);
    items.push({ path: remote, mode: '100644', type: 'blob', sha });
    manifest.push({ path: remote, size: buf.length, blob: sha });
    pending.push({ local, remote, buf, sha });
  }
  console.log('items:', items.length);
  let blobsEnsured = false;
  function ensureBlobs() {
    let missing = 0;
    for (let i = 0; i < pending.length; i++) {
      const m = pending[i];
      if (m.done) continue;
      let exists = false;
      try { ghApi('GET', `repos/${REPO}/git/blobs/${m.sha}`, undefined, { allowFail: true, retries: 1 }); exists = true; } catch (e) { exists = false; }
      if (!exists) {
        const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { encoding: 'base64', content: m.buf.toString('base64') });
        if (blob.sha !== m.sha) throw new Error(`blob sha mismatch for ${m.remote}: ${blob.sha} != ${m.sha}`);
        missing += 1;
      }
      m.done = true;
      if ((i + 1) % 40 === 0 || i === pending.length - 1) console.log(`ensured ${i + 1}/${pending.length} uploaded-missing=${missing}`);
    }
  }

  const MSG = 'Add HSE Sprint-13-FIX02 release gate evidence (first-release scope convergence & automatic-assessment isolation, production compose runtime verification, permissions decisions, production approval checklist: reports, ZIP, SHA256SUMS, redacted evidence) — COMPLETED, WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE';
  let done = null;
  for (let attempt = 1; attempt <= 8 && !done; attempt++) {
    const head = ghApi('GET', `repos/${REPO}/git/ref/heads/main`).object.sha;
    const headCommit = ghApi('GET', `repos/${REPO}/git/commits/${head}`);
    const baseTree = headCommit.tree.sha;
    console.log(`attempt ${attempt}: base commit ${head} tree ${baseTree}`);
    let tree;
    try {
      tree = ghApi('POST', `repos/${REPO}/git/trees`, { base_tree: baseTree, tree: items }, { allowFail: true, retries: 1 });
    } catch (e) {
      if (!blobsEnsured) {
        console.log(`tree create failed first try (${(e.ghStderr || e.message).slice(0, 160)}) — ensuring blobs`);
        ensureBlobs();
        blobsEnsured = true;
        continue;
      }
      throw e;
    }
    console.log('new tree', tree.sha);
    const commit = ghApi('POST', `repos/${REPO}/git/commits`, { message: MSG, tree: tree.sha, parents: [head] });
    console.log('new commit', commit.sha);
    try {
      const updated = ghApi('PATCH', `repos/${REPO}/git/refs/heads/main`, { sha: commit.sha, force: false }, { allowFail: true, retries: 1 });
      done = { base_commit: head, base_tree: baseTree, new_commit: commit.sha, new_tree: tree.sha, ref: updated.object ? updated.object.sha : updated.sha, attempts: attempt };
      console.log('ref updated', JSON.stringify(done));
    } catch (e) {
      console.log(`attempt ${attempt}: PATCH failed (${(e.ghStderr || e.message).slice(0, 220)}) — retrying on latest main`);
    }
  }
  if (!done) throw new Error('could not update ref after 8 attempts');
  const result = { repo: REPO, new_commit: done.new_commit, new_tree: done.new_tree, base_commit: done.base_commit, base_tree: done.base_tree, change_count: items.length, prefix: PREFIX, attempts: done.attempts, manifest };
  fs.writeFileSync(path.join(ROOT, 'upload-result.json'), JSON.stringify(result, null, 2));
  console.log('DONE', JSON.stringify({ new_commit: done.new_commit, new_tree: done.new_tree, base_commit: done.base_commit, attempts: done.attempts, files: items.length }));
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
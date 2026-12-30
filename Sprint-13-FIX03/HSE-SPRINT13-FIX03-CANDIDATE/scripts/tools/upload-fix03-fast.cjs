/* Fast, concurrency-tolerant upload of Sprint-13-FIX03 package to public repo via Git Data API.
 * Safety: before creating a tree, verifies NONE of the target paths already exist under Sprint-13-FIX03/ in the base tree;
 * if any same-named path exists (e.g. concurrent workline file), ABORTS instead of overwriting.
 * Unique top-level names: SHA256SUMS-FIX03, FILE-SIZES-FIX03.tsv, README-FIX03.md (no collision with concurrent FIX03 workline).
 * Writes F:/hse-sprint13-fix03-gate/upload-result.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const ROOT = 'F:/hse-sprint13-fix03-gate';
const RELEASE = path.join(ROOT, 'release');
const REL = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE');
const ZIP = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE.zip');
const ZIPSHA = path.join(RELEASE, 'HSE-SPRINT13-FIX03-CANDIDATE.zip.sha256');
const TMP = path.join(ROOT, 'upload-tmp');
const PREFIX = 'Sprint-13-FIX03';
const PKG = 'HSE-SPRINT13-FIX03-CANDIDATE';
fs.mkdirSync(TMP, { recursive: true });
const payloadPath = path.join(TMP, 'gh-payload.json');

function ghApi(method, endpoint, body, { retries = 4, allowFail = false } = {}) {
  let lastErr;
  for (let a = 1; a <= retries; a++) {
    try {
      const args = ['api', '--method', method, endpoint];
      if (body !== undefined) { fs.writeFileSync(payloadPath, JSON.stringify(body)); args.push('--input', payloadPath); }
      const out = execFileSync('gh', args, { maxBuffer: 1024 * 1024 * 512, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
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

// Returns Set of existing relative paths under PREFIX in base tree (to detect same-name collision)
function existingPrefixPaths(baseTree) {
  const top = ghApi('GET', `repos/${REPO}/git/trees/${baseTree}`);
  const out = new Set();
  const dir = (top.tree || []).find((e) => e.path === PREFIX);
  if (!dir) return out;
  if (dir.type !== 'tree') throw new Error(`COLLISION: ${PREFIX} exists as non-directory in base tree`);
  const sub = ghApi('GET', `repos/${REPO}/git/trees/${dir.sha}?recursive=1`);
  for (const e of (sub.tree || [])) if (e.type === 'blob') out.add(`${PREFIX}/${e.path}`);
  // top-level blobs directly under PREFIX are included in sub.tree with type blob already
  for (const e of (top.tree || [])) { /* nothing */ }
  return out;
}

(async () => {
  const files = walk(REL).sort();
  const pairs = files.map((f) => [f, `${PREFIX}/${PKG}/${path.relative(REL, f).replace(/\\/g, '/')}`]);
  pairs.push([ZIP, `${PREFIX}/${PKG}.zip`]);
  pairs.push([ZIPSHA, `${PREFIX}/${PKG}.zip.sha256`]);
  pairs.push([path.join(RELEASE, 'SHA256SUMS-FIX03'), `${PREFIX}/SHA256SUMS-FIX03`]);
  pairs.push([path.join(RELEASE, 'FILE-SIZES-FIX03.tsv'), `${PREFIX}/FILE-SIZES-FIX03.tsv`]);
  pairs.push([path.join(RELEASE, 'README-FIX03.md'), `${PREFIX}/README-FIX03.md`]);
  const items = []; const manifest = []; const pending = [];
  for (const [local, remote] of pairs) {
    const buf = fs.readFileSync(local);
    const sha = gitBlobSha(buf);
    items.push({ path: remote, mode: '100644', type: 'blob', sha });
    manifest.push({ path: remote, size: buf.length, blob: sha });
    pending.push({ local, remote, buf, sha });
  }
  console.log('items:', items.length);
  console.log('target top-level under', PREFIX, ':', [...new Set(pairs.map((p) => p[1].split('/').slice(1).join('/').split('/')[0]))].join(', '));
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

  const MSG = 'Add HSE Sprint-13-FIX03 final hardening package (auto-assessment residual bypass closure, cross-org permission hardening, compose worker static verification & EXTERNAL_BLOCKED runtime requirement, merged production approval checklist: reports, ZIP, unique SHA256SUMS-FIX03, redacted evidence) — COMPLETED, WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE';
  let done = null;
  for (let attempt = 1; attempt <= 8 && !done; attempt++) {
    const head = ghApi('GET', `repos/${REPO}/git/ref/heads/main`).object.sha;
    const headCommit = ghApi('GET', `repos/${REPO}/git/commits/${head}`);
    const baseTree = headCommit.tree.sha;
    console.log(`attempt ${attempt}: base commit ${head} tree ${baseTree}`);
    const existing = existingPrefixPaths(baseTree);
    const collisions = pairs.map((p) => p[1]).filter((remote) => existing.has(remote));
    if (collisions.length) {
      throw new Error(`COLLISION: ${collisions.length} target path(s) already exist in base tree (aborting to avoid overwriting concurrent workline): ${collisions.slice(0, 5).join(', ')}`);
    }
    console.log(`collision-check: 0 collisions among ${pairs.length} target paths (existing under ${PREFIX}: ${existing.size} blob paths)`);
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
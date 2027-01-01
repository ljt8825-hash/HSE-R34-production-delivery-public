const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const STAGE = 'F:/hse-local-test/deliverables/upload-staging/EXTERNAL-GATE-HANDOFF-01';
const ROOT = 'F:/hse-local-test';
const PREFIX = 'Production-Acceleration-01/EXTERNAL-GATE-HANDOFF-01';
const TMP = path.join(ROOT, 'tmp');
fs.mkdirSync(TMP, { recursive: true });
const payloadPath = path.join(TMP, 'gh-upload-payload-external-gate-handoff-01.json');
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
      console.error(`retry ${a}/${retries} ${method} ${endpoint}: ${msg}`);
      if (allowFail) { const err = new Error(msg); err.ghStderr = msg; throw err; }
      if (a === retries) break;
      const until = Date.now() + 1200 * a; while (Date.now() < until) {}
    }
  }
  throw lastErr;
}
function walk(dir, out = []) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; }
const gitBlobSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex');
function existingPrefixPaths(baseTree, prefix) {
  const rec = ghApi('GET', `repos/${REPO}/git/trees/${baseTree}?recursive=1`);
  const out = new Set();
  for (const e of (rec.tree || [])) if (e.type === 'blob' && e.path.startsWith(prefix + '/')) out.add(e.path);
  return out;
}
(async () => {
  const files = walk(STAGE).sort().map(f => [f, `${PREFIX}/${path.relative(STAGE, f).replace(/\\/g, '/')}`]);
  const items = []; const manifest = []; const pending = [];
  for (const [local, remote] of files) {
    const buf = fs.readFileSync(local);
    const sha = gitBlobSha(buf);
    items.push({ path: remote, mode: '100644', type: 'blob', sha });
    manifest.push({ path: remote, local, size: buf.length, blob: sha, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
    pending.push({ local, remote, buf, sha });
  }
  console.log('items:', items.length);
  const MSG = 'Add HSE-EXTERNAL-GATE-HANDOFF-01: DBA/ops read-only packs, backup-PITR-recovery drill plan, 12 business decisions, unique B-01~B-13/G-1~G-7 production gate ledger, TS baseline comparison (229 historical/0 new), E2E run-scoped cleanup fix verified by API E2E 3/3x2 + sentinel proof + full Jest 173/2857 PASS; ZIP+SHA256SUMS (PASS_WITH_GAPS / PRODUCTION_NOT_READY)';
  let done = null;
  for (let attempt = 1; attempt <= 8 && !done; attempt++) {
    const head = ghApi('GET', `repos/${REPO}/git/ref/heads/main`).object.sha;
    const headCommit = ghApi('GET', `repos/${REPO}/git/commits/${head}`);
    const baseTree = headCommit.tree.sha;
    console.log(`attempt ${attempt}: base ${head} tree ${baseTree}`);
    const existing = existingPrefixPaths(baseTree, PREFIX);
    const collisions = files.map(p => p[1]).filter(remote => existing.has(remote));
    if (collisions.length) throw new Error(`COLLISION: ${collisions.length} target path(s) exist: ${collisions.slice(0,5).join(', ')}`);
    console.log(`collision-check: 0 collisions among ${files.length} paths (existing under prefix: ${existing.size})`);
    let missing = 0;
    for (const m of pending) {
      let exists = false;
      try { ghApi('GET', `repos/${REPO}/git/blobs/${m.sha}`, undefined, { allowFail: true, retries: 1 }); exists = true; } catch (e) { exists = false; }
      if (!exists) {
        const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { encoding: 'base64', content: m.buf.toString('base64') });
        if (blob.sha !== m.sha) throw new Error(`blob sha mismatch ${m.remote}`);
        missing++;
      }
    }
    console.log(`blobs ensured; uploaded missing=${missing}`);
    const tree = ghApi('POST', `repos/${REPO}/git/trees`, { base_tree: baseTree, tree: items });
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
  const result = { repo: REPO, prefix: PREFIX, new_commit: done.new_commit, new_tree: done.new_tree, base_commit: done.base_commit, base_tree: done.base_tree, change_count: items.length, attempts: done.attempts, manifest };
  fs.writeFileSync(path.join(ROOT, 'deliverables', 'upload-result-external-gate-handoff-01.json'), JSON.stringify(result, null, 2));
  console.log('WROTE upload-result-external-gate-handoff-01.json');
})().catch((e) => { console.error('UPLOAD FAILED:', e.message); process.exit(1); });

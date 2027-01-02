'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const REPO = 'ljt8825-hash/HSE';
const BRANCH = 'integration/hse-go-live-acceleration-03';
const WT = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const OUTDIR = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working';
const TMP = path.join(OUTDIR, 'gh-source-payload.json');
function git(args) { return execFileSync('git', ['-C', WT, ...args], { maxBuffer: 1024 * 1024 * 1024 }).toString('utf8'); }
function ghApi(method, endpoint, body, { retries = 5, allowFail = false } = {}) {
  let lastErr;
  for (let a = 1; a <= retries; a++) {
    try {
      const args = ['api', '--method', method, endpoint];
      if (body !== undefined) { fs.writeFileSync(TMP, JSON.stringify(body)); args.push('--input', TMP); }
      const out = execFileSync('gh', args, { maxBuffer: 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
      return JSON.parse(out);
    } catch (e) {
      lastErr = e;
      console.error(`retry ${a}/${retries} ${method} ${endpoint}: ${((e.stderr || e.message || '') + '').slice(0, 400)}`);
      if (allowFail) { const err = new Error('gh failed'); err.ghStderr = (e.stderr || '') + ''; throw err; }
      if (a === retries) break;
      const until = Date.now() + 1500 * a; while (Date.now() < until) {}
    }
  }
  throw lastErr;
}
function blobSha(buf) { return crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex'); }
(async () => {
  const head = git(['rev-parse', 'HEAD']).trim();
  const treeSha = git(['rev-parse', 'HEAD^{tree}']).trim();
  const parent = git(['rev-parse', 'HEAD^']).trim();
  const baseTree = git(['rev-parse', 'HEAD^^{tree}']).trim();
  const message = git(['log', '-1', '--format=%B']).replace(/\n+$/, '\n');
  const meta = Object.fromEntries(git(['show', '-s', '--format=AN=%an%nAE=%ae%nAD=%aI%nCN=%cn%nCE=%ce%nCD=%cI', 'HEAD']).trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
  const names = execFileSync('git', ['-C', WT, '-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', '--no-renames', 'HEAD'], { maxBuffer: 1024 * 1024 * 1024 }).toString('utf8').trim().split('\n').filter(Boolean);
  console.log(JSON.stringify({ head, treeSha, parent, baseTree, namesCount: names.length, meta }, null, 2));
  const currentRef = ghApi('GET', `repos/${REPO}/git/ref/heads/${BRANCH}`).object.sha;
  if (currentRef !== parent) throw new Error(`REF_NOT_AT_EXPECTED_BASE: ${currentRef} != ${parent}`);
  const items = [];
  const uploaded = [];
  for (const rel of names) {
    const buf = fs.readFileSync(path.join(WT, rel));
    const sha = blobSha(buf);
    const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { encoding: 'base64', content: buf.toString('base64') });
    if (blob.sha !== sha) throw new Error('blob sha mismatch ' + rel);
    items.push({ path: rel, mode: '100644', type: 'blob', sha });
    uploaded.push({ path: rel, bytes: buf.length, blob: sha, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
  }
  const tree = ghApi('POST', `repos/${REPO}/git/trees`, { base_tree: baseTree, tree: items });
  console.log('remote tree', tree.sha, 'local tree', treeSha, 'match', tree.sha === treeSha);
  if (tree.sha !== treeSha) throw new Error('TREE_MISMATCH');
  const commitPayload = {
    message,
    tree: treeSha,
    parents: [parent],
    author: { name: meta.AN, email: meta.AE, date: meta.AD },
    committer: { name: meta.CN, email: meta.CE, date: meta.CD },
  };
  const commit = ghApi('POST', `repos/${REPO}/git/commits`, commitPayload);
  console.log('remote commit', commit.sha, 'local commit', head, 'match', commit.sha === head);
  if (commit.sha !== head) throw new Error('COMMIT_SHA_MISMATCH: remote=' + commit.sha + ' local=' + head);
  const updated = ghApi('PATCH', `repos/${REPO}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false });
  const refSha = updated.object ? updated.object.sha : updated.sha;
  const result = { repo: REPO, branch: BRANCH, base_commit: parent, base_tree: baseTree, local_head: head, local_tree: treeSha, remote_commit: commit.sha, remote_tree: tree.sha, ref_after: refSha, file_count: uploaded.length, files: uploaded, pushedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(OUTDIR, 'source-push-result.json'), JSON.stringify(result, null, 2));
  console.log('UPDATED_REF', refSha, 'FILES', uploaded.length);
})().catch((e) => { console.error('SOURCE_PUSH_FAILED', e && e.stack || e); process.exit(1); });

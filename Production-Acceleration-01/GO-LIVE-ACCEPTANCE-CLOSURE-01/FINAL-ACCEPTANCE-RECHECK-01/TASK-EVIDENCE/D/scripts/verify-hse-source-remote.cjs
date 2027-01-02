'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const REPO = 'ljt8825-hash/HSE';
const BRANCH = 'integration/hse-go-live-acceleration-03';
const WT = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const OUT = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/TEST-LOGS/final-source-remote-verify.json';
function git(args) { return execFileSync('git', ['-C', WT, ...args], { maxBuffer: 1024 * 1024 * 1024 }).toString('utf8'); }
function gh(endpoint) { return JSON.parse(execFileSync('gh', ['api', endpoint], { maxBuffer: 1024 * 1024 * 1024 }).toString('utf8')); }
(async () => {
  const localHead = git(['rev-parse', 'HEAD']).trim();
  const localTree = git(['rev-parse', 'HEAD^{tree}']).trim();
  const localParent = git(['rev-parse', 'HEAD^']).trim();
  const names = execFileSync('git', ['-C', WT, '-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', '--no-renames', 'HEAD'], { maxBuffer: 1024 * 1024 * 1024 }).toString('utf8').trim().split('\n').filter(Boolean);
  const ref = gh(`repos/${REPO}/git/ref/heads/${BRANCH}`);
  const commit = gh(`repos/${REPO}/git/commits/${ref.object.sha}`);
  const files = [];
  for (const rel of names) {
    const local = fs.readFileSync(path.join(WT, rel));
    const endpointPath = rel.split('/').map(encodeURIComponent).join('/');
    const r = gh(`repos/${REPO}/contents/${endpointPath}?ref=${ref.object.sha}`);
    // Contents API embeds content inline only up to 1MB; always read full bytes from the Git Blob endpoint by blob sha.
    const blob = gh(`repos/${REPO}/git/blobs/${r.sha}`);
    const remote = Buffer.from(blob.content.replace(/\n/g, ''), 'base64');
    if (blob.sha !== r.sha || blob.size !== r.size) throw new Error('remote blob metadata mismatch for ' + rel);
    const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
    files.push({ path: rel, remote_size: r.size, local_size: local.length, remote_blob_sha: r.sha, bytes_equal: remote.equals(local), sha256_local: sha256(local), sha256_remote: sha256(remote), sha256_match: sha256(local) === sha256(remote) });
  }
  const mainRef = gh(`repos/${REPO}/git/ref/heads/main`);
  const out = {
    verifiedAt: new Date().toISOString(), repo: REPO, branch: BRANCH,
    remote_ref_sha: ref.object.sha, local_head: localHead, head_match: ref.object.sha === localHead,
    remote_commit: { sha: commit.sha, tree: commit.tree.sha, parents: commit.parents.map((p) => p.sha), message_first_line: commit.message.split('\n')[0], author: commit.author, committer: commit.committer },
    tree_match: commit.tree.sha === localTree, local_tree: localTree,
    parent_match: commit.parents.length === 1 && commit.parents[0].sha === localParent,
    changed_file_count: names.length, files_checked: files.length, all_files_bytes_equal: files.every((f) => f.bytes_equal && f.sha256_match),
    files, hse_main_sha: mainRef.object.sha,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ ...out, files: undefined }, null, 2));
  if (!out.head_match || !out.tree_match || !out.parent_match || !out.all_files_bytes_equal) process.exit(1);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });

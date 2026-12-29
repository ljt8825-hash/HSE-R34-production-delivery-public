/* Push Sprint-11 commits to GitHub via Git Data API when direct git push is blocked by network.
 * Replicates the 6 local commits exactly (same blobs/trees/parents/author/committer/message) and creates the branch ref.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const WORKTREE = 'F:/hse-sprint11/worktrees/sprint11-mainline';
const REPO = 'ljt8825-hash/HSE';
const TMP = 'F:/hse-sprint11/upload-tmp';
fs.mkdirSync(TMP, { recursive: true });

const git = (args, opts = {}) => execFileSync('git', ['-C', WORKTREE, ...args], { maxBuffer: 64 * 1024 * 1024, ...opts });
const gitStr = (args) => git(args).toString('utf8');

function ghApi(method, endpoint, body) {
  const f = path.join(TMP, 'gh-body.json');
  if (body !== undefined) fs.writeFileSync(f, JSON.stringify(body));
  const args = ['api', '--method', method, endpoint];
  if (body !== undefined) args.push('--input', f);
  try {
    const out = execFileSync('gh', args, { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
    return JSON.parse(out);
  } catch (e) {
    const err = (e.stderr || '').toString();
    throw new Error(`gh api ${method} ${endpoint} failed: ${err.slice(0, 500)}`);
  }
}

function isoDate(ts, tz = '+0800') {
  const offMin = (tz[0] === '-' ? -1 : 1) * (parseInt(tz.slice(1, 3)) * 60 + parseInt(tz.slice(3, 5)));
  const d = new Date((ts + offMin * 60) * 1000);
  const s = d.toISOString().slice(0, 19);
  return `${s}${tz[0]}${tz.slice(1, 3)}:${tz.slice(3, 5)}`;
}

function parseCommit(sha) {
  const raw = gitStr(['cat-file', '-p', sha]);
  const sep = raw.indexOf('\n\n');
  const headers = raw.slice(0, sep).split('\n');
  const message = raw.slice(sep + 2);
  const tree = headers.find((h) => h.startsWith('tree ')).split(' ')[1];
  const parents = headers.filter((h) => h.startsWith('parent ')).map((h) => h.split(' ')[1]);
  const aLine = headers.find((h) => h.startsWith('author '));
  const cLine = headers.find((h) => h.startsWith('committer '));
  const parseWho = (line) => {
    const m = line.replace(/^(author|committer) /, '').match(/^(.*) <(.*)> (\d+) ([+-]\d{4})$/);
    return { name: m[1], email: m[2], ts: Number(m[3]), tz: m[4] };
  };
  return { sha, tree, parents, message, author: parseWho(aLine), committer: parseWho(cLine) };
}

const ORDER = [
  'b34725fa1b3232ee0b76e157d38d3b4259a6450f',
  'e045735dccb9ed7ab0cab2d0a8619b14d03f292b',
  '295b211e60120180569f0601c1e771db0f845a12',
  '2788fc0b2a648e73f487c863fa802ec0df49d1ed',
  '5153ff69ce08e08ec636fe6f524b28551b67924b',
  '14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919',
];

const result = { repo: REPO, steps: [], ref: null };
for (const sha of ORDER) {
  const c = parseCommit(sha);
  const step = { sha, tree: c.tree, parents: c.parents };
  // 1) ensure tree exists remotely: create from first-parent tree + changed blobs
  let treeSha = null;
  if (c.parents.length === 2 && c.tree === parseCommit(c.parents[1]).tree) {
    // merge commit whose tree equals second parent tree (sync merge)
    treeSha = c.tree;
    step.treeReused = true;
  } else {
    const baseTree = parseCommit(c.parents[0]).tree;
    const diffOut = gitStr(['diff-tree', '-r', '--no-commit-id', '--name-status', '-z', `${c.parents[0]}`, sha]);
    const parts = diffOut.split('\0').filter(Boolean);
    const entries = [];
    for (let i = 0; i < parts.length; i += 2) {
      const status = parts[i];
      const p = parts[i + 1];
      if (status.startsWith('D')) { entries.push({ path: p, mode: '100644', type: 'blob', sha: null }); continue; }
      const buf = git(['show', `${sha}:${p}`]);
      const blob = ghApi('POST', `repos/${REPO}/git/blobs`, { content: buf.toString('base64'), encoding: 'base64' });
      const localBlob = gitStr(['rev-parse', `${sha}:${p}`]).trim();
      if (blob.sha !== localBlob) throw new Error(`blob sha mismatch for ${p}: local ${localBlob} remote ${blob.sha}`);
      entries.push({ path: p, mode: '100644', type: 'blob', sha: blob.sha });
      step.blobs = step.blobs || [];
      step.blobs.push({ path: p, sha: blob.sha });
    }
    const tree = ghApi('POST', `repos/${REPO}/git/trees`, { base_tree: baseTree, tree: entries });
    treeSha = tree.sha;
    step.treeCreated = treeSha;
    if (treeSha !== c.tree) throw new Error(`tree sha mismatch for commit ${sha}: local ${c.tree} remote ${treeSha}`);
  }
  // 2) create commit object
  const commitBody = {
    message: c.message,
    tree: treeSha,
    parents: c.parents,
    author: { name: c.author.name, email: c.author.email, date: isoDate(c.author.ts, c.author.tz) },
    committer: { name: c.committer.name, email: c.committer.email, date: isoDate(c.committer.ts, c.committer.tz) },
  };
  const created = ghApi('POST', `repos/${REPO}/git/commits`, commitBody);
  step.remoteCommit = created.sha;
  step.message = c.message.split('\n')[0];
  if (created.sha !== sha) throw new Error(`commit sha mismatch for ${sha}: remote ${created.sha}; message=${JSON.stringify(c.message.slice(0, 80))}`);
  result.steps.push(step);
  console.log('OK', sha.slice(0, 10), step.message, 'tree=' + treeSha.slice(0, 10), step.blobs ? `blobs=${step.blobs.length}` : '');
}
// 3) create branch ref
const head = ORDER[ORDER.length - 1];
let refRes;
try {
  refRes = ghApi('POST', `repos/${REPO}/git/refs`, { ref: 'refs/heads/integration/hse-sprint11-production-candidate', sha: head });
} catch (e) {
  console.error('ref create error:', e.message);
  refRes = ghApi('GET', `repos/${REPO}/git/ref/heads/integration/hse-sprint11-production-candidate`);
}
result.ref = refRes.ref || refRes.message;
result.remoteSha = refRes.object ? refRes.object.sha : refRes.sha;
fs.writeFileSync('F:/hse-sprint11/logs/push-sprint11-gh-api.json', JSON.stringify(result, null, 2));
console.log('REF', result.ref, result.remoteSha);
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const [candidateDir, localSnapshot, remoteClone, outPath] = process.argv.slice(2);
if (!candidateDir || !localSnapshot || !remoteClone || !outPath) {
  console.error('usage: node verify-public-snapshot.mjs <candidateDir> <localSnapshot> <remoteClone> <outPath>');
  process.exit(2);
}
const keepDirs = new Set(['server','安全看板vben','grid-mobile-cloudflare','miniprogram','scripts','sql','deploy','tools','performance','security']);
const keepFiles = new Set(['.env.example','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','start-hse-lan.ps1','start-hse-naive-fe.ps1','start-hse-naive.ps1','start-hse-v2.ps1']);
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const blobSha = (buf) => sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));
const read = (p) => fs.readFileSync(p);
const exists = (p) => fs.existsSync(p);

const remoteHead = execFileSync('git', ['-C', remoteClone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const remoteTree = execFileSync('git', ['-C', remoteClone, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
const lsTree = execFileSync('git', ['-C', candidateDir, '-c', 'core.quotepath=false', 'ls-tree', '-r', '-z', '-l', 'HEAD'], { maxBuffer: 64 * 1024 * 1024 });
const entries = lsTree.toString('utf8').split('\0').filter(Boolean).map((line) => {
  const m = line.match(/^(\d+) (\w+) ([0-9a-f]+) +(\d+)\t(.*)$/s);
  if (!m) throw new Error('cannot parse ls-tree: ' + line.slice(0, 120));
  return { mode: m[1], type: m[2], sha: m[3], size: Number(m[4]), file: m[5] };
});

function mapPublic(p) {
  if (p.startsWith('.github/')) return 'ci-workflows-reference/' + p;
  return p;
}
function isKept(p) {
  if (p.startsWith('.github/')) return true;
  const first = p.split('/')[0];
  if (p.includes('/')) return keepDirs.has(first);
  return keepFiles.has(p);
}

const sourceFiles = [];
const mismatches = [];
for (const e of entries) {
  if (e.type !== 'blob' || !isKept(e.file)) continue;
  const pubRel = mapPublic(e.file);
  const pubPath = path.join(localSnapshot, pubRel);
  const remotePath = path.join(remoteClone, pubRel);
  const rec = { candidatePath: e.file, publicPath: pubRel, candidateBlobSha: e.sha, candidateSize: e.size };
  if (!exists(pubPath) || !exists(remotePath)) {
    mismatches.push({ ...rec, reason: !exists(pubPath) ? 'missing_local_public' : 'missing_remote_public' });
    sourceFiles.push(rec);
    continue;
  }
  const localBuf = read(pubPath);
  const remoteBuf = read(remotePath);
  rec.localBlobSha = blobSha(localBuf);
  rec.remoteBlobSha = blobSha(remoteBuf);
  rec.remoteSize = remoteBuf.length;
  rec.localSha256 = sha256(localBuf);
  rec.remoteSha256 = sha256(remoteBuf);
  const ok = e.sha === rec.localBlobSha && e.sha === rec.remoteBlobSha && e.size === localBuf.length && e.size === remoteBuf.length && rec.localSha256 === rec.remoteSha256;
  rec.ok = ok;
  if (!ok) mismatches.push({ ...rec, reason: 'content_mismatch' });
  sourceFiles.push(rec);
}

function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.name === '.git') continue;
      const abs = path.join(dir, d.name);
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(abs, r);
      else if (d.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out;
}
const localPublicFiles = listFiles(localSnapshot).filter((p) => p !== 'release/HSE-R30-REMOTE-VERIFICATION.json');
const allFileMismatches = [];
for (const rel of localPublicFiles) {
  const lp = path.join(localSnapshot, rel);
  const rp = path.join(remoteClone, rel);
  if (!exists(rp)) { allFileMismatches.push({ file: rel, reason: 'missing_remote' }); continue; }
  const lb = read(lp); const rb = read(rp);
  if (lb.length !== rb.length || sha256(lb) !== sha256(rb)) allFileMismatches.push({ file: rel, reason: 'sha256_or_size_mismatch', localSha256: sha256(lb), remoteSha256: sha256(rb) });
}
const remoteFiles = listFiles(remoteClone).filter((p) => p !== 'release/HSE-R30-REMOTE-VERIFICATION.json');
const extraRemote = remoteFiles.filter((p) => !localPublicFiles.includes(p));

const sumsPath = path.join(localSnapshot, 'release', 'HSE-R30-SHA256SUMS.txt');
const sumRows = fs.readFileSync(sumsPath, 'utf8').trim().split(/\r?\n/);
let sumOk = 0; const sumBad = [];
for (const row of sumRows) {
  const m = row.match(/^([0-9a-f]{64})  (.+)$/);
  if (!m) { sumBad.push({ row: row.slice(0, 100), reason: 'format' }); continue; }
  const rel = m[2];
  const lp = path.join(localSnapshot, rel);
  const rp = path.join(remoteClone, rel);
  if (!exists(lp) || !exists(rp)) { sumBad.push({ file: rel, reason: 'missing' }); continue; }
  const lh = sha256(read(lp)); const rh = sha256(read(rp));
  if (lh === m[1] && rh === m[1]) sumOk++; else sumBad.push({ file: rel, reason: 'sum_mismatch', local: lh, remote: rh, expected: m[1] });
}

const result = {
  schema: 'HSE-R30-PUBLIC-REMOTE-VERIFICATION-V1',
  verifiedAt: new Date().toISOString(),
  publicRepoUrl: 'https://github.com/ljt8825-hash/HSE-R30-production-delivery-public',
  remoteBranch: 'main',
  remoteHead,
  remoteTree,
  candidateHead: 'f06df07c9b6e2762665f9cf76350ea3ffea42c64',
  candidateTree: '0a0ae1613603929582d7e18f0fc9685077572ef8',
  candidateSourceFileCount: sourceFiles.length,
  sourceAllMatched: mismatches.length === 0,
  sourceMismatches: mismatches,
  publicLocalFileCount: localPublicFiles.length,
  publicRemoteFileCount: remoteFiles.length,
  allPublicFilesMatchedRemote: allFileMismatches.length === 0 && extraRemote.length === 0,
  allFileMismatches,
  extraRemoteFiles: extraRemote,
  sha256Sums: { file: 'release/HSE-R30-SHA256SUMS.txt', rows: sumRows.length, matched: sumOk, mismatches: sumBad },
  verificationMethod: 'Remote clone with core.autocrlf=false from GitHub public repo; compare every candidate source file Blob SHA (Git blob SHA-1), size, SHA256; compare every public snapshot file SHA256; verify SHA256SUMS entries against remote clone.',
  notes: [
    'Candidate source set = HEAD tracked files under kept application roots plus root config/start scripts; .github mapped to ci-workflows-reference/.github.',
    'Evidence/r29 subset and reports/patches/evidence are delivery files not part of application source.',
    'Isolated DB backup dump excluded from public repo; size and SHA256 are recorded in evidence/r30/backup/r30-restore-report.json and r30-e2e.dump.sha256.'
  ]
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ remoteHead, remoteTree, candidateSourceFileCount: sourceFiles.length, sourceAllMatched: result.sourceAllMatched, sourceMismatches: mismatches.length, publicLocalFileCount: localPublicFiles.length, publicRemoteFileCount: remoteFiles.length, allPublicFilesMatchedRemote: result.allPublicFilesMatchedRemote, sha256SumsMatched: sumOk, sha256SumsRows: sumRows.length, sha256SumsBad: sumBad.length, extraRemote: extraRemote.length }, null, 2));
process.exit(result.sourceAllMatched && result.allPublicFilesMatchedRemote && sumBad.length === 0 ? 0 : 1);
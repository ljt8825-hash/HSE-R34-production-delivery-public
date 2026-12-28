import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const [candidateDir, localSnapshot, remoteClone, zipPath, extractDir, outPath, publicScanPath] = process.argv.slice(2);
if (!candidateDir || !localSnapshot || !remoteClone || !zipPath || !extractDir || !outPath) {
  console.error('usage: node verify-r34-public-snapshot.mjs <candidateDir> <localSnapshot> <remoteClone> <zipPath> <extractDir> <outPath> [publicScanJson]');
  process.exit(2);
}
const keepDirs = new Set(['server','安全看板vben','grid-mobile-cloudflare','miniprogram','scripts','sql','deploy','tools','performance','security']);
const keepFiles = new Set(['.env.example','.dockerignore','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','start-hse-lan.ps1','start-hse-naive-fe.ps1','start-hse-naive.ps1','start-hse-v2.ps1','docker-entrypoint.sh','docker-compose.yml','docker-compose.vben.yml','docker-compose.production.yml','Dockerfile','Dockerfile.backend','Dockerfile.frontend.vben','nginx.conf','ecosystem.config.js','requirements.txt']);
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const blobSha = (buf) => sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));
const read = (p) => fs.readFileSync(p);
const exists = (p) => fs.existsSync(p);
const VERIFICATION = 'release/HSE-R34-REMOTE-VERIFICATION.json';
const ZIP_REL = 'release/HSE-R34-DELIVERY-PACKAGE.zip';
const ZIP_SHA_REL = 'release/HSE-R34-DELIVERY-PACKAGE.zip.sha256';

const remoteHead = execFileSync('git', ['-C', remoteClone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const remoteTree = execFileSync('git', ['-C', remoteClone, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
const localHead = execFileSync('git', ['-C', localSnapshot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const localTree = execFileSync('git', ['-C', localSnapshot, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
const candidateHead = execFileSync('git', ['-C', candidateDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const candidateTree = execFileSync('git', ['-C', candidateDir, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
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
  return out.sort();
}
const localPublicFiles = listFiles(localSnapshot).filter((p) => p !== VERIFICATION);
const allFileMismatches = [];
for (const rel of localPublicFiles) {
  const lp = path.join(localSnapshot, rel);
  const rp = path.join(remoteClone, rel);
  if (!exists(rp)) { allFileMismatches.push({ file: rel, reason: 'missing_remote' }); continue; }
  const lb = read(lp); const rb = read(rp);
  if (lb.length !== rb.length || sha256(lb) !== sha256(rb)) allFileMismatches.push({ file: rel, reason: 'sha256_or_size_mismatch', localSha256: sha256(lb), remoteSha256: sha256(rb) });
}
const remoteFiles = listFiles(remoteClone).filter((p) => p !== VERIFICATION);
const extraRemote = remoteFiles.filter((p) => !localPublicFiles.includes(p));

const sumsPath = path.join(localSnapshot, 'release', 'HSE-R34-SHA256SUMS.txt');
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

const localZipBuf = read(zipPath);
const remoteZipPath = path.join(remoteClone, ZIP_REL);
const remoteZipBuf = exists(remoteZipPath) ? read(remoteZipPath) : Buffer.alloc(0);
const zipShaLine = exists(path.join(remoteClone, ZIP_SHA_REL)) ? fs.readFileSync(path.join(remoteClone, ZIP_SHA_REL), 'utf8').trim() : '';
const zipSha = sha256(localZipBuf);
const zipInfo = {
  file: ZIP_REL,
  bytes: localZipBuf.length,
  sha256: zipSha,
  remoteBytes: remoteZipBuf.length,
  remoteSha256: remoteZipBuf.length ? sha256(remoteZipBuf) : null,
  remoteMatchesLocal: remoteZipBuf.length === localZipBuf.length && remoteZipBuf.length > 0 && sha256(remoteZipBuf) === zipSha,
  sha256FileMatches: zipShaLine === `${zipSha}  ${ZIP_REL}`,
  extractedFileCount: 0,
  extractedAllMatchedLocalAndRemote: false,
  extractedMismatches: [],
};
const extractFiles = listFiles(extractDir);
zipInfo.extractedFileCount = extractFiles.length;
for (const rel of extractFiles) {
  const ep = path.join(extractDir, rel);
  const lp = path.join(localSnapshot, rel);
  const rp = path.join(remoteClone, rel);
  if (!exists(lp) || !exists(rp)) { zipInfo.extractedMismatches.push({ file: rel, reason: !exists(lp) ? 'missing_local_original' : 'missing_remote' }); continue; }
  const eb = read(ep); const lb = read(lp); const rb = read(rp);
  if (eb.length !== lb.length || eb.length !== rb.length || sha256(eb) !== sha256(lb) || sha256(eb) !== sha256(rb)) {
    zipInfo.extractedMismatches.push({ file: rel, reason: 'zip_extract_size_or_sha256_mismatch', extractedSize: eb.length, localSize: lb.length, remoteSize: rb.length });
  }
}
zipInfo.extractedAllMatchedLocalAndRemote = zipInfo.extractedMismatches.length === 0;

let publicCredentialScan = null;
if (publicScanPath && exists(publicScanPath)) {
  const ps = JSON.parse(fs.readFileSync(publicScanPath, 'utf8'));
  publicCredentialScan = {
    reportFile: 'evidence/r34/credentials/r34-public-remote-scan.json',
    findings: Array.isArray(ps.findings) ? ps.findings.length : (ps.summary?.findingsCount ?? ps.findings),
    textFiles: ps.scope?.filesScanned ?? null,
    bytes: ps.scope?.bytesScanned ?? null,
    scannedWorkspace: ps.scope?.workspace ?? null,
    generatedAt: ps.generatedAt ?? null,
    ok: ps.ok ?? null,
    exitCode: ps.ok === true ? 0 : null,
  };
}

const codeChangesPath = path.join(localSnapshot, 'evidence', 'r34', 'release', 'r34-code-changes.json');
const codeChanges = JSON.parse(fs.readFileSync(codeChangesPath, 'utf8'));
const changedList = codeChanges.files.map((x) => x.file);

const result = {
  schema: 'HSE-R34-PUBLIC-REMOTE-VERIFICATION-V1',
  verifiedAt: new Date().toISOString(),
  publicRepoUrl: 'https://github.com/ljt8825-hash/HSE-R34-production-delivery-public',
  remoteBranch: 'main',
  remoteHead,
  remoteTree,
  localSnapshotHead: localHead,
  localSnapshotTree: localTree,
  candidateHead,
  candidateTree,
  candidateSourceFileCount: sourceFiles.length,
  dockerEntrypoint: (() => {
    const rec = sourceFiles.find((x) => x.candidatePath === 'docker-entrypoint.sh');
    if (!rec) return { file: 'docker-entrypoint.sh', present: false, ok: false };
    const localZipMatch = zipInfo && zipInfo.extractedMismatches ? !zipInfo.extractedMismatches.some((m) => m.file === 'docker-entrypoint.sh') : false;
    return { file: 'docker-entrypoint.sh', present: true, candidateBlobSha: rec.candidateBlobSha, localBlobSha: rec.localBlobSha, remoteBlobSha: rec.remoteBlobSha, candidateSize: rec.candidateSize, localSize: rec.remoteSize, remoteSize: rec.remoteSize, localSha256: rec.localSha256, remoteSha256: rec.remoteSha256, sourceMatched: rec.ok === true, zipExtractedMatched: localZipMatch && zipInfo.extractedFileCount > 0 };
  })(),
  r34ChangedFiles: changedList.map((p) => {
    const rec = sourceFiles.find((x) => x.candidatePath === p || x.publicPath === p);
    return { file: p, present: !!rec, ok: !!(rec && rec.ok === true) };
  }),
  r34ChangedFilesAllMatched: false,
  sourceAllMatched: mismatches.length === 0,
  sourceMismatches: mismatches,
  publicLocalFileCount: localPublicFiles.length,
  publicRemoteFileCount: remoteFiles.length,
  allPublicFilesMatchedRemote: allFileMismatches.length === 0 && extraRemote.length === 0,
  allFileMismatches,
  extraRemoteFiles: extraRemote,
  sha256Sums: { file: 'release/HSE-R34-SHA256SUMS.txt', rows: sumRows.length, matched: sumOk, mismatches: sumBad },
  zipPackage: zipInfo,
  publicCredentialScan,
  exclusions: {
    masterSha256Sums: ['release/HSE-R34-SHA256SUMS.txt'],
    rawZip: [ZIP_REL],
    rawZipChecksum: [ZIP_SHA_REL],
    postPushVerificationRecord: [VERIFICATION],
  },
  verificationMethod: 'Remote clone with core.autocrlf=false from GitHub public repo; compare every candidate source file Blob SHA (Git blob SHA-1), size, SHA256 against remote clone; compare every public snapshot file size/SHA256 local vs remote; verify SHA256SUMS entries against local and remote; compare raw ZIP bytes/SHA256 and zip.sha256; extract ZIP to a fresh directory and compare every extracted file size/SHA256 against local originals and remote clone; run fixed R34 secret scanner over the remote clone.',
  notes: [
    'Candidate source set = HEAD tracked files under kept application roots plus root config/start scripts; .github mapped to ci-workflows-reference/.github.',
    'Public repo root is the extracted ZIP delivery package; raw ZIP and zip.sha256 are uploaded under release/.',
    'This verification record is a post-push file excluded from HSE-R34-SHA256SUMS.txt and from the ZIP content; remoteHead/Tree here are pre-verification snapshot coordinates. Final HEAD/Tree after committing this record are recorded separately.',
    'R34 final public scan conclusion is publicCredentialScan in this file only.',
    'Root docker-entrypoint.sh and root deployment files (docker-compose*.yml, Dockerfile*, nginx.conf, ecosystem.config.js, requirements.txt, .dockerignore) are part of the kept candidate source set, the public snapshot, the ZIP content and SHA256SUMS; dockerEntrypoint records candidate/public/remote Blob SHA, size and SHA256.',
    'All R34 changed files are checked individually in r34ChangedFiles; docker-entrypoint.sh is delivered as an actual source file in public snapshot and ZIP.',
    'This file records the pre-verification remote HEAD/Tree; after committing this record the final remote HEAD/Tree are read back separately in evidence/r34/release/r34-public-remote-final-readback.json (README/verification self-exclusion: this record is excluded from master SHA256SUMS and ZIP; it does not certify private candidate commits were independently reviewed by ChatGPT).'
  ]
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
result.r34ChangedFilesAllMatched = result.r34ChangedFiles.every((x) => x.ok === true);
fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  remoteHead, remoteTree, candidateHead, candidateTree, candidateSourceFileCount: sourceFiles.length, sourceAllMatched: result.sourceAllMatched,
  sourceMismatches: mismatches.length, publicLocalFileCount: localPublicFiles.length, publicRemoteFileCount: remoteFiles.length,
  allPublicFilesMatchedRemote: result.allPublicFilesMatchedRemote, sha256SumsMatched: sumOk, sha256SumsRows: sumRows.length,
  sha256SumsBad: sumBad.length, extraRemote: extraRemote.length,
  zip: { bytes: zipInfo.bytes, sha256: zipInfo.sha256, remoteMatchesLocal: zipInfo.remoteMatchesLocal, sha256FileMatches: zipInfo.sha256FileMatches, extractedFileCount: zipInfo.extractedFileCount, extractedAllMatchedLocalAndRemote: zipInfo.extractedAllMatchedLocalAndRemote, extractedMismatches: zipInfo.extractedMismatches.length },
  publicCredentialScan
}, null, 2));
process.exit(result.sourceAllMatched && result.allPublicFilesMatchedRemote && sumBad.length === 0 && zipInfo.remoteMatchesLocal && zipInfo.sha256FileMatches && zipInfo.extractedAllMatchedLocalAndRemote && result.dockerEntrypoint.sourceMatched && result.dockerEntrypoint.zipExtractedMatched && result.r34ChangedFilesAllMatched && publicCredentialScan && publicCredentialScan.findings === 0 ? 0 : 1);
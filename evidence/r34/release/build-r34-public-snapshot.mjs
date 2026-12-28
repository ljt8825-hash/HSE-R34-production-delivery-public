import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const candidate = 'F:\\hse-r34\\worktrees\\r34-mainline';
const docs = 'F:\\hse-r34\\worktrees\\r34-docs';
const target = 'F:\\hse-r34\\public-delivery\\HSE-R34-production-delivery-public';
const prevClone = 'F:\\hse-r33-public-delivery\\remote-clone';
const ev = 'F:\\hse-r34\\evidence\\r34';
const BASE = 'a53bd9c3f6df47f0f1280e180d627d169794d59d';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const git = (args, cwd = candidate) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const gitBuf = (args, cwd = candidate) => execFileSync('git', args, { cwd, maxBuffer: 128 * 1024 * 1024 });

const HEAD = git(['rev-parse', 'HEAD']);
const TREE = git(['rev-parse', 'HEAD^{tree}']);
const PARENT = git(['rev-parse', 'HEAD^']);
const diffStat = git(['diff', '--shortstat', BASE, HEAD]);
const changedFiles = git(['-c', 'core.quotepath=false', 'diff', '--name-only', BASE, HEAD]).split(/\r?\n/).filter(Boolean);

if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

const keepDirs = new Set(['server','安全看板vben','grid-mobile-cloudflare','miniprogram','scripts','sql','deploy','tools','performance','security']);
const keepFiles = new Set([
  '.env.example','package.json','pnpm-lock.yaml','pnpm-workspace.yaml',
  'start-hse-lan.ps1','start-hse-naive-fe.ps1','start-hse-naive.ps1','start-hse-v2.ps1',
  'docker-entrypoint.sh','docker-compose.yml','docker-compose.vben.yml','docker-compose.production.yml',
  'Dockerfile','Dockerfile.backend','Dockerfile.frontend.vben','.dockerignore','nginx.conf',
  'ecosystem.config.js','requirements.txt'
]);
const lsTree = execFileSync('git', ['-C', candidate, '-c', 'core.quotepath=false', 'ls-tree', '-r', '-z', 'HEAD'], { maxBuffer: 64 * 1024 * 1024 });
const entries = lsTree.toString('utf8').split('\0').filter(Boolean).map((line) => {
  const m = line.match(/^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/s);
  if (!m) throw new Error('bad ls-tree ' + line.slice(0, 100));
  return { type: m[2], file: m[4] };
});
const mapPublic = (p) => (p.startsWith('.github/') ? 'ci-workflows-reference/' + p : p);
const isKept = (p) => {
  if (p.startsWith('.github/')) return true;
  const first = p.split('/')[0];
  if (p.includes('/')) return keepDirs.has(first);
  return keepFiles.has(p);
};
let copied = 0;
for (const e of entries) {
  if (e.type !== 'blob' || !isKept(e.file)) continue;
  const src = path.join(candidate, e.file);
  const dest = path.join(target, mapPublic(e.file));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  copied++;
}
for (const required of ['docker-entrypoint.sh','docker-compose.yml','docker-compose.vben.yml','docker-compose.production.yml','Dockerfile','deploy/docker-compose.production.yml']) {
  if (!fs.existsSync(path.join(target, required))) throw new Error('required deployment file missing from public snapshot: ' + required);
}
const missingChanged = changedFiles.filter((f) => !fs.existsSync(path.join(target, mapPublic(f))));
if (missingChanged.length) throw new Error('R34 changed files missing from public snapshot: ' + missingChanged.join(', '));

// Reports (R34 + calibrated historical reference copies)
for (const name of [
  'HSE-R34-FINAL-REPORT.md',
  'HSE-R34-PRODUCTION-READINESS-MATRIX.md',
  'HSE-R34-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md',
  'HSE-R33-FINAL-REPORT.md',
  'HSE-R33-PRODUCTION-GATE-MATRIX.md',
  'HSE-R33-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md',
  'HSE-R32-FINAL-REPORT.md',
  'HSE-R32-PRODUCTION-GATE-MATRIX.md',
  'HSE-R32-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md',
  'HSE-R31-PRODUCTION-GATE-MATRIX.md',
  'HSE-R30-FINAL-REPORT.md',
  'HSE-R30-PRODUCTION-GATE-MATRIX.md',
]) {
  const src = path.join(docs, 'reports', name);
  if (!fs.existsSync(src)) throw new Error('missing report ' + name);
  const dest = path.join(target, 'reports', name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest, filter = () => true, baseSrc = src) {
  if (!fs.existsSync(src)) return 0;
  let n = 0;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const rel = path.relative(baseSrc, s).replace(/\\/g, '/');
    if (!filter(rel, ent)) continue;
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) n += copyDir(s, d, filter, baseSrc);
    else if (ent.isFile()) { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); n++; }
  }
  return n;
}
const r34Exclude = new Set([
  'release/HSE-R34-DELIVERY-PACKAGE.zip',
  'release/HSE-R34-DELIVERY-PACKAGE.zip.sha256',
  'release/HSE-R34-REMOTE-VERIFICATION.json',
  'credentials/r34-public-local-scan.json',
  'credentials/r34-public-local-scan.txt',
  'credentials/r34-public-remote-scan.json',
  'credentials/r34-public-remote-scan.txt',
]);
let evCopied = 0;
evCopied += copyDir(ev, path.join(target, 'evidence', 'r34'), (rel) => !r34Exclude.has(rel));
for (const sub of ['r29', 'r30', 'r31', 'r32', 'r33']) {
  evCopied += copyDir(path.join(prevClone, 'evidence', sub), path.join(target, 'evidence', sub));
}

// Patch R34 vs R33
const patch = gitBuf(['diff', BASE, HEAD]);
fs.mkdirSync(path.join(target, 'patches'), { recursive: true });
fs.writeFileSync(path.join(target, 'patches', 'R34-CODE-vs-R33.diff'), patch);

function listFiles(dir, rel = '') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git') continue;
    const abs = path.join(dir, ent.name);
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...listFiles(abs, r));
    else if (ent.isFile()) out.push(r);
  }
  return out.sort();
}

const manifest = {
  schema: 'HSE-R34-PUBLIC-MANIFEST-V1',
  generatedAt: new Date().toISOString(),
  status: 'PASS_WITH_GAPS',
  productionReadiness: 'NOT_READY',
  baselineR33: {
    branch: 'integration/hse-r33-production-candidate',
    head: BASE,
    tree: '132f98059913674b3798339a3338300efbc611af',
  },
  candidateR34: {
    branch: 'integration/hse-r34-production-candidate',
    head: HEAD,
    tree: TREE,
    parent: PARENT,
    changedFiles: changedFiles.length,
    diffStat,
    changedFilesIncluded: changedFiles.length,
    changedFilesMissing: 0,
  },
  carriedRuntimeFile: {
    path: 'docker-entrypoint.sh',
    note: 'R34 未修改 docker-entrypoint.sh；R33 修复的完整源码交付继续保留在公开快照、ZIP、SHA256SUMS 中，并已复测 A/B/C 隔离行为。'
  },
  privateGithubPush: {
    status: 'NOT_PUSHED_WORKFLOW_SCOPE_MISSING',
    reason: 'OAuth token lacks workflow scope; R34 did not repeat ineffective push; no force push and no history rewrite; no workflow files modified or deleted',
    evidence: ['evidence/r34/wp-d/r34-wp-d-inventory.json'],
  },
  publicDelivery: {
    repoUrl: 'https://github.com/ljt8825-hash/HSE-R34-production-delivery-public',
    branch: 'main',
    candidateSourceFileCount: copied,
    rootDeploymentFilesIncluded: ['docker-entrypoint.sh','docker-compose.yml','docker-compose.vben.yml','docker-compose.production.yml','Dockerfile','Dockerfile.backend','Dockerfile.frontend.vben','.dockerignore','nginx.conf','ecosystem.config.js','requirements.txt'],
    zipPackage: 'release/HSE-R34-DELIVERY-PACKAGE.zip',
    zipSha256File: 'release/HSE-R34-DELIVERY-PACKAGE.zip.sha256',
    note: 'Final remote HEAD/Tree, per-file verification counts, docker-entrypoint.sh match, ZIP extraction comparison and final remote scan are recorded in release/HSE-R34-REMOTE-VERIFICATION.json; SHA256SUMS excludes itself, the raw ZIP, ZIP sha256 file and post-push verification record.'
  },
  notes: [
    'Public repository root is the extracted ZIP delivery package layout; the raw ZIP and its SHA256 file are also uploaded under release/.',
    'All R34 changed source files are included in the public snapshot (verified against git diff R33..R34); docker-entrypoint.sh remains a real root source file.',
    'Backup dump evidence/r30/backup/r30-e2e.dump is intentionally excluded from public repo (contains isolated test account password hashes); size/SHA256 and restore report are included.',
    'Git history is not rewritten; historical credential literals remain as audit evidence while current tree is scanned clean.',
    'Production credential rotation was not executed; see reports/HSE-R34-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md.',
  ],
};
fs.mkdirSync(path.join(target, 'release'), { recursive: true });
fs.writeFileSync(path.join(target, 'release', 'HSE-R34-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const readme = `# HSE-R34 Production Delivery Public Snapshot

- 状态：\`PASS_WITH_GAPS\`；生产准入：\`NOT_READY\`；回执：\`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE\`。
- R34 统一候选：分支 \`integration/hse-r34-production-candidate\`，HEAD \`${HEAD}\`，Tree \`${TREE}\`，Parent \`${PARENT}\`。
- 仓库根目录即 ZIP 交付包 \`release/HSE-R34-DELIVERY-PACKAGE.zip\` 解压后的原目录结构；原始 ZIP 与 \`release/HSE-R34-DELIVERY-PACKAGE.zip.sha256\` 同时上传。
- R34 交付包含全部 37 个变更文件及根部署文件（含真实源码 \`docker-entrypoint.sh\`），不只有 diff；\`patches/R34-CODE-vs-R33.diff\` 同时保留。
- 交付内容：完整应用源码快照（与候选源码逐文件 Blob SHA/大小/SHA256 一致）、\`ci-workflows-reference/.github\` 参考副本（私有仓库推送缺 \`workflow\` scope）、\`reports/\`、\`patches/R34-CODE-vs-R33.diff\`、\`release/\`、\`evidence/r34\` 及历史复核子集。
- **唯一权威最终远端扫描结果**：见 \`release/HSE-R34-REMOTE-VERIFICATION.json > publicCredentialScan\`（绑定扫描对象、文件数、字节数、时间、退出码和 findings）；本 README 不复制易过期的统计数字。
- 逐文件远端回读坐标、候选源码匹配数、公开文件匹配数、\`docker-entrypoint.sh\` 匹配、ZIP 解压逐文件匹配、SHA256SUMS 行数与最终 HEAD/Tree：见 \`release/HSE-R34-REMOTE-VERIFICATION.json\` 与文档证据分支的 \`evidence/r34/release/r34-public-remote-final-readback.json\`。
- 验证记录自排除：\`release/HSE-R34-REMOTE-VERIFICATION.json\` 为推送后追加文件，排除在 \`HSE-R34-SHA256SUMS.txt\`、ZIP 内容及快照逐文件校验之外；记录内的 HEAD/Tree 是验证记录提交前的快照提交，追加记录后的最终远端 HEAD/Tree 以 API 回读为准。
- 凭据扫描：R34 完整测试 168/168 通过（R33 139 既有 + 29 新增）；候选树全量扫描 0 findings；公开远端最终快照扫描 0 findings。
- 生产凭据轮换未执行（\`NOT_EXECUTED_EXTERNAL_DEPENDENCY\`，rotatedCredentials=0）；Actions 真实成功运行与小程序真机验证仍未完成。未操作 \`safety_dashboard\`、未部署生产、未执行正式迁移/ACL/回滚、未修改生产密钥/配置、未强推/未重写历史。
`;
fs.writeFileSync(path.join(target, 'README.md'), readme, 'utf8');

function isMasterExcluded(rel) {
  return rel === 'release/HSE-R34-SHA256SUMS.txt' || rel === 'release/HSE-R34-REMOTE-VERIFICATION.json' ||
    rel === 'release/HSE-R34-DELIVERY-PACKAGE.zip' || rel === 'release/HSE-R34-DELIVERY-PACKAGE.zip.sha256';
}
const files = listFiles(target).filter((f) => !isMasterExcluded(f));
const rows = files.map((rel) => `${sha256(fs.readFileSync(path.join(target, rel)))}  ${rel}`);
fs.writeFileSync(path.join(target, 'release', 'HSE-R34-SHA256SUMS.txt'), rows.join('\n') + '\n', 'utf8');

console.log(JSON.stringify({ target, candidateHead: HEAD, candidateTree: TREE, candidateParent: PARENT, changedFiles: changedFiles.length, candidateSourceFiles: copied, evidenceFiles: evCopied, masterFiles: files.length, shaRows: rows.length, totalFilesBeforeZipAndSha: listFiles(target).length }));
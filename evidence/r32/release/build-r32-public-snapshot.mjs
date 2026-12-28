import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = 'D:\\hse-r10-r14-parallel-closure-01';
const candidate = path.join(root, 'worktrees', 'r32-mainline');
const docs = path.join(root, 'worktrees', 'r32-docs');
const target = path.join(root, 'public-delivery', 'HSE-R32-production-delivery-public');
const r31Clone = path.join(root, 'public-delivery', 'HSE-R31-remote-verify');
const ev = path.join(root, 'evidence', 'r32');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const git = (args, cwd = candidate) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const gitBuf = (args, cwd = candidate) => execFileSync('git', args, { cwd, maxBuffer: 128 * 1024 * 1024 });

if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

const keepDirs = new Set(['server','安全看板vben','grid-mobile-cloudflare','miniprogram','scripts','sql','deploy','tools','performance','security']);
const keepFiles = new Set(['.env.example','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','start-hse-lan.ps1','start-hse-naive-fe.ps1','start-hse-naive.ps1','start-hse-v2.ps1']);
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

// Reports (R32 + calibrated historical reference copies)
for (const name of [
  'HSE-R32-FINAL-REPORT.md',
  'HSE-R32-PRODUCTION-GATE-MATRIX.md',
  'HSE-R32-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md',
  'HSE-R31-FINAL-REPORT.md',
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
const r32Exclude = new Set([
  'release/HSE-R32-DELIVERY-PACKAGE.zip',
  'release/HSE-R32-DELIVERY-PACKAGE.zip.sha256',
  'release/HSE-R32-REMOTE-VERIFICATION.json',
  'credentials/r32-public-local-scan.json',
  'credentials/r32-public-local-scan.txt',
  'credentials/r32-public-remote-scan.json',
  'credentials/r32-public-remote-scan.txt',
  'credentials/r32-credential-classification.json',
]);
let evCopied = 0;
evCopied += copyDir(ev, path.join(target, 'evidence', 'r32'), (rel) => !r32Exclude.has(rel));
for (const sub of ['r29', 'r30', 'r31']) {
  evCopied += copyDir(path.join(r31Clone, 'evidence', sub), path.join(target, 'evidence', sub));
}

// Patch R32 vs R31
const patch = gitBuf(['diff', '9e3da6e02e473542564f390ad0f9522f74310c27', '7e543f9cb8865d6759f5d93acb6c2a8db271580a']);
fs.mkdirSync(path.join(target, 'patches'), { recursive: true });
fs.writeFileSync(path.join(target, 'patches', 'R32-CODE-vs-R31.diff'), patch);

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
  schema: 'HSE-R32-PUBLIC-MANIFEST-V1',
  generatedAt: new Date().toISOString(),
  status: 'PASS_WITH_GAPS',
  productionReadiness: 'NOT_READY',
  baselineR31: {
    branch: 'integration/hse-r31-production-candidate',
    head: '9e3da6e02e473542564f390ad0f9522f74310c27',
    tree: '6f46a61181353029f74e1ce02596407449a645b1',
  },
  candidateR32: {
    branch: 'integration/hse-r32-production-candidate',
    head: '7e543f9cb8865d6759f5d93acb6c2a8db271580a',
    tree: 'ce18cb5c673d0b729ad293e90de70d0a2fb11376',
    parent: '9e3da6e02e473542564f390ad0f9522f74310c27',
    changedFiles: 9,
    insertions: 155,
    deletions: 81,
  },
  privateGithubPush: {
    status: 'EXTERNAL_TECHNICAL_DEPENDENCY',
    reason: 'OAuth token lacks workflow scope; R32 did not repeat ineffective push; no force push and no history rewrite; no workflow files modified or deleted',
    evidence: ['evidence/r31/ci/r31-private-code-push-attempt.log', 'evidence/r32/ci/r32-private-scope-check.log'],
  },
  publicDelivery: {
    repoUrl: 'https://github.com/ljt8825-hash/HSE-R32-production-delivery-public',
    branch: 'main',
    candidateSourceFileCount: copied,
    zipPackage: 'release/HSE-R32-DELIVERY-PACKAGE.zip',
    zipSha256File: 'release/HSE-R32-DELIVERY-PACKAGE.zip.sha256',
    note: 'Final remote HEAD/Tree, per-file verification counts, ZIP extraction comparison and final remote scan are recorded in release/HSE-R32-REMOTE-VERIFICATION.json; SHA256SUMS excludes itself, the raw ZIP, ZIP sha256 file and post-push verification record.',
  },
  notes: [
    'Public repository root is the extracted ZIP delivery package layout; the raw ZIP and its SHA256 file are also uploaded under release/.',
    'Backup dump evidence/r30/backup/r30-e2e.dump is intentionally excluded from public repo (contains isolated test account password hashes); size/SHA256 and restore report are included.',
    'Git history is not rewritten; historical credential literals remain as audit evidence while current tree is scanned clean.',
    'Production credential rotation was not executed; see reports/HSE-R32-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md.',
  ],
};
fs.mkdirSync(path.join(target, 'release'), { recursive: true });
fs.writeFileSync(path.join(target, 'release', 'HSE-R32-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const readme = `# HSE-R32 Production Delivery Public Snapshot

- 状态：\`PASS_WITH_GAPS\`；生产准入：\`NOT_READY\`；回执：\`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE\`。
- R32 统一候选：分支 \`integration/hse-r32-production-candidate\`，HEAD \`7e543f9cb8865d6759f5d93acb6c2a8db271580a\`，Tree \`ce18cb5c673d0b729ad293e90de70d0a2fb11376\`，Parent \`9e3da6e02e473542564f390ad0f9522f74310c27\`。
- 仓库根目录即 ZIP 交付包 \`release/HSE-R32-DELIVERY-PACKAGE.zip\` 解压后的原目录结构；原始 ZIP 与 \`release/HSE-R32-DELIVERY-PACKAGE.zip.sha256\` 同时上传。
- 交付内容：完整应用源码快照（与候选源码逐文件 Blob SHA/大小/SHA256 一致）、\`ci-workflows-reference/.github\` 参考副本（私有仓库推送缺 \`workflow\` scope）、\`reports/\`、\`patches/R32-CODE-vs-R31.diff\`、\`release/\`、\`evidence/r32\` 及历史复核子集。
- **唯一权威最终远端扫描结果**：见 \`release/HSE-R32-REMOTE-VERIFICATION.json > publicCredentialScan\`（绑定扫描对象、文件数、字节数、时间、退出码和 findings）；本 README 不复制易过期的统计数字。
- 逐文件远端回读坐标、候选源码 Blob 匹配数、公开文件匹配数、ZIP 解压逐文件匹配、SHA256SUMS 行数与最终 HEAD/Tree：见 \`release/HSE-R32-REMOTE-VERIFICATION.json\` 与文档/证据分支的 \`evidence/r32/release/r32-public-remote-final-readback.json\`。
- 验证记录自排除：\`release/HSE-R32-REMOTE-VERIFICATION.json\` 为推送后追加文件，排除在 \`HSE-R32-SHA256SUMS.txt\`、ZIP 内容及快照逐文件校验之外；记录内的 HEAD/Tree 是验证记录提交前的快照提交，加入后的最终远端 HEAD/Tree 以 API 回读为准。
- 凭据扫描：扫描器已删除大写下划线整类豁免，测试 110/110 通过；候选树与公开远端最终快照扫描 0 findings。R31 三份公开扫描记录对象/阶段不同，差异解释见 \`evidence/r32/credentials/r32-r31-evidence-reconciliation.json\`。
- 生产凭据轮换未执行（\`NOT_EXECUTED_EXTERNAL_DEPENDENCY\`）；Actions 真实运行与小程序真机验证仍为外部技术依赖。未操作 \`safety_dashboard\`、未部署生产、未执行正式迁移、未修改生产密钥/配置、未强推/未重写历史。
`;
fs.writeFileSync(path.join(target, 'README.md'), readme, 'utf8');

function isMasterExcluded(rel) {
  return rel === 'release/HSE-R32-SHA256SUMS.txt' || rel === 'release/HSE-R32-REMOTE-VERIFICATION.json' ||
    rel === 'release/HSE-R32-DELIVERY-PACKAGE.zip' || rel === 'release/HSE-R32-DELIVERY-PACKAGE.zip.sha256';
}
const files = listFiles(target).filter((f) => !isMasterExcluded(f));
const rows = files.map((rel) => `${sha256(fs.readFileSync(path.join(target, rel)))}  ${rel}`);
fs.writeFileSync(path.join(target, 'release', 'HSE-R32-SHA256SUMS.txt'), rows.join('\n') + '\n', 'utf8');

console.log(JSON.stringify({ target, candidateSourceFiles: copied, evidenceFiles: evCopied, masterFiles: files.length, shaRows: rows.length, totalFilesBeforeZipAndSha: files.length + 1 }));
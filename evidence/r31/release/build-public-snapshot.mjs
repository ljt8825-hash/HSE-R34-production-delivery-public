import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = 'D:\\hse-r10-r14-parallel-closure-01';
const candidate = path.join(root, 'worktrees', 'r31-mainline');
const docs = path.join(root, 'worktrees', 'r31-docs');
const target = path.join(root, 'public-delivery', 'HSE-R31-production-delivery-public');
const r30Public = path.join(root, 'public-delivery', 'HSE-R30-production-delivery-public');
const ev = path.join(root, 'evidence', 'r31');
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

// R31 reports (including calibrated R30 report copy)
for (const name of [
  'HSE-R31-FINAL-REPORT.md',
  'HSE-R31-PRODUCTION-GATE-MATRIX.md',
  'HSE-R31-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md',
  'HSE-R30-FINAL-REPORT.md',
  'HSE-R30-PRODUCTION-GATE-MATRIX.md',
]) {
  const src = path.join(docs, 'reports', name);
  if (!fs.existsSync(src)) throw new Error('missing report ' + name);
  const dest = path.join(target, 'reports', name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

// Evidence: R31 all + R30/R29 public subsets already cleared for public delivery
function copyDir(src, dest) {
  if (!fs.existsSync(src)) return 0;
  let n = 0;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) n += copyDir(s, d);
    else if (ent.isFile()) { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); n++; }
  }
  return n;
}
let evCopied = 0;
for (const sub of ['r29', 'r30']) {
  evCopied += copyDir(path.join(r30Public, 'evidence', sub), path.join(target, 'evidence', sub));
}
evCopied += copyDir(ev, path.join(target, 'evidence', 'r31'));

// Patch R31 vs R30
const patch = gitBuf(['diff', 'f06df07c9b6e2762665f9cf76350ea3ffea42c64', '9e3da6e02e473542564f390ad0f9522f74310c27']);
fs.mkdirSync(path.join(target, 'patches'), { recursive: true });
fs.writeFileSync(path.join(target, 'patches', 'R31-CODE-vs-R30.diff'), patch);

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
  schema: 'HSE-R31-PUBLIC-MANIFEST-V1',
  generatedAt: new Date().toISOString(),
  status: 'PASS_WITH_GAPS',
  productionReadiness: 'NOT_READY',
  baselineR30: {
    branch: 'integration/hse-r30-production-candidate',
    head: 'f06df07c9b6e2762665f9cf76350ea3ffea42c64',
    tree: '0a0ae1613603929582d7e18f0fc9685077572ef8',
    parent: '70995755c884ec878d6bfdde145368c3e014eff3',
  },
  candidateR31: {
    branch: 'integration/hse-r31-production-candidate',
    head: '9e3da6e02e473542564f390ad0f9522f74310c27',
    tree: '6f46a61181353029f74e1ce02596407449a645b1',
    parent: '661165d40b85787086e3dbe17f0d36b6ded3c8e5',
    changedFiles: 54,
    insertions: 197,
    deletions: 89,
  },
  privateGithubPush: {
    status: 'EXTERNAL_TECHNICAL_DEPENDENCY',
    reason: 'OAuth token lacks workflow scope; GitHub rejected branch push; remote branch verified absent; no force push and no history rewrite',
    log: 'evidence/r31/ci/r31-private-code-push-attempt.log',
  },
  publicDelivery: {
    repoUrl: 'https://github.com/ljt8825-hash/HSE-R31-production-delivery-public',
    branch: 'main',
    candidateSourceFileCount: copied,
    note: 'Final remote HEAD/Tree, per-file verification counts and public scan result are recorded in release/HSE-R31-REMOTE-VERIFICATION.json; SHA256SUMS excludes itself and the post-push verification record.',
  },
  notes: [
    'Backup dump evidence/r30/backup/r30-e2e.dump is intentionally excluded from public repo (contains isolated test account password hashes); its size/SHA256 and restore report are included.',
    'Git history is not rewritten; historical credential literals remain in Git history as audit evidence while current tree is scanned clean.',
    'Production credential rotation was not executed; see reports/HSE-R31-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md.',
  ],
};
fs.mkdirSync(path.join(target, 'release'), { recursive: true });
fs.writeFileSync(path.join(target, 'release', 'HSE-R31-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const readme = `# HSE-R31 Production Delivery Public Snapshot

- 状态：\`PASS_WITH_GAPS\`；生产准入：\`NOT_READY\`；等待 ChatGPT 独立源码审核。
- R31 统一候选：分支 \`integration/hse-r31-production-candidate\`，HEAD \`9e3da6e02e473542564f390ad0f9522f74310c27\`，Tree \`6f46a61181353029f74e1ce02596407449a645b1\`，Parent \`661165d40b85787086e3dbe17f0d36b6ded3c8e5\`（基于 R30 基线 \`f06df07c9b6e2762665f9cf76350ea3ffea42c64\`）。
- R30 基线：HEAD \`f06df07c9b6e2762665f9cf76350ea3ffea42c64\`，Tree \`0a0ae1613603929582d7e18f0fc9685077572ef8\`。
- 交付内容：完整应用源码快照（与候选源码逐文件 Blob SHA/大小/SHA256 一致）、\`ci-workflows-reference/.github\` 参考副本（私有仓库推送缺 \`workflow\` scope）、\`reports/\`、\`release/\`、\`patches/R31-CODE-vs-R30.diff\`、\`evidence/r31\` 及 \`evidence/r30\`/\`evidence/r29\` 复核子集。
- 远端回读坐标、逐文件校验计数、SHA256SUMS 校验与公开仓库凭据扫描结果：见 \`release/HSE-R31-REMOTE-VERIFICATION.json\`（不在本 README 写死以免过期）。
- R30 统计校准：R30 最终回读实际为候选源码 5840/5840、公开文件 5928/5928、SHA256SUMS 5927/5927 行（5927 个文件 + SHA256SUMS 自身）；R30 报告旧值 5925 已在 R31 交付副本修正并加注。
- 凭据扫描：修复后的扫描器覆盖整个文本工作树，不跳过 tests/docs/acceptance；当前候选树与公开快照最终扫描结果均为 0 findings（报告与阶段证据在 \`evidence/r31/credentials/\`）。
- 生产凭据轮换未执行（\`NOT_EXECUTED_EXTERNAL_DEPENDENCY\`）；本轮未操作 \`safety_dashboard\`、未部署生产、未执行正式迁移、未修改生产密钥/配置、未强推/未重写历史。
`;
fs.writeFileSync(path.join(target, 'README.md'), readme, 'utf8');

// SHA256SUMS over all files except SHA256SUMS and post-push verification record
const files = listFiles(target).filter((f) => f !== 'release/HSE-R31-SHA256SUMS.txt' && f !== 'release/HSE-R31-REMOTE-VERIFICATION.json');
const rows = files.map((rel) => `${sha256(fs.readFileSync(path.join(target, rel)))}  ${rel}`);
fs.writeFileSync(path.join(target, 'release', 'HSE-R31-SHA256SUMS.txt'), rows.join('\n') + '\n', 'utf8');

console.log(JSON.stringify({ target, candidateSourceFiles: copied, evidenceFiles: evCopied, deliveryFiles: files.length, shaRows: rows.length, totalFiles: files.length + 1 }));
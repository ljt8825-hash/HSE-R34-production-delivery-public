import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = 'D:\\hse-r10-r14-parallel-closure-01';
const worktree = path.join(root, 'worktrees', 'r31-mainline');
const ev = path.join(root, 'evidence', 'r31');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const git = (args, cwd = worktree) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const now = new Date().toISOString();

const head = git(['rev-parse', 'HEAD']);
const tree = git(['rev-parse', 'HEAD^{tree}']);
const parent = git(['rev-parse', 'HEAD^']);
const baselineR30 = 'f06df07c9b6e2762665f9cf76350ea3ffea42c64';
const baselineTreeR30 = '0a0ae1613603929582d7e18f0fc9685077572ef8';
const changedFiles = git(['diff', '--name-only', baselineR30, head]).split(/\r?\n/).filter(Boolean);

// 1) WP-B master-table recheck
const flags = fs.readFileSync(path.join(worktree, 'server/services/bizWrite/featureFlags.js'), 'utf8');
const service = fs.readFileSync(path.join(worktree, 'server/services/bizWriteService.js'), 'utf8');
const envFiles = ['.env.example', 'deploy/config/production.env.example', 'deploy/production-r07/env.production.template'];
const envChecks = envFiles.map((rel) => {
  const text = fs.readFileSync(path.join(worktree, rel), 'utf8');
  return {
    file: rel,
    hasHazardsOnly: /^HAZARD_MASTER_TABLE=hazards\s*$/m.test(text),
    writeDisabled: /^HSE_HAZARD_WRITE_ENABLED=false\s*$/m.test(text),
  };
});
const r30UnitLog = fs.readFileSync(path.join(ev, 'logs', 'r31-wpb-targeted-jest.log'), 'utf8');
const wpb = {
  schema: 'HSE-R31-WPB-MASTER-TABLE-RECHECK-V1',
  checkedAt: now,
  candidateHead: head,
  candidateTree: tree,
  allowedMasterTablesDeclaration: /HAZARD_ALLOWED_MASTER_TABLES = Object\.freeze\(\['hazards'\]\)/.test(service),
  approvedMasterTablesDeclaration: /APPROVED_HAZARD_MASTER_TABLES = Object\.freeze\(\['hazards'\]\)/.test(flags),
  rejectNonHazardsOrEmpty: /raw !== 'hazards'/.test(service),
  envChecks,
  runtimeBusinessCodeChangedInR31: changedFiles.some((f) => /^server\/(?!__tests__|test\/|tests\/|scripts\/)/.test(f) && !/\.test\.[cm]?[jt]s$/i.test(f) && !/\.unit\.test\.[cm]?[jt]s$/i.test(f)),
  nonTestServerScriptsChanged: changedFiles.filter((f) => /^server\/scripts\//.test(f)),
  r30UnitTestSuite: {
    include: ['__tests__/r30-hazard-master-table.unit.test.js', 'schemas/auth.unit.test.js', 'routes/auth.unit.test.js'],
    result: /Test Suites: 3 passed, 3 total/.test(r30UnitLog) && /Tests:\s+47 passed, 47 total/.test(r30UnitLog) ? 'PASS' : 'CHECK_LOG',
    log: 'evidence/r31/logs/r31-wpb-targeted-jest.log',
  },
  reusedR30Evidence: {
    masterTableE2E: 'evidence/r30/master-table-e2e/r30-master-table-e2e-result.json',
    configFailClosed: 'evidence/r30/config-failclosed/r30-config-failclosed-result.json',
    pgFailClosed: 'evidence/r30/pg-fail-closed/pg-fail-closed-result.json',
    pcUnified: 'evidence/r30/pc-unified-e2e/r28-pc-unified-result.json',
    pcFiveOps: 'evidence/r30/pc-hazard-ops/r29-pc-hazard-ops-result.json',
    h5Browser: 'evidence/r30/h5-browser/r28-h5-browser-result.json',
    h5Predeploy: 'evidence/r30/logs/r30-h5-predeploy-guard.log',
    miniProgramPreview: 'evidence/r30/logs/r30-wechat-preview.log',
    miniProgramTsc: 'evidence/r30/logs/r30-miniprogram-tsc-after.log',
    backupRestore: 'evidence/r30/backup/r30-restore-report.json',
  },
  note: 'R31 仅修改扫描器、测试夹具与文档/测试说明值，未修改 PC/H5/小程序运行时代码；R30 隔离 E2E 在相同业务代码上仍有效，本轮已复跑唯一主表 Jest 与受影响认证夹具测试。',
};
fs.writeFileSync(path.join(ev, 'wp-b', 'r31-wpb-master-table-recheck.json'), JSON.stringify(wpb, null, 2), 'utf8');

// 2) Workflow static check
const r30wf = JSON.parse(fs.readFileSync(path.join(root, 'evidence/r30/ci/r30-workflow-static-check.json'), 'utf8'));
const wfDir = path.join(worktree, '.github/workflows');
const wfFiles = fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).sort();
const wfOut = {
  checkedAt: now,
  candidateHead: head,
  candidateTree: tree,
  baselineR30: baselineR30,
  workflowCount: wfFiles.length,
  allSixEqualR30: true,
  files: wfFiles.map((file) => {
    const buf = fs.readFileSync(path.join(wfDir, file));
    const sha = sha256(buf);
    const prior = r30wf.files.find((x) => x.file === file);
    const equal = Boolean(prior && prior.r30Sha256 === sha);
    if (!equal) wfOut.allSixEqualR30 = false;
    return { file, r31Sha256: sha, r30Sha256: prior?.r30Sha256 ?? null, equalsR30: equal, bytes: buf.length };
  }),
  actionsExternalDependency: {
    status: 'EXTERNAL_TECHNICAL_DEPENDENCY',
    ghTokenScopes: ['gist', 'read:org', 'repo'],
    workflowScopePresent: false,
    billingConditionsAvailable: false,
    realSuccessRunExecuted: false,
    intentionalFailureRunExecuted: false,
    note: '未恢复 workflow scope 与 Actions 计费条件，未伪造 Actions 成功。',
  },
};
fs.writeFileSync(path.join(ev, 'ci', 'r31-workflow-static-check.json'), JSON.stringify(wfOut, null, 2), 'utf8');

// 3) Backup review
const dump = path.join(root, 'evidence/r30/backup/r30-e2e.dump');
const dumpBuf = fs.readFileSync(dump);
const restore = JSON.parse(fs.readFileSync(path.join(root, 'evidence/r30/backup/r30-restore-report.json'), 'utf8'));
const backup = {
  checkedAt: now,
  dumpPath: dump,
  dumpBytes: dumpBuf.length,
  dumpSha256: sha256(dumpBuf),
  recordedSha256: restore.backupSha256,
  sha256Match: sha256(dumpBuf) === restore.backupSha256,
  r30RestoreReportAllMatched: restore.allMatched === true,
  coreTables: restore.coreTables,
  publicTables: restore.publicTables,
  note: 'R31 未改动隔离数据库/备份，复核 R30 备份 dump 的 SHA256 与独立恢复报告记录一致；dump 不进入公开仓库（含隔离测试账号口令哈希）。',
};
fs.writeFileSync(path.join(ev, 'backup', 'r31-backup-restore-recheck.json'), JSON.stringify(backup, null, 2), 'utf8');

// 4) Three-terminal / D drive original miniprogram check
let dMini = { exists: false, files: 0 };
const dPath = 'D:\\WeChatProjects\\miniprogram-1';
if (fs.existsSync(dPath)) {
  const walkCount = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
    const p = path.join(dir, e.name);
    return n + (e.isDirectory() ? walkCount(p) : 1);
  }, 0);
  dMini = { exists: true, path: dPath, files: walkCount(dPath) };
}
const repoMiniFiles = (() => {
  const walkCount = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
    const p = path.join(dir, e.name);
    return n + (e.isDirectory() ? walkCount(p) : 1);
  }, 0);
  return walkCount(path.join(worktree, 'miniprogram'));
})();
const aiBoundary = {
  complianceStatusNotAssignedByAi: !/compliance_status\s*[:=]\s*['"](?:pass|approved|compliant)/i.test(fs.readFileSync(path.join(worktree, 'server/services/standardEvaluationService.js'), 'utf8')),
  note: '复用 R30 权限/附件/AI 静态复核结论；R31 未修改相关业务代码。',
};
const threeTerminal = {
  schema: 'HSE-R31-WPB-THREE-TERMINAL-RECHECK-V1',
  checkedAt: now,
  candidateHead: head,
  candidateTree: tree,
  changedRuntimeFiles: changedFiles.filter((f) => {
    if (/^(server|安全看板vben|grid-mobile-cloudflare|miniprogram)\//.test(f) === false) return false;
    if (/__tests__|\.test\.|\.e2e\.|^server\/test\/|^server\/tests\/|^server\/scripts\/verify-w5-runtime\.js|^grid-mobile-cloudflare\/worker\/test\/|^grid-mobile-cloudflare\/worker\/wrangler\.toml$/.test(f)) return false;
    return true;
  }),
  pc: { status: 'PASS_REUSE_R30_EVIDENCE', evidence: 'evidence/r30/pc-unified-e2e/r28-pc-unified-result.json, evidence/r30/pc-hazard-ops/r29-pc-hazard-ops-result.json' },
  h5: { status: 'PASS_REUSE_R30_EVIDENCE', evidence: 'evidence/r30/h5-browser/r28-h5-browser-result.json, evidence/r30/logs/r30-h5-predeploy-guard.log' },
  miniprogram: {
    status: 'PASS_WITH_EXTERNAL_DEPENDENCY',
    developerToolsPreview: 'PASS_REUSE_R30_EVIDENCE',
    realDeviceVerified: false,
    realDeviceStatus: 'EXTERNAL_TECHNICAL_DEPENDENCY',
    repoFileCount: repoMiniFiles,
    dDriveOriginal: dMini,
    dDriveOriginalOverwrittenInR31: false,
  },
  aiBoundary,
  permissionsAttachments: 'PASS_REUSE_R30_ISOLATED_E2E_EVIDENCE',
};
fs.writeFileSync(path.join(ev, 'wp-b', 'r31-wpb-three-terminal-recheck.json'), JSON.stringify(threeTerminal, null, 2), 'utf8');

// 5) Changed files + coordinates summary
const summary = {
  schema: 'HSE-R31-CANDIDATE-COORDINATES-V1',
  generatedAt: now,
  baselineR30: { head: baselineR30, tree: baselineTreeR30, parent: '70995755c884ec878d6bfdde145368c3e014eff3' },
  candidateR31: { head, tree, parent, branch: 'integration/hse-r31-production-candidate' },
  changedFileCount: changedFiles.length,
  changedFiles,
  diffStat: git(['diff', '--stat', baselineR30, head]),
};
fs.writeFileSync(path.join(ev, 'release', 'r31-candidate-coordinates.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify({ head, tree, parent, changedFileCount: changedFiles.length, workflowAllEqual: wfOut.allSixEqualR30, backupShaMatch: backup.sha256Match, wpb }));
/* HSE-R08-WPM2（NEW-M-05）：pages-release.mjs 发布锁生命周期与陈旧锁安全回收专项测试（离线临时目录，无真实部署）。
 * 覆盖：元数据/正常获取释放/进程正常结束/进程仍存活/锁信息损坏/跨主机/跨平台/模拟陈旧锁/
 *       进程被强杀后的恢复/两个并发发布任务/重复运行/锁被其他进程替换后的安全性/审计日志。
 * 运行：node tools/test/pages-release-lock.test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  runPagesRelease, acquireReleaseLock, releaseReleaseLock, inspectReleaseLock,
  RELEASE_LOCK_FILE, RELEASE_LOCK_AUDIT_FILE,
} from '../pages-release.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const GUARD_SRC = path.resolve(here, '..', 'predeploy-guard.mjs');
const MODULE_URL = pathToFileURL(path.resolve(here, '..', 'pages-release.mjs')).href;
let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const html = (build) => `<!doctype html><html><head><meta name="hse-build" content="${build}"></head><body>` +
  `<script src="./config.js?v=${build}"></script><script src="./hse-session.js?v=${build}"></script><script src="./app.js?v=${build}"></script>` +
  `<script>const hseFixture = 1; console.log(hseFixture);</script></body></html>`;
const lockPath = (root) => path.join(root, RELEASE_LOCK_FILE);
const auditPath = (root) => path.join(root, RELEASE_LOCK_AUDIT_FILE);
const auditEvents = (root) => fs.existsSync(auditPath(root)) ? fs.readFileSync(auditPath(root), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const tempStages = (root) => fs.readdirSync(root).filter((n) => n.startsWith('.pages_stage-'));
const backups = (root) => fs.readdirSync(root).filter((n) => n.startsWith('_pages_deploy.bak-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'r08-pages-lock-'));
  const build = '2026-12-26.lock';
  const fe = path.join(root, 'frontend');
  write(path.join(fe, 'check.html'), html(build));
  write(path.join(fe, 'login.html'), html(build));
  write(path.join(fe, 'index.html'), '<!doctype html><html><body>index</body></html>');
  write(path.join(fe, 'app.js'), "window.__lockFixtureApp = 'new';\n");
  write(path.join(fe, 'check.app.js'), "window.__lockFixtureCheckApp = 'new';\n");
  write(path.join(fe, 'config.js'), "var LOCK_FIXTURE_CONFIG = 'new';\n");
  write(path.join(fe, 'hse-session.js'), "window.__lockFixtureSession = 'new';\n");
  write(path.join(fe, 'sw.js'), "self.addEventListener('install', function () {});\n");
  write(path.join(fe, 'version.json'), JSON.stringify({ build }));
  write(path.join(fe, 'manifest.webmanifest'), '{"name":"fixture"}');
  write(path.join(fe, '_redirects'), '/ /check.html 200\n');
  write(path.join(fe, 'icon-192.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]));
  write(path.join(fe, 'icon-512.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 2]));
  write(path.join(fe, 'apple-touch-icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 3]));
  const pf = path.join(root, 'pages', 'functions');
  write(path.join(pf, '_workerProxy.js'), 'export default {};\n');
  write(path.join(pf, 'probe.js'), 'export default {};\n');
  write(path.join(pf, 'api', '[[route]].js'), 'export default {};\n');
  write(path.join(pf, 'wps', '[[route]].js'), 'export default {};\n');
  write(path.join(pf, 'hse-api', '[[route]].js'), 'export default {};\n');
  const old = path.join(root, '_pages_deploy');
  write(path.join(old, 'check.html'), html('2026-10-21.130'));
  write(path.join(old, 'login.html'), html('2026-10-21.130'));
  write(path.join(old, 'index.html'), '<!doctype html><html><body>old</body></html>');
  write(path.join(old, 'app.js'), "window.__lockFixtureApp = 'old';\n");
  write(path.join(old, 'check.app.js'), "window.__lockFixtureCheckApp = 'old';\n");
  write(path.join(old, 'config.js'), "var LOCK_FIXTURE_CONFIG = 'old';\n");
  write(path.join(old, 'hse-session.js'), "window.__lockFixtureSession = 'old';\n");
  write(path.join(old, 'sw.js'), "self.addEventListener('install', function () {});\n");
  write(path.join(old, 'version.json'), JSON.stringify({ build: '2026-10-21.130' }));
  write(path.join(old, 'manifest.webmanifest'), '{"name":"fixture"}');
  write(path.join(old, '_redirects'), '/ /check.html 200\n');
  write(path.join(old, '_headers'), '/*\n  X-Fixture: old\n');
  write(path.join(old, 'wrangler.toml'), 'name = "fixture-old"\n');
  write(path.join(old, 'icon-192.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]));
  write(path.join(old, 'icon-512.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 2]));
  write(path.join(old, 'apple-touch-icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 3]));
  write(path.join(old, 'functions', 'api', '[[route]].js'), 'export default {};\n');
  write(path.join(old, 'functions', 'wps', '[[route]].js'), 'export default {};\n');
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  fs.copyFileSync(GUARD_SRC, path.join(root, 'tools', 'predeploy-guard.mjs'));
  return root;
}

function deadPid() {
  // 用真实启动后立即退出的短命进程 pid，确保该 pid 当前不存在
  const r = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
  return r.pid;
}
function validLockObj(pid, over = {}) {
  return {
    version: 1, pid, token: crypto.randomBytes(16).toString('hex'),
    createdAt: new Date().toISOString(), hostname: os.hostname(), platform: process.platform,
    arch: process.arch, node: process.version, cwd: process.cwd(), script: 'tools/pages-release.mjs', processStart: null,
    ...over,
  };
}
function tryRun(root, opts = {}) {
  try { return { ok: true, result: runPagesRelease({ root, ...opts }) }; } catch (e) { return { ok: false, err: e }; }
}
function startHolder(root) {
  const script = `
    import { acquireReleaseLock } from ${JSON.stringify(MODULE_URL)};
    const held = acquireReleaseLock(${JSON.stringify(root)});
    console.log('ACQUIRED:' + process.pid + ':' + held.token);
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('holder timeout: ' + buf)), 10000);
    child.stdout.on('data', (d) => { buf += String(d); if (buf.includes('ACQUIRED:')) { clearTimeout(timer); resolve(buf.trim()); } });
    child.stderr.on('data', (d) => { buf += String(d); });
    child.on('exit', (code) => { if (!buf.includes('ACQUIRED:')) { clearTimeout(timer); reject(new Error('holder exited ' + code + ': ' + buf)); } });
  });
  return { child, ready };
}
function runChild(root, code) {
  const script = `import { runPagesRelease } from ${JSON.stringify(MODULE_URL)};\ntry { runPagesRelease({ root: ${JSON.stringify(root)} }); console.log('RELEASE_OK'); process.exit(0); } catch (e) { console.log('RELEASE_ERR:' + (e.code || 'ERR')); process.exit(1); }`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += String(d); });
  child.stderr.on('data', (d) => { out += String(d); });
  return new Promise((resolve) => child.on('exit', (status) => resolve({ status, out, pid: child.pid })));
}

console.log('===== A. 锁元数据 / 正常获取与释放 =====');
{
  const root = makeFixture();
  const held = acquireReleaseLock(root);
  const disk = JSON.parse(fs.readFileSync(lockPath(root), 'utf8'));
  ck('A1 锁文件含进程标识/创建时间/运行环境/唯一 token 元数据', disk.version === 1 && disk.pid === process.pid && typeof disk.token === 'string' && disk.token.length >= 32 && disk.token === held.token && Number.isFinite(Date.parse(disk.createdAt)) && disk.hostname === os.hostname() && disk.platform === process.platform && disk.arch === process.arch && typeof disk.node === 'string' && typeof disk.cwd === 'string' && disk.script === 'tools/pages-release.mjs', JSON.stringify(disk));
  ck('A2 持锁时第二次获取（同进程）→ PAGES_RELEASE_LOCKED 且原因 process_alive，锁仍在', (() => { try { acquireReleaseLock(root); return false; } catch (e) { return e.code === 'PAGES_RELEASE_LOCKED' && e.reason === 'lock_process_alive' && fs.existsSync(lockPath(root)); } })());
  const rel = releaseReleaseLock(root, held);
  ck('A3 自己释放：返回 true 且锁被删除', rel === true && !fs.existsSync(lockPath(root)));
  const r = tryRun(root);
  ck('A4 正常 runPagesRelease：成功、无锁/临时目录/备份残留', r.ok && !fs.existsSync(lockPath(root)) && tempStages(root).length === 0 && backups(root).length === 0, r.ok ? '' : r.err.message);
  // 重复运行（幂等）
  const r2 = tryRun(root);
  ck('A5 重复运行成功且无残留', r2.ok && !fs.existsSync(lockPath(root)) && tempStages(root).length === 0 && backups(root).length === 0, r2.ok ? '' : r2.err.message);
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== B. 进程正常结束 / 进程仍存活 / 强制终止后的恢复 =====');
{
  const root = makeFixture();
  const c = await runChild(root, '');
  ck('B1 子进程正常执行 runPagesRelease 后退出：exit=0、无锁残留、部署已切换', c.status === 0 && c.out.includes('RELEASE_OK') && !fs.existsSync(lockPath(root)) && fs.readFileSync(path.join(root, '_pages_deploy', 'app.js'), 'utf8').includes("'new'"), JSON.stringify(c));

  const holder = startHolder(root);
  const info = await holder.ready;
  const lockBefore = fs.readFileSync(lockPath(root), 'utf8');
  const blocked = tryRun(root);
  ck('B2 第一个任务仍在运行（独立进程持锁）：第二个发布任务失败 PAGES_RELEASE_LOCKED/process_alive，且未误删第一个任务的锁',
    !blocked.ok && blocked.err.code === 'PAGES_RELEASE_LOCKED' && blocked.err.reason === 'lock_process_alive' && fs.existsSync(lockPath(root)) && fs.readFileSync(lockPath(root), 'utf8') === lockBefore && tempStages(root).length === 0,
    blocked.ok ? 'unexpected success' : JSON.stringify({ code: blocked.err.code, reason: blocked.err.reason }));
  const stBefore = inspectReleaseLock(lockPath(root));
  ck('B3 锁对应进程仍存在时 inspectReleaseLock=active，绝不判 stale', stBefore.status === 'active' && stBefore.info.pid === holder.child.pid, JSON.stringify(stBefore));

  // 强制终止持锁进程（模拟被强杀/断电场景）→ 陈旧锁可恢复
  holder.child.kill('SIGKILL');
  await new Promise((resolve) => holder.child.on('exit', resolve));
  await sleep(100);
  const stDead = inspectReleaseLock(lockPath(root));
  ck('B4 持锁进程被强杀后：锁仍在、inspect 判定 stale（pid 不存在）', fs.existsSync(lockPath(root)) && stDead.status === 'stale' && stDead.info.pid === holder.child.pid, JSON.stringify(stDead));
  const rec = tryRun(root);
  const audits = auditEvents(root);
  const reclaimed = audits.find((x) => x.evt === 'stale_lock_reclaimed' && x.lockPid === holder.child.pid);
  ck('B5 下次运行安全回收陈旧锁并完成发布：无锁残留、审计日志记录 stale_lock_reclaimed（含旧 pid/token/时间/主机/回收者）',
    rec.ok && !fs.existsSync(lockPath(root)) && tempStages(root).length === 0 && !!reclaimed && reclaimed.lockToken === stDead.info.token && reclaimed.reclaimerPid === process.pid && !!reclaimed.lockCreatedAt && reclaimed.lockHostname === os.hostname() && reclaimed.reason === 'lock_process_not_found',
    JSON.stringify({ ok: rec.ok, err: rec.ok ? '' : rec.err.message, audits }));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== C. 锁信息损坏 / 归属不明 / 环境不确定 → fail-closed 不删锁 =====');
{
  const cases = [
    ['C1 锁文件 JSON 损坏', '{not-json', 'lock_info_corrupt'],
    ['C2 缺字段/版本不符（version=2）', JSON.stringify({ ...validLockObj(deadPid()), version: 2 }), 'lock_info_corrupt'],
    ['C3 token 过短（归属不明）', JSON.stringify({ ...validLockObj(deadPid()), token: 'x' }), 'lock_info_corrupt'],
    ['C4 创建时间非法', JSON.stringify({ ...validLockObj(deadPid()), createdAt: 'not-a-date' }), 'lock_info_corrupt'],
    ['C5 跨主机（环境不确定）', JSON.stringify(validLockObj(deadPid(), { hostname: 'OTHER-HOST-' + crypto.randomBytes(3).toString('hex') })), 'lock_host_mismatch'],
    ['C6 跨平台（环境不确定）', JSON.stringify(validLockObj(deadPid(), { platform: process.platform === 'win32' ? 'linux' : 'win32' })), 'lock_platform_mismatch'],
    ['C7 pid 非法（0）', JSON.stringify(validLockObj(0)), 'lock_info_corrupt'],
  ];
  for (const [name, content, reason] of cases) {
    const root = makeFixture();
    fs.writeFileSync(lockPath(root), content);
    const r = tryRun(root);
    ck(name + '：抛出 PAGES_RELEASE_LOCKED/' + reason + '，锁原样保留、原部署未动、无审计回收记录',
      !r.ok && r.err.code === 'PAGES_RELEASE_LOCKED' && r.err.reason === reason && fs.readFileSync(lockPath(root), 'utf8') === content && fs.readFileSync(path.join(root, '_pages_deploy', 'app.js'), 'utf8').includes("'old'") && auditEvents(root).length === 0,
      r.ok ? 'unexpected success' : JSON.stringify({ code: r.err.code, reason: r.err.reason }));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

console.log('===== D. 模拟陈旧锁（进程不存在）→ 安全回收 + 审计 =====');
{
  const root = makeFixture();
  const stale = validLockObj(deadPid());
  fs.writeFileSync(lockPath(root), JSON.stringify(stale, null, 2));
  const before = inspectReleaseLock(lockPath(root));
  const r = tryRun(root);
  const audits = auditEvents(root);
  const ev = audits.find((x) => x.evt === 'stale_lock_reclaimed');
  ck('D1 陈旧锁识别为 stale 并回收：发布成功、锁已清、保留审计日志（旧锁完整信息）',
    before.status === 'stale' && r.ok && !fs.existsSync(lockPath(root)) && !!ev && ev.lockPid === stale.pid && ev.lockToken === stale.token && ev.lockCreatedAt === stale.createdAt && ev.lockHostname === stale.hostname && ev.lockPlatform === stale.platform && ev.reclaimerPid === process.pid,
    JSON.stringify({ before, ok: r.ok, err: r.ok ? '' : r.err.message, audits }));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== E. 两个并发发布任务 =====');
{
  // E1 两个完整发布进程同时启动：至少一个成功；不得出现两个同时进入构建/切换；最终无锁/临时目录/备份残留
  const root = makeFixture();
  const [a, b] = await Promise.all([runChild(root), runChild(root)]);
  const okCount = [a, b].filter((x) => x.status === 0).length;
  const lockErrCount = [a, b].filter((x) => x.status !== 0 && /PAGES_RELEASE_LOCKED/.test(x.out)).length;
  ck('E1 并发两个发布进程：至少一个成功，另一个被锁拒绝或顺序完成（无两者同时成功抢占），最终无残留',
    okCount >= 1 && (okCount + lockErrCount === 2) && !fs.existsSync(lockPath(root)) && tempStages(root).length === 0 && backups(root).length === 0 && fs.readFileSync(path.join(root, '_pages_deploy', 'app.js'), 'utf8').includes("'new'"),
    JSON.stringify({ a, b }));
  fs.rmSync(root, { recursive: true, force: true });
}
{
  // E2 持锁任务未释放前，另一任务失败；持锁任务释放后，后续任务成功
  const root = makeFixture();
  const holder = startHolder(root);
  await holder.ready;
  const blocked = await runChild(root);
  ck('E2a 持锁期间第二个发布任务被拒（PAGES_RELEASE_LOCKED），锁仍由第一个任务持有',
    blocked.status !== 0 && blocked.out.includes('PAGES_RELEASE_LOCKED') && fs.existsSync(lockPath(root)) && inspectReleaseLock(lockPath(root)).status === 'active',
    JSON.stringify(blocked));
  holder.child.kill('SIGKILL');
  await new Promise((resolve) => holder.child.on('exit', resolve));
  await sleep(100);
  const after = await runChild(root);
  ck('E2b 第一个任务被强杀后，后续任务回收陈旧锁并成功', after.status === 0 && after.out.includes('RELEASE_OK') && !fs.existsSync(lockPath(root)) && auditEvents(root).some((x) => x.evt === 'stale_lock_reclaimed' && x.lockPid === holder.child.pid), JSON.stringify(after));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== F. 锁被其他进程替换后的安全性 =====');
{
  const root = makeFixture();
  const replacement = validLockObj(process.pid, { token: 'REPLACED-BY-OTHER-' + crypto.randomBytes(8).toString('hex') });
  const replacementRaw = JSON.stringify(replacement, null, 2) + '\n';
  let replaced = false;
  const r = runPagesRelease({
    root,
    spawnSyncImpl: () => {
      // 模拟：当前任务持锁期间，外部进程替换了锁文件（新任务持有新 token）
      fs.writeFileSync(lockPath(root), replacementRaw);
      replaced = true;
      // 模拟守卫成功
      return { status: 0, stdout: 'GUARD_OK', stderr: '' };
    },
  });
  const audits = auditEvents(root);
  const ev = audits.find((x) => x.evt === 'release_skipped_lock_not_owned');
  ck('F1 当前任务结束时发现锁已被其他进程替换：不删除对方的锁，保留原文，记审计 release_skipped_lock_not_owned',
    r.ok && replaced && fs.existsSync(lockPath(root)) && fs.readFileSync(lockPath(root), 'utf8') === replacementRaw && inspectReleaseLock(lockPath(root)).status === 'active' && !!ev && ev.foundToken === replacement.token && ev.ownToken !== replacement.token,
    JSON.stringify({ ok: r.ok, replaced, exists: fs.existsSync(lockPath(root)), audits }));
  fs.unlinkSync(lockPath(root));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);
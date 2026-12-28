/* HSE-R08-HIGH-ISSUES-CLOSURE-01 WP-E（NEW-H-03）Pages 原子发布保护专项测试（离线临时目录，无真实部署）。
 * 覆盖：正常构建/校验/切换；版本不一致；缺失 hse-session.js；缺失 API Function；守卫失败；
 *       构建中断；切换中断；重复执行；原部署目录完整性；新旧目录版本一致性；切换中断恢复。
 * 运行：node tools/test/pages-release.test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runPagesRelease, atomicSwitch, recoverInterruptedRelease } from '../pages-release.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const GUARD_SRC = path.resolve(here, '..', 'predeploy-guard.mjs');
let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const html = (build, appV = build) => `<!doctype html><html><head><meta name="hse-build" content="${build}"></head><body>` +
  `<script src="./config.js?v=${appV}"></script><script src="./hse-session.js?v=${appV}"></script><script src="./app.js?v=${appV}"></script>` +
  `<script>const hseFixture = 1; console.log(hseFixture);</script></body></html>`;

function makeFixture({ build = '2026-12-25.r05' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'r08-pages-release-'));
  const fe = path.join(root, 'frontend');
  write(path.join(fe, 'check.html'), html(build));
  write(path.join(fe, 'login.html'), html(build));
  write(path.join(fe, 'index.html'), '<!doctype html><html><body><script>console.log("fixture index ok");</script></body></html>');
  write(path.join(fe, 'app.js'), "window.__r08FixtureApp = 'new';\n");
  write(path.join(fe, 'check.app.js'), "window.__r08FixtureCheckApp = 'new';\n");
  write(path.join(fe, 'config.js'), "var R08_FIXTURE_CONFIG = 'new';\n");
  write(path.join(fe, 'hse-session.js'), "window.__r08FixtureSession = 'new';\n");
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
  write(path.join(old, 'login.html'), html('2026-10-21.130', '2026-10-16.104'));
  write(path.join(old, 'index.html'), '<!doctype html><html><body>old index</body></html>');
  write(path.join(old, 'app.js'), "window.__r08FixtureApp = 'old';\n");
  write(path.join(old, 'check.app.js'), "window.__r08FixtureCheckApp = 'old';\n");
  write(path.join(old, 'config.js'), "var R08_FIXTURE_CONFIG = 'old';\n");
  write(path.join(old, 'hse-session.js'), "window.__r08FixtureSession = 'old';\n");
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
function snapshot(dir) {
  const out = {};
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else out[r.replace(/\\/g, '/')] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex');
    }
  };
  walk(dir); return out;
}
const sameMap = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
const tempStages = (root) => fs.readdirSync(root).filter((n) => n.startsWith('.pages_stage-'));
const backups = (root) => fs.readdirSync(root).filter((n) => n.startsWith('_pages_deploy.bak-'));

console.log('===== A. 正常构建、校验、原子切换 =====');
{
  const root = makeFixture();
  const old = snapshot(path.join(root, '_pages_deploy'));
  const r = runPagesRelease({ root });
  const dep = path.join(root, '_pages_deploy');
  ck('A1 正常流程返回 ok，无临时目录/备份/锁残留', r.ok === true && tempStages(root).length === 0 && backups(root).length === 0 && !fs.existsSync(path.join(root, '.pages-release.lock')), JSON.stringify({ stages: tempStages(root), backups: backups(root) }));
  ck('A2 正式目录已切换为新版 app.js + hse-session.js + API Function', fs.readFileSync(path.join(dep, 'app.js'), 'utf8').includes("'new'") && fs.existsSync(path.join(dep, 'hse-session.js')) && fs.existsSync(path.join(dep, 'functions', 'hse-api', '[[route]].js')), 'deploy content mismatch');
  const depSnap = snapshot(dep);
  const feSnap = snapshot(path.join(root, 'frontend')); const fnSnap = snapshot(path.join(root, 'pages', 'functions'));
  const feMismatch = Object.keys(feSnap).filter((f) => depSnap[f] !== feSnap[f]);
  const fnMismatch = Object.keys(fnSnap).filter((f) => depSnap['functions/' + f] !== fnSnap[f]);
  ck('A3 新旧目录逐文件版本一致（frontend + pages/functions 全量）', feMismatch.length === 0 && fnMismatch.length === 0, JSON.stringify({ feMismatch, fnMismatch }));
  const checkHtml = fs.readFileSync(path.join(dep, 'check.html'), 'utf8'); const loginHtml = fs.readFileSync(path.join(dep, 'login.html'), 'utf8');
  const refs = (s) => Array.from(new Set((s.match(/\?v=([\w.-]+)/g) || []).map((x) => x.slice(3))));
  ck('A4 check.html/login.html/version.json 三方 build 一致（r05），refs 唯一一致', checkHtml.includes('content="2026-12-25.r05"') && loginHtml.includes('content="2026-12-25.r05"') && JSON.parse(fs.readFileSync(path.join(dep, 'version.json'), 'utf8')).build === '2026-12-25.r05' && refs(checkHtml).join(',') === '2026-12-25.r05' && refs(loginHtml).join(',') === '2026-12-25.r05', JSON.stringify({ crefs: refs(checkHtml), lrefs: refs(loginHtml) }));
  ck('A5 部署专属文件 wrangler.toml/_headers 从原目录保留，未被 frontend 覆盖', fs.existsSync(path.join(dep, 'wrangler.toml')) && fs.existsSync(path.join(dep, '_headers')) && fs.readFileSync(path.join(dep, '_headers'), 'utf8').includes('X-Fixture: old'));
  ck('A6 原正式目录哈希确实变化（非空操作）', !sameMap(old, depSnap));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== B. 守卫失败（版本不一致）：原目录完整保留 =====');
{
  const root = makeFixture();
  fs.writeFileSync(path.join(root, 'frontend', 'login.html'), html('2026-12-30.bad', '2026-12-25.r05'));
  const before = snapshot(path.join(root, '_pages_deploy'));
  let err = null; try { runPagesRelease({ root }); } catch (e) { err = e; }
  const after = snapshot(path.join(root, '_pages_deploy'));
  ck('B1 版本不一致：抛出 PREDEPLOY_GUARD_FAILED，失败信息含守卫输出', err && err.code === 'PREDEPLOY_GUARD_FAILED' && /版本自洽/.test(err.message), err ? err.message.slice(0, 220) : 'no error');
  ck('B2 原 _pages_deploy 逐字节完整保留（无新旧混合）', sameMap(before, after));
  ck('B3 临时目录/锁已清理、无备份产生', tempStages(root).length === 0 && backups(root).length === 0 && !fs.existsSync(path.join(root, '.pages-release.lock')));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== C. 缺失关键文件：hse-session.js / API Function =====');
{
  const root = makeFixture();
  fs.unlinkSync(path.join(root, 'frontend', 'hse-session.js'));
  const before = snapshot(path.join(root, '_pages_deploy'));
  let err = null; try { runPagesRelease({ root }); } catch (e) { err = e; }
  ck('C1 缺 hse-session.js：失败且原目录保留', !!err && (err.code === 'STAGE_INCOMPLETE' || err.code === 'PREDEPLOY_GUARD_FAILED') && sameMap(before, snapshot(path.join(root, '_pages_deploy'))) && tempStages(root).length === 0, err ? (err.code + ':' + err.message.slice(0, 80)) : 'no error');
  fs.rmSync(root, { recursive: true, force: true });
}
{
  const root = makeFixture();
  fs.unlinkSync(path.join(root, 'pages', 'functions', 'hse-api', '[[route]].js'));
  const before = snapshot(path.join(root, '_pages_deploy'));
  let err = null; try { runPagesRelease({ root }); } catch (e) { err = e; }
  ck('C2 缺 functions/hse-api/[[route]].js：失败且原目录保留', !!err && (err.code === 'STAGE_INCOMPLETE' || err.code === 'PREDEPLOY_GUARD_FAILED') && sameMap(before, snapshot(path.join(root, '_pages_deploy'))) && tempStages(root).length === 0, err ? (err.code + ':' + err.message.slice(0, 80)) : 'no error');
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== D. 构建中断：临时目录清理、原目录不动 =====');
{
  const root = makeFixture();
  const before = snapshot(path.join(root, '_pages_deploy'));
  let err = null;
  try {
    runPagesRelease({ root, copyFileImpl: (s, d) => { if (path.basename(s) === 'app.js') throw new Error('SIMULATED_COPY_INTERRUPT'); fs.copyFileSync(s, d); } });
  } catch (e) { err = e; }
  ck('D1 构建中断：错误上抛，原 _pages_deploy 完整保留，临时目录已清理', !!err && /SIMULATED_COPY_INTERRUPT/.test(err.message) && sameMap(before, snapshot(path.join(root, '_pages_deploy'))) && tempStages(root).length === 0 && backups(root).length === 0, err ? err.message : 'no error');
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== E. 切换中断 / 中断恢复 =====');
{
  const root = makeFixture();
  const oldSnap = snapshot(path.join(root, '_pages_deploy'));
  const stage = path.join(root, '.pages_stage-inject');
  fs.cpSync(path.join(root, 'frontend'), stage, { recursive: true });
  let calls = 0;
  const renameImpl = (s, d) => { calls++; if (calls === 2) throw new Error('SIMULATED_SWITCH_INTERRUPT'); fs.renameSync(s, d); };
  let err = null; try { atomicSwitch({ root, stageDir: stage, renameSync: renameImpl }); } catch (e) { err = e; }
  ck('E1 切换第二步中断：抛错 + 自动把备份恢复为原 _pages_deploy', !!err && err.movedOld === true && err.movedNew === false && err.restored === true && sameMap(oldSnap, snapshot(path.join(root, '_pages_deploy'))) && fs.existsSync(stage) && backups(root).length === 0, err ? JSON.stringify({ m: err.message, movedOld: err.movedOld, movedNew: err.movedNew, restored: err.restored, backups: backups(root) }) : 'no error');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
}
{
  // 模拟进程在 rename(old->backup) 与 rename(stage->deploy) 之间被杀：只有备份、没有正式目录
  const root = makeFixture();
  const dep = path.join(root, '_pages_deploy');
  const oldSnap = snapshot(dep);
  const b = path.join(root, '_pages_deploy.bak-interrupted');
  fs.renameSync(dep, b);
  const rec = recoverInterruptedRelease(root);
  ck('E2 进程中断后下次运行先恢复：备份回到 _pages_deploy，哈希与原目录一致，备份清理', rec.restored !== null && fs.existsSync(dep) && !fs.existsSync(b) && sameMap(oldSnap, snapshot(dep)) && backups(root).length === 0, JSON.stringify(rec));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('===== F. 重复执行（幂等） =====');
{
  const root = makeFixture();
  const r1 = runPagesRelease({ root });
  const s1 = snapshot(path.join(root, '_pages_deploy'));
  const r2 = runPagesRelease({ root });
  const s2 = snapshot(path.join(root, '_pages_deploy'));
  ck('F1 连续执行两次：均成功、部署目录逐文件一致、无残留临时目录/备份', r1.ok && r2.ok && sameMap(s1, s2) && tempStages(root).length === 0 && backups(root).length === 0);
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);
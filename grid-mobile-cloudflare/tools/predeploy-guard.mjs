/**
 * tools/predeploy-guard.mjs —— 前端发布前的强制体检（CF-WPS-33 新增）
 * ---------------------------------------------------------------------------
 * 起因：check.html 主脚本曾多出一个 `)`，整段 JS 无法解析。浏览器不弹任何错误，
 * 页面就永远停在启动页「正在验证登录状态…」，现场反馈成「卡在登录界面」，
 * 且因为脚本没执行，页面里所有自我修复逻辑（重试按钮、离线兜底）全部失效。
 *
 * 本守卫把这类问题挡在发布之前：
 *   1) 每个 HTML 的内联 <script> 必须能被解析（语法错误 → 直接 fail）
 *   2) 每个 HTML 的 hse-build 版本 必须与内部 ?v= 引用一致（防止半改漏改）
 *   3) 版本号必须在 _pages_deploy 的同名文件中同步（防止「改了没拷」）
 *   4) 引用的外部 JS（config.js / app.js）必须存在且可解析
 *   5) PWA 关键资源（manifest / sw.js）必须存在
 *
 * 用法：node tools/predeploy-guard.mjs        （发布 Pages 之前必须跑，失败禁止发布）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const ROOT = path.resolve(argValue('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const FRONTEND = path.resolve(argValue('--frontend') || path.join(ROOT, 'frontend'));
const DEPLOY = path.resolve(argValue('--deploy') || path.join(ROOT, '_pages_deploy'));
const PAGES_FUNCTIONS = path.resolve(argValue('--pages-functions') || path.join(ROOT, 'pages', 'functions'));

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? (pass++, console.log('  ✓ ' + m + (x ? ' :: ' + x : ''))) : (fail++, console.log('  ✗ ' + m + (x ? ' :: ' + x : ''))); };

// 用一个「不可能出现在正常代码里」的占位符替换掉 HTML 注释中的 <script>，
// 避免把注释里的文字误当成真实脚本块（注释里的 <script> 对浏览器无害，但会干扰提取）。
function extractInlineScripts(html) {
  const stripped = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/<\/?script/gi, 'script'));
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  const out = [];
  let m;
  while ((m = re.exec(stripped))) {
    const before = stripped.slice(0, m.index).split('\n').length;
    out.push({ code: m[1], line: before, len: m[1].length });
  }
  return out;
}

function parseCheck(code) {
  try { new Function(code); return null; } catch (e) { return e.message; }
}

const PAGES = ['check.html', 'login.html', 'index.html'].filter((f) => fs.existsSync(path.join(FRONTEND, f)));

console.log('══ 1. 内联脚本语法（语法错误 = 整个页面变砖，必须拦下）══');
for (const f of PAGES) {
  const html = fs.readFileSync(path.join(FRONTEND, f), 'utf8');
  const scripts = extractInlineScripts(html).filter((s) => s.len > 40);
  let bad = null;
  scripts.forEach((s, i) => { const e = parseCheck(s.code); if (e && !bad) bad = `#${i + 1}(行${s.line}) ${e}`; });
  ok(!bad, f + ' 内联脚本可解析', bad || scripts.length + ' 段');
}

console.log('\n══ 2. 外部 JS 语法 ══');
for (const f of ['app.js', 'config.js', 'sw.js']) {
  const p = path.join(FRONTEND, f);
  if (!fs.existsSync(p)) { ok(false, f + ' 存在'); continue; }
  const e = parseCheck(fs.readFileSync(p, 'utf8'));
  ok(!e, f + ' 可解析', e || '');
}

console.log('\n══ 3. 版本号一致性（hse-build ↔ ?v= ↔ 部署副本）══');
for (const f of PAGES) {
  const html = fs.readFileSync(path.join(FRONTEND, f), 'utf8');
  const build = (html.match(/<meta name="hse-build" content="([^"]+)"/) || [])[1] || null;
  // 只有带 hse-build 标记的主页面才做版本自洽检查（login/index 是轻量分流页，没有版本标记）
  if (!build) { console.log('  · ' + f + ' 无版本标记（轻量页，跳过）'); }
  else {
    // 注释里会写 ?v=BUILD 说明双保险机制，属文案不是真实引用，需排除
    const vs = Array.from(new Set((html.match(/\?v=([\w.-]+)/g) || []).map((s) => s.slice(3)).filter((v) => v !== 'BUILD')));
    ok(vs.length <= 1 && (!vs.length || vs[0] === build),
       f + ' 版本自洽', 'build=' + build + ' refs=' + (vs.join(',') || '-'));
  }

  const dp = path.join(DEPLOY, f);
  if (fs.existsSync(dp)) {
    const dhtml = fs.readFileSync(dp, 'utf8');
    const dbuild = (dhtml.match(/<meta name="hse-build" content="([^"]+)"/) || [])[1] || null;
    ok(dbuild === build, f + ' 部署副本版本同步', 'deploy=' + dbuild);
  } else {
    ok(false, f + ' 已同步到 _pages_deploy', 'missing');
  }
}

console.log('\n══ 4. PWA 资源齐全 ══');
for (const f of ['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
  const a = fs.existsSync(path.join(FRONTEND, f));
  const b = fs.existsSync(path.join(DEPLOY, f));
  ok(a && b, f + ' 在 frontend 与 _pages_deploy 均存在', a ? (b ? '' : '缺部署副本') : '缺源文件');
}

// CF-WPS-99：version.json（版本自愈的比对基准）必须与 check.html 的 hse-build 完全一致，
// 否则页面会把「不一致」当成本身过期 → 整页重载死循环。guard 在这里挡住漂移。
console.log('\n══ 5. version.json 与 hse-build 一致（CF-WPS-99）══');
{
  const vjPath = path.join(FRONTEND, 'version.json');
  const dvjPath = path.join(DEPLOY, 'version.json');
  const mainHtml = fs.readFileSync(path.join(FRONTEND, 'check.html'), 'utf8');
  const build = (mainHtml.match(/<meta name="hse-build" content="([^"]+)"/) || [])[1] || null;
  if (!fs.existsSync(vjPath)) {
    ok(false, 'frontend/version.json 存在', 'missing');
  } else {
    let vbuild = null;
    try { vbuild = (JSON.parse(fs.readFileSync(vjPath, 'utf8')) || {}).build || null; } catch (e) { vbuild = null; }
    ok(vbuild === build, 'frontend/version.json build = hse-build', 'vjson=' + vbuild + ' build=' + build);
  }
  if (fs.existsSync(vjPath)) {
    if (fs.existsSync(dvjPath)) {
      let dvbuild = null;
      try { dvbuild = (JSON.parse(fs.readFileSync(dvjPath, 'utf8')) || {}).build || null; } catch (e) { dvbuild = null; }
      ok(dvbuild === build, '_pages_deploy/version.json 同步', 'deploy=' + dvbuild);
    } else {
      ok(false, '_pages_deploy/version.json 已同步', 'missing');
    }
  }
}

console.log('\n══ 6. 关键文件与目录逐文件一致性（NEW-H-03）══');
{
  const mustHave = ['hse-session.js', 'app.js', 'check.app.js', 'config.js', 'sw.js', 'version.json', 'manifest.webmanifest', '_redirects'];
  for (const f of mustHave) {
    const a = path.join(FRONTEND, f); const b = path.join(DEPLOY, f);
    const aOk = fs.existsSync(a); const bOk = fs.existsSync(b);
    const same = aOk && bOk && fs.readFileSync(a).equals(fs.readFileSync(b));
    ok(aOk && bOk && same, f + ' 源码与部署副本逐字节一致', !aOk ? '缺源文件' : (!bOk ? '缺部署副本' : (same ? '' : '内容不一致')));
  }
  const requiredFn = ['_workerProxy.js', 'probe.js', path.join('api', '[[route]].js'), path.join('wps', '[[route]].js'), path.join('hse-api', '[[route]].js')];
  for (const rel of requiredFn) {
    const a = path.join(PAGES_FUNCTIONS, rel); const b = path.join(DEPLOY, 'functions', rel);
    const aOk = fs.existsSync(a); const bOk = fs.existsSync(b);
    const same = aOk && bOk && fs.readFileSync(a).equals(fs.readFileSync(b));
    ok(aOk && bOk && same, 'functions/' + rel.replace(/\\/g, '/') + ' 源码与部署副本逐字节一致', !aOk ? '缺源文件' : (!bOk ? '缺部署副本' : (same ? '' : '内容不一致')));
  }
  const walk = (dir, rel = '', out = []) => {
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r, out);
      else out.push(r);
    }
    return out;
  };
  const srcFiles = walk(FRONTEND);
  const drift = srcFiles.filter((rel) => {
    const b = path.join(DEPLOY, rel);
    return !fs.existsSync(b) || !fs.readFileSync(path.join(FRONTEND, rel)).equals(fs.readFileSync(b));
  });
  ok(drift.length === 0, 'frontend 全部文件已完整同步到部署目录', drift.length ? ('drift=' + drift.join(',')) : (srcFiles.length + ' files'));
  const fnDrift = walk(PAGES_FUNCTIONS).filter((rel) => {
    const b = path.join(DEPLOY, 'functions', rel);
    return !fs.existsSync(b) || !fs.readFileSync(path.join(PAGES_FUNCTIONS, rel)).equals(fs.readFileSync(b));
  });
  ok(fnDrift.length === 0, 'pages/functions 全部文件已完整同步到部署目录', fnDrift.length ? ('drift=' + fnDrift.join(',')) : '');
}
console.log('\n══ ' + pass + ' 通过 / ' + fail + ' 失败 ══');
if (fail) {
  console.error('\n⛔ 发布前体检未通过，禁止发布。请先修复上面 ✗ 项。');
  process.exit(1);
}
console.log('✅ 体检通过，可以发布。');

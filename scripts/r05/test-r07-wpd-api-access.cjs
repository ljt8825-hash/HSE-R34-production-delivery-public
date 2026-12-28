#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-D：PC / H5-Worker / 小程序正式 API 接入准备专项校验（静态契约 + 可选生产构建产物校验）。
 *
 * 校验内容：
 *  1. PC：Vite 插件与运行期 hooks 对 VITE_GLOB_API_URL 缺失提供安全默认 /api；生产环境模板存在且不含真实密钥。
 *  2. PC 构建产物（当 R07_WPD_DIST 或默认证据目录存在时）：_app.config.js 含 VITE_GLOB_API_URL、静态资源与
 *     index.html 引用顺序正确、_app.config.js 在入口模块前加载。
 *  3. H5：Pages Function 与 Worker 代理映射同时指向 /api/h5/auth/* 与 /api/mobile/v1/*；Worker 白名单均为 /hse-api/*；
 *     Worker 不直接转发小程序所需的 /api/wechat-auth/* 或 /api/mobile/v1/*（因此 MP API_BASE 必须指向正式后端 HTTPS 域名）。
 *  4. 小程序：仓库 utils/config.ts 的 API_BASE 常量保持既有契约值（被 P06/P05 校验锁定，不擅改、不放松既有测试）；
 *     同时记录真实微信平台/真机事项为 NOT_VERIFIED（由交付报告承载）。
 *
 * 安全边界：只读文件，不连接数据库、不访问网络、不修改任何文件（除写出证据 JSON 到 D 盘）。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const VBEN = path.join(ROOT, '安全看板vben');
const H5 = path.join(ROOT, 'grid-mobile-cloudflare');
const MP = path.join(ROOT, 'miniprogram/miniprogram');

const EVIDENCE_DIR = process.env.R07_WPD_EVIDENCE_DIR || 'D:\\hse-r07-deliverables\\evidence';
if (/^g:/i.test(path.resolve(EVIDENCE_DIR))) throw new Error('安全门禁：证据目录不得写入 G 盘');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
const RESULT_JSON = path.join(EVIDENCE_DIR, 'wpd-api-access-test-result.json');
const DIST_CANDIDATES = [
  process.env.R07_WPD_DIST,
  path.join(EVIDENCE_DIR, 'wpd-pc-dist'),
  path.join(EVIDENCE_DIR, 'r07-pc-dist'),
].filter(Boolean);

const results = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();

function check(id, name, ok, detail) {
  results.push({ id, name, pass: Boolean(ok), detail: detail === undefined ? null : detail });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${id} ${name}${ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 600)}`);
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function findDist() {
  for (const d of DIST_CANDIDATES) {
    if (fs.existsSync(path.join(d, 'index.html')) && fs.existsSync(path.join(d, '_app.config.js'))) return d;
  }
  return null;
}

function main() {
  try {
    // ---------- 1. PC 源码默认配置 ----------
    const extra = read('安全看板vben/internal/vite-config/src/plugins/extra-app-config.ts');
    const hooks = read('安全看板vben/packages/effects/hooks/src/use-app-config.ts');
    check('PC-01', 'Vite extra-app-config 在缺少 .env.production 时默认注入 VITE_GLOB_API_URL=/api',
      /const DEFAULT_GLOB_API_URL = '\/api'/.test(extra) &&
      /config\.VITE_GLOB_API_URL = DEFAULT_GLOB_API_URL/.test(extra) &&
      /JSON\.stringify\(config\)/.test(extra),
      { hasDefault: /DEFAULT_GLOB_API_URL = '\/api'/.test(extra), injectsConfig: /JSON\.stringify\(config\)/.test(extra) });
    check('PC-02', '运行期 use-app-config 对 apiURL 缺失回退 /api（避免请求根路径）',
      /String\(VITE_GLOB_API_URL \|\| ''\)\.trim\(\) \|\| '\/api'/.test(hooks),
      { snippetFound: /String\(VITE_GLOB_API_URL \|\| ''\)\.trim\(\) \|\| '\/api'/.test(hooks) });

    const tplRel = 'deploy/config/r07-pc-web-naive.env.production.example';
    const tpl = read(tplRel);
    const secretPatterns = [/JWT_SECRET\s*=/i, /DB_PASSWORD\s*=/i, /APP_SECRET\s*=/i, /sk-[A-Za-z0-9]{16,}/, /PASSWORD\s*=\s*[^\s#]{6,}/i];
    check('PC-03', '生产环境变量模板存在、包含 VITE_GLOB_API_URL=/api 与标题占位且不含真实密钥',
      /^VITE_GLOB_API_URL=\/api$/m.test(tpl) && /^VITE_APP_TITLE=.+/m.test(tpl) && !secretPatterns.some((re) => re.test(tpl)),
      { file: tplRel, hasApiUrl: /^VITE_GLOB_API_URL=\/api$/m.test(tpl), hasTitle: /^VITE_APP_TITLE=.+/m.test(tpl) });

    // ---------- 2. PC 构建产物（如存在） ----------
    const dist = findDist();
    if (!dist) {
      check('PC-04', 'PC 生产构建产物校验（未找到 dist，本次跳过构建产物断言）', false, { searched: DIST_CANDIDATES });
    } else {
      const appConfigRaw = fs.readFileSync(path.join(dist, '_app.config.js'), 'utf8');
      const m = appConfigRaw.match(/window\._VBEN_ADMIN_PRO_APP_CONF_\s*=\s*(\{[\s\S]*?\});/);
      let cfg = null;
      try { cfg = m ? JSON.parse(m[1]) : null; } catch (_) { cfg = null; }
      check('PC-04', '构建产物 _app.config.js 可解析且包含默认 VITE_GLOB_API_URL=/api（或部署期自定义 HTTPS 基址）',
        Boolean(cfg) && typeof cfg.VITE_GLOB_API_URL === 'string' && cfg.VITE_GLOB_API_URL.trim().length > 0 &&
        (cfg.VITE_GLOB_API_URL === '/api' || /^https:\/\//.test(cfg.VITE_GLOB_API_URL)),
        { dist, appConfig: cfg });

      const indexHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
      const posAppCfg = indexHtml.indexOf('_app.config.js');
      const entryTagMatch = indexHtml.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/);
      const posEntry = entryTagMatch ? indexHtml.indexOf(entryTagMatch[0]) : -1;
      check('PC-05', 'index.html 在入口模块之前加载 _app.config.js，且包含 #app 挂载点与模块脚本',
        posAppCfg !== -1 && posEntry !== -1 && posAppCfg < posEntry && indexHtml.includes('<div id="app"></div>'),
        { posAppCfg, posEntry, entrySrc: entryTagMatch ? entryTagMatch[1] : null, hasAppMount: indexHtml.includes('<div id="app"></div>') });

      const allFiles = [];
      (function walk(dir, depth) {
        if (depth > 2) return;
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) walk(full, depth + 1); else allFiles.push(path.relative(dist, full));
        }
      })(dist, 0);
      const jsCount = allFiles.filter((f) => f.endsWith('.js')).length;
      const entryRel = entryTagMatch ? entryTagMatch[1].replace(/^\//, '') : null;
      check('PC-06', '静态资源入口 JS 文件实际存在且产物资源非空',
        Boolean(entryRel) && fs.existsSync(path.join(dist, entryRel)) && jsCount >= 20 && allFiles.length >= 50,
        { entry: entryRel, jsCount, totalFiles: allFiles.length });

      const entryJs = entryRel ? fs.readFileSync(path.join(dist, entryRel), 'utf8') : '';
      const totalJsBytes = allFiles.filter((f) => f.endsWith('.js')).reduce((sum, f) => sum + fs.statSync(path.join(dist, f)).size, 0);
      check('PC-07', '入口 bundle 与分包代码已完整产出，且产物未残留 %VITE_GLOB_API_URL% 占位',
        entryJs.length > 1000 && totalJsBytes > 1024 * 1024 && !appConfigRaw.includes('%VITE_GLOB_API_URL%') && !indexHtml.includes('%VITE_GLOB_API_URL%'),
        { entryJsBytes: entryJs.length, totalJsBytes, mode: 'SPA 路由模式由 VITE_ROUTER_HISTORY 决定；Nginx 需 try_files 回退 index.html（见 WP-E 模板）' });
    }

    // ---------- 3. H5 Pages / Worker 路径与白名单 ----------
    const pagesFn = read('grid-mobile-cloudflare/pages/functions/hse-api/[[route]].js');
    const workerProxy = read('grid-mobile-cloudflare/worker/hseProxy.js');
    const workerIndex = read('grid-mobile-cloudflare/worker/index.js');
    check('H5-01', 'Pages Function 将 /auth/* 映射 /api/h5/auth/*、业务路径映射 /api/mobile/v1/*',
      pagesFn.includes('/api/h5/auth/') && pagesFn.includes('/api/mobile/v1/') &&
      /\/auth\/login/.test(pagesFn) && /\/patrol\/records/.test(pagesFn),
      { hasH5Auth: pagesFn.includes('/api/h5/auth/'), hasMobileV1: pagesFn.includes('/api/mobile/v1/') });
    const whitelistBlock = (workerProxy.match(/WORKER_PROXY_ALLOWED_ROUTES\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/) || [])[1] || '';
    const whitelistEntries = [...whitelistBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const whitelistRoutes = whitelistEntries
      .map((line) => line.match(/^(?:GET|POST|PUT|DELETE|PATCH)\s+(\/hse-api\/[^\s]+)\s+->\s+(\/api\/\S+)$/))
      .filter(Boolean);
    const requiredRoutes = ['/hse-api/me', '/hse-api/summary', '/hse-api/auth/login', '/hse-api/auth/logout', '/hse-api/patrol/records', '/hse-api/training/activities'];
    check('H5-02', 'Worker /hse-api 白名单 >=14 条且覆盖 me/summary/auth/patrol/training/attachments，入站全部限定 /hse-api 前缀',
      whitelistEntries.length >= 14 && whitelistRoutes.length === whitelistEntries.length &&
      requiredRoutes.every((r) => whitelistRoutes.some((m) => m[1] === r)) &&
      whitelistEntries.some((e) => e.includes('/attachments/')),
      { count: whitelistEntries.length, routes: whitelistEntries });
    check('H5-03', 'Pages Function 与 Worker 均对齐直连开关语义（显式 HSE_PROXY_ENABLED=true 才启用）与 H5 渠道登录路径',
      pagesFn.includes("=== 'true'") && /HSE_PROXY_ENABLED/.test(pagesFn) && /HSE_PROXY_ENABLED/.test(workerProxy) &&
      pagesFn.includes('/api/h5/auth/') && workerProxy.includes('/api/h5/auth/'),
      { pagesHasExplicitFlag: /HSE_PROXY_ENABLED/.test(pagesFn), workerHasFlag: /HSE_PROXY_ENABLED/.test(workerProxy) });

    // ---------- 4. 小程序 API_BASE / Worker 不转发 / 契约锁定 ----------
    const mpConfig = read('miniprogram/miniprogram/utils/config.ts');
    check('MP-01', '仓库小程序 utils/config.ts API_BASE 保持既有契约值 https://njbkxxhpt.cn（既有测试扫描锁定，未擅改）',
      /API_BASE = 'https:\/\/njbkxxhpt\.cn'/.test(mpConfig),
      { note: 'P06/P05 测试用 assertInc 扫描 miniprogram/api-matrix.json 与 config.ts 原值；任何变更须同步业务域名与测试期望审批，不在本轮擅改' });
    const workerHasMpRoutes = /wechat-auth/.test(workerIndex) || /mobile\/v1/.test(workerIndex);
    check('MP-02', 'Worker 不直接转发 /api/wechat-auth/* 或 /api/mobile/v1/*（hseProxy 仅接管 /hse-api/* 路径）',
      !workerHasMpRoutes && /handleHseProxy|hseProxy/.test(workerIndex) && /isHseProxyPath/.test(workerIndex),
      { workerContainsWechatAuth: /wechat-auth/.test(workerIndex), workerContainsMobileV1: /mobile\/v1/.test(workerIndex) });
    const inboundKeyLines = workerProxy.split(/\r?\n/).filter((l) => /^\s*'\/[^']+'\s*:/.test(l));
    check('MP-03', 'Worker hseProxy 入站路由键全部为 /hse-api/*，不含 /api/wechat-auth 或 /api/mobile/v1 入站键',
      inboundKeyLines.length >= 8 && inboundKeyLines.every((l) => /^\s*'\/hse-api\//.test(l)) && !workerProxy.includes('/api/wechat-auth'),
      { inboundKeyCount: inboundKeyLines.length, sample: inboundKeyLines.slice(0, 3).map((s) => s.trim()) });
    check('MP-04', '小程序 API 客户端仅允许 /api/mobile/v1/* 与 /api/wechat-auth* 前缀请求（域名必须指向正式 Express HTTPS 入口）',
      (() => {
        const client = read('miniprogram/miniprogram/api/client.ts');
        return client.includes('/api/mobile/v1/') && client.includes('/api/wechat-auth');
      })(),
      { requirement: '正式域名需在微信公众平台配置 request 合法域名并 HTTPS 有效证书；真机/微信平台联调一律 NOT_VERIFIED' });

    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;
    const summary = {
      ok: failed === 0,
      suite: 'test-r07-wpd-api-access',
      branch: 'fix/r07-wpd-api-access',
      passed, total: results.length, failed,
      startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - startedMs,
      distVerified: dist || null,
      results,
    };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`\nSummary: ${passed}/${results.length} passed, ok=${summary.ok}, resultJson=${RESULT_JSON}`);
    process.exitCode = summary.ok ? 0 : 1;
  } catch (err) {
    const failedSummary = {
      ok: false, suite: 'test-r07-wpd-api-access', error: String(err && err.stack ? err.stack : err),
      startedAt, durationMs: Date.now() - startedMs, results,
    };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(failedSummary, null, 2) + '\n', 'utf8');
    console.error('FATAL:', err && err.stack ? err.stack : err);
    process.exitCode = 2;
  }
}

main();

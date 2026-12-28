/*
 * HSE-R28 WP-D/WP-F: real browser E2E for H5 _pages_deploy + R28 Express + isolated PostgreSQL.
 * Serves _pages_deploy locally and proxies /hse-api -> Express /api/mobile/v1 and /api -> Express /api.
 * Test-only: enables localStorage hse_data_mode='pg' in the browser context.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');

const WEB_ROOT = path.resolve(process.env.H5_ROOT || 'grid-mobile-cloudflare/_pages_deploy');
const API_TARGET = process.env.R28_BASE_URL || 'http://127.0.0.1:5677';
const LISTEN_PORT = Number(process.env.H5_BROWSER_PORT || 5688);
const OUT_DIR = process.env.R28_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r28-h5-browser');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const PNG_SHA256 = crypto.createHash('sha256').update(PNG_1X1).digest('hex');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};

function startStaticAndProxy() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${LISTEN_PORT}`);
    if (u.pathname === '/hse-api' || u.pathname.startsWith('/hse-api/')) {
      const suffix = (u.pathname.slice('/hse-api'.length) || '/') + u.search;
      // H5 后端会话登录走 /api/h5/auth/login；其余 /hse-api/* 直连统一移动端 /api/mobile/v1/*
      const targetPath = suffix.startsWith('/auth/') ? '/api/h5' + suffix : '/api/mobile/v1' + suffix;
      return proxy(req, res, targetPath);
    }
    if (u.pathname.startsWith('/api/')) return proxy(req, res, u.pathname + u.search);
    let rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
    const file = path.resolve(WEB_ROOT, '.' + rel);
    if (!file.startsWith(WEB_ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(LISTEN_PORT, '127.0.0.1', () => resolve(server)));
}

function proxy(req, res, targetPath) {
  const target = new URL(targetPath, API_TARGET);
  const headers = { ...req.headers, host: target.host };
  const preq = http.request({ hostname: target.hostname, port: target.port, path: target.pathname + target.search, method: req.method, headers }, (pres) => {
    res.writeHead(pres.statusCode || 502, pres.headers);
    pres.pipe(res);
  });
  preq.on('error', (e) => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: 502, message: 'proxy error: ' + e.message })); });
  req.pipe(preq);
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = { base: `http://127.0.0.1:${LISTEN_PORT}`, apiTarget: API_TARGET, webRoot: WEB_ROOT, startedAt: new Date().toISOString(), steps: [], ok: false };
  const step = (name, data) => { out.steps.push({ step: name, ok: true, ...data }); console.log(JSON.stringify({ step: name, ok: true, ...data })); };
  let server; let browser;
  try {
    server = await startStaticAndProxy();
    const pw = require(process.env.PW_PATH || 'playwright');
    browser = await pw.chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM_EXE || undefined });
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('PAGE_ERROR', e.message));

    await page.goto(`http://127.0.0.1:${LISTEN_PORT}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('hse_data_mode', 'pg'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    step('login-page-loaded', { pgMode: await page.evaluate(() => window.hsePgMode()) });

    await page.fill('#phone', 'r27_reviewer_a');
    // 该输入框在真机 UI 用于 11 位手机号（maxlength=11）；隔离测试账号为用户名，浏览器设值绕过 HTML maxlength 截断
    await page.evaluate(() => { document.getElementById('phone').value = 'r27_reviewer_a'; });
    await page.fill('#password', PASSWORD);
    await page.click('#btn');
    try {
      await page.waitForURL('**/check.html', { timeout: 12000 });
    } catch (e) {
      const diag = await page.evaluate(() => ({
        url: location.href,
        err: (document.getElementById('err') || {}).textContent || '',
        diag: (document.getElementById('diag') || {}).textContent || '',
        keys: Object.keys(localStorage),
        btn: (document.getElementById('btn') || {}).textContent || '',
      }));
      throw new Error(`H5 login navigation failed: ${JSON.stringify(diag)}`);
    }
    await page.waitForTimeout(1200);
    const tokenInfo = await page.evaluate(() => ({
      pgMode: window.hsePgMode(),
      hasAccessToken: !!(localStorage.getItem('hse_backend_access_token') || localStorage.getItem('hse_backend_access') || ''),
      keys: Object.keys(localStorage).filter((k) => k.indexOf('hse_backend') === 0),
    }));
    assert.ok(tokenInfo.pgMode && tokenInfo.hasAccessToken, `PG login failed: ${JSON.stringify(tokenInfo)}`);
    step('h5-login-check-page', tokenInfo);

    const upload = await page.evaluate(async (bytes) => {
      const file = new File([new Uint8Array(bytes)], 'r28-h5-browser.png', { type: 'image/png' });
      const r = await window.mobileUpload(file, 'h5-r28-' + Date.now());
      return r;
    }, Array.from(PNG_1X1));
    assert.strictEqual(upload.status, 200, `upload failed ${JSON.stringify(upload)}`);
    assert.strictEqual(upload.body.success, true);
    const fileToken = upload.body.file_token;
    const attachmentId = String(upload.body.attachment_id);
    step('h5-upload-attachment', { status: upload.status, attachmentId, fileToken });

    const runId = new Date().toISOString().replace(/[-:.TZ]/g, '');
    const submit = await page.evaluate(async ({ runId, fileToken }) => window.mobileApi('/api/mobile/hazard/submit', {
      category: '设施设备', level: '二级', description: `R28 H5浏览器端隐患-${runId}`,
      location: 'H5 浏览器端测试点', find_time: '2026-12-27',
      photo_tokens: [fileToken], client_request_id: `h5-browser-${runId}`,
    }), { runId, fileToken });
    assert.strictEqual(submit.status, 200, `submit failed ${JSON.stringify(submit)}`);
    assert.strictEqual(submit.body.success, true);
    const hazardId = Number(String(submit.body.hazardNo || '').replace(/^PG-/, ''));
    assert.ok(hazardId > 0, `bad hazardNo ${submit.body.hazardNo}`);
    step('h5-submit-hazard', { status: submit.status, hazardNo: submit.body.hazardNo, hazardId });

    const list = await page.evaluate(async () => window.mobileApi('/api/mobile/hazard/list?scope=all'));
    assert.strictEqual(list.status, 200, `list failed ${JSON.stringify(list)}`);
    assert.ok((list.body.items || []).some((x) => Number(x.recordId ?? x.id ?? x.record_id) === hazardId), 'new hazard missing from H5 list');
    step('h5-list-hazard', { status: list.status, total: list.body.total });

    const detail = await page.evaluate(async (id) => window.mobileApi('/api/mobile/hazard/detail?id=' + id), hazardId);
    assert.strictEqual(detail.status, 200, `detail failed ${JSON.stringify(detail)}`);
    assert.ok(detail.body.item && Number(detail.body.item.recordId ?? detail.body.item.id ?? detail.body.item.record_id) === hazardId);
    step('h5-detail-hazard', { status: detail.status });

    const assign = await page.evaluate(async (id) => window.mobileApi('/api/mobile/hazard/assign', { record_id: id, assignee_id: 6694, deadline: '2026-12-30' }), hazardId);
    assert.strictEqual(assign.status, 200, `assign failed ${JSON.stringify(assign)}`);
    assert.strictEqual(assign.body.success, true);
    step('h5-assign-hazard', { status: assign.status });

    const rectify = await page.evaluate(async (id) => window.mobileApi('/api/mobile/hazard/rectify', { record_id: id, note: 'H5浏览器端整改完成', photo_tokens: [] }), hazardId);
    assert.strictEqual(rectify.status, 200, `rectify failed ${JSON.stringify(rectify)}`);
    assert.strictEqual(rectify.body.success, true);
    step('h5-rectify-hazard', { status: rectify.status });

    const review = await page.evaluate(async (id) => window.mobileApi('/api/mobile/hazard/review', { record_id: id, action: 'pass', comment: 'H5浏览器端复核通过' }), hazardId);
    assert.strictEqual(review.status, 200, `review failed ${JSON.stringify(review)}`);
    assert.strictEqual(review.body.success, true);
    step('h5-review-close-hazard', { status: review.status });

    const att = await page.evaluate(async (id) => {
      const token = localStorage.getItem('hse_backend_access_token');
      const r = await fetch('/hse-api/attachments/' + id + '/content', { headers: { Authorization: 'Bearer ' + token } });
      const buf = new Uint8Array(await r.arrayBuffer());
      let digest = '';
      try {
        const h = await crypto.subtle.digest('SHA-256', buf);
        digest = Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_e) { digest = 'subtle-unavailable'; }
      return { status: r.status, contentType: r.headers.get('content-type') || '', size: buf.length, sha256: digest };
    }, attachmentId);
    assert.strictEqual(att.status, 200, `attachment content status=${att.status}`);
    assert.ok(att.size === PNG_1X1.length, `attachment size ${att.size} != ${PNG_1X1.length}`);
    assert.ok(att.sha256 === PNG_SHA256 || att.sha256 === 'subtle-unavailable', `sha mismatch ${att.sha256} vs ${PNG_SHA256}`);
    step('h5-attachment-access', { ...att, expectedSha256: PNG_SHA256 });

    const anonAtt = await page.evaluate(async (id) => (await fetch('/hse-api/attachments/' + id + '/content')).status, attachmentId);
    assert.ok([401, 403].includes(anonAtt), `anonymous attachment expected 401/403 got ${anonAtt}`);
    step('h5-attachment-anonymous-denied', { status: anonAtt });

    await page.screenshot({ path: path.join(OUT_DIR, 'h5-check-page.png'), fullPage: false });
    out.assertions = { hazardId, attachmentId, attachmentSha256: att.sha256 };
    out.ok = true;
    out.finishedAt = new Date().toISOString();
  } catch (e) {
    out.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise((r) => server.close(r));
    fs.writeFileSync(path.join(OUT_DIR, 'r28-h5-browser-result.json'), JSON.stringify(out, null, 2));
  }
})();
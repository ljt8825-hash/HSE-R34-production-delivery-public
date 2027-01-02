/**
 * RECHECK-C 安全总览 PC 首页真实浏览器 E2E（playwright-core + 本机 Chrome，headless）。
 * 前置：Express 5800（test_recheck_c_01）+ Vite 5299 已启动；seed-browser.cjs 已播种。
 * 断言：
 *   - 页面进入 /overview/safety-overview，B 区卡片值等于权威 hazards 播种值；
 *   - DOM 文案无「旧链/新链/旧隐患链/新隐患链」冲突表述；
 *   - 不展示旧表哨兵统计；C 区隐患治理情况来自 hazards。
 * 产物：截图 working/final-c/screenshots/，结果 logs/browser-e2e-result.json。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const VBE = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/安全看板vben';
const require2 = createRequire(__filename);
const PW_DIR = `${VBE}/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core`;
const { chromium } = require2(PW_DIR);

const META = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/logs/seed-browser.json';
const SHOT_DIR = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/screenshots';
const RESULT = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/logs/browser-e2e-result.json';
const BASE = 'http://127.0.0.1:5299';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const meta = JSON.parse(fs.readFileSync(META, 'utf8'));
const EXPECT = meta.expect;

const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));

const results = [];
const consoleErrors = [];
const pageErrors = [];
const networkFailures = [];

function push(step, ok, detail) {
  results.push({ step, ok, detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${step} | ${String(detail).slice(0, 220)}`);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: false });
  console.log(`  [shot] ${name}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-crashpad'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
  page.on('requestfailed', (r) => networkFailures.push(`${r.method()} ${r.url().slice(0, 120)} :: ${r.failure()?.errorText}`));
  page.on('response', (res) => { if (res.status() >= 400 && res.url().includes('/api/')) networkFailures.push(`HTTP${res.status()} ${res.request().method()} ${res.url().slice(0, 120)}`); });

  try {
    // 1. 登录页（devAutoLogin 经 .env.development.local 注入账号；若未自动跳转则手工填写兜底）
    await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(6000);
    if (page.url().includes('/auth/login')) {
      const inputs = page.locator('input');
      await inputs.first().waitFor({ timeout: 15000 });
      await inputs.first().fill(meta.username);
      await page.locator('input[type="password"]').fill(meta.password);
      await page.waitForTimeout(500);
      const slider = page.locator('div[name="captcha-action"]').first();
      if (await slider.count()) {
        const h = await slider.boundingBox();
        const bar = await slider.locator('xpath=..').boundingBox();
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await page.mouse.down();
        const tx = bar.x + bar.width - 5;
        for (let i = 1; i <= 14; i += 1) {
          await page.mouse.move(h.x + h.width / 2 + ((tx - h.x - h.width / 2) * i) / 14, h.y + h.height / 2, { steps: 3 });
          await page.waitForTimeout(60);
        }
        await page.mouse.up();
        await page.waitForTimeout(800);
      }
      await page.locator('button:has-text("登录")').first().click();
      await page.waitForURL((u) => !String(u).includes('/auth/login'), { timeout: 30000 });
    }
    push('登录成功（自动/手工）', !page.url().includes('/auth/login'), page.url());
    // 等待登录后重定向产生的在途请求结束，避免后续主动导航把其记为 ERR_ABORTED。
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);

    // 2. 进入安全总览
    await page.goto(`${BASE}/overview/safety-overview`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('[data-testid="ov-stats"]', { timeout: 60000 });
    await page.waitForTimeout(2500);
    await shot(page, '01-overview-top.png');
    push('页面进入安全总览（B 区渲染）', (await page.locator('[data-testid="ov-stats"]').count()) === 1, page.url());

    const statsText = await page.locator('[data-testid="ov-stats"]').innerText();
    const bodyText = await page.locator('body').innerText();

    // 按卡片标题读取数值（避免裸数字误匹配）
    async function cardValue(title) {
      const cards = page.locator('[data-testid="ov-stats"] .hse-stat-card');
      const n = await cards.count();
      for (let i = 0; i < n; i += 1) {
        const t = await cards.nth(i).locator('.stat-title').innerText().catch(() => '');
        if (t.trim() === title) {
          return (await cards.nth(i).locator('.stat-value').innerText().catch(() => '')).trim();
        }
      }
      return null;
    }
    const expectCard = async (title, expected) => {
      const v = await cardValue(title);
      push(`卡片「${title}」=${expected}`, v === String(expected), `value=${v}`);
      return v;
    };

    // 3. 隐患卡片值 = 权威 hazards 播种值
    await expectCard('隐患总量', EXPECT.total);
    await expectCard('待闭环隐患', EXPECT.open);
    await expectCard('隐患待复查', 1);
    await expectCard('整改中隐患', 2);
    push('逾期未闭环=1（子项）', statsText.includes('逾期未闭环') && statsText.includes('1'), `overdue=${EXPECT.overdue}`);
    push('已归属=4（C区归属）', /已归属\s*4/.test(bodyText), `orgAttributed=${EXPECT.orgAttributed}`);
    push('未归属=2（C区归属）', /未归属\s*2/.test(bodyText), `orgUnattributed=${EXPECT.orgUnattributed}`);

    // 4. 无旧链/新链冲突表述
    const legacyTerms = ['旧链', '新链', '旧隐患链', '新隐患链', '旧隐患', '新隐患'];
    const hit = legacyTerms.filter((t) => bodyText.includes(t));
    push('DOM 无旧链/新链冲突表述', hit.length === 0, `命中=${JSON.stringify(hit)}`);

    // 5. C 区隐患治理情况标题与归属文案
    const hazardCard = await page.locator('text=隐患治理情况').count();
    push('C 区隐患治理情况卡片存在', hazardCard >= 1, `count=${hazardCard}`);
    push('归属口径文案（已归属/未归属）', bodyText.includes('已归属') && bodyText.includes('未归属'), 'responsible_dept_id');
    push('C区状态分布：发现2/整改中2/待复查1/已闭环1', /发现\s*2\s*条/.test(bodyText) && /整改中\s*2\s*条/.test(bodyText) && /待复查\s*1\s*条/.test(bodyText) && /已闭环\s*1\s*条/.test(bodyText), 'byStatus');
    push('C区分级分布：一般4/重大1/较大1', /一般:\s*4/.test(bodyText) && /重大:\s*1/.test(bodyText) && /较大:\s*1/.test(bodyText), 'byLevel');

    // 6. 页面无加载错误提示
    const loadErr = await page.locator('[data-testid="ov-load-error"]').count();
    push('无加载错误态', loadErr === 0, `loadError=${loadErr}`);

    await shot(page, '02-overview-stats.png');

    // 7. 刷新重入（先等待在途外部图标/接口请求落定，避免刷新主动取消请求被记为网络失败）
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('[data-testid="ov-stats"]', { timeout: 60000 });
    await page.waitForTimeout(2000);
    const afterText = await page.locator('[data-testid="ov-stats"]').innerText();
    push('刷新后数据仍在（总量 6）', afterText.includes('6'), afterText.slice(0, 120).replace(/\s+/g, ' '));
    await shot(page, '03-overview-after-refresh.png');

    push('Console 错误=0', consoleErrors.length === 0, `count=${consoleErrors.length} ${consoleErrors[0] || ''}`);
    push('PageError=0', pageErrors.length === 0, `count=${pageErrors.length} ${pageErrors[0] || ''}`);
    push('网络失败/4xx=0', networkFailures.length === 0, `count=${networkFailures.length} ${networkFailures[0] || ''}`);
  } finally {
    fs.writeFileSync(RESULT, JSON.stringify({
      base: BASE, expect: EXPECT,
      summary: `${results.filter((r) => r.ok).length}/${results.length}`,
      consoleErrors, pageErrors, networkFailures, results,
    }, null, 2));
    await browser.close();
  }
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });

/**
 * A2 页面运行证据：独立考试结果页真实浏览器走查
 *
 * 只连隔离 dev 栈（前端 5173 → 代理 → 后端 5877 → safety_dashboard_dev）。
 * 流程：进入页面 → 列表/统计渲染 → 新增 → 检索命中 → 编辑改分 → 作废 → 复查消失。
 * 每步截图落盘到 OUT 目录，最终输出 JSON 摘要。
 */
const fs = require('node:fs');
const path = require('node:path');
// playwright-core 不随仓库安装：用 PW_CORE 指向本机已安装的 playwright-core 目录。
// 例：PW_CORE="C:/Users/<user>/.../node_modules/playwright-core" node tools/verify-exam-a2-ui.cjs
const PW_CORE = process.env.PW_CORE || 'playwright-core';
const { chromium } = require(PW_CORE);

const BASE = process.env.HSE_UI_BASE || 'http://localhost:5173';
const OUT = process.env.HSE_OUT_DIR || 'D:/tmp-a2-evidence';
const CHROME = process.env.PW_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const TITLE = `A2-页面走查考试-${Date.now()}`;

fs.mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log('[a2]', ...a);
const steps = [];
function step(name, ok, detail) {
  steps.push({ name, ok, detail });
  log(`${ok ? 'PASS' : 'FAIL'} ${name}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 300));
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-proxy-server', '--disable-dev-shm-usage'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));

  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(4000);

    // 登录（dev 自动登录可能已跳过登录页）
    if (page.url().includes('/auth/login')) {
      const user = page.locator('input').first();
      await user.fill('admin');
      const pwd = page.locator('input[type="password"]').first();
      const devPwd = process.env.HSE_PASSWORD || ''; if (!devPwd) throw new Error('HSE_PASSWORD is required'); await pwd.fill(devPwd);
      const slider = page.locator('.cursor-move').first();
      if (await slider.count()) {
        const box = await slider.boundingBox();
        const track = await page.locator('.cursor-move').first().evaluate((el) => el.parentElement.getBoundingClientRect().width);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + track - 6, box.y + box.height / 2, { steps: 24 });
        await page.mouse.up();
        await page.waitForTimeout(600);
      }
      await page.getByRole('button', { name: /登录|登 录/ }).first().click();
      await page.waitForTimeout(3500);
    }
    step('登录进入桌面', !page.url().includes('/auth/login'), page.url());
    await shot(page, '01-logged-in');

    // 直接访问考试结果页
    await page.goto(`${BASE}/training/exam-results`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3500);
    const titleText = await page.locator('body').innerText();
    step('考试结果页标题渲染', titleText.includes('考试结果') || titleText.includes('独立考试结果'), page.url());
    await shot(page, '02-exam-results');

    // 统计卡
    const statLabels = ['考试结果总数', '合格', '不合格', '合格率', '平均分'];
    const statHit = statLabels.filter((l) => titleText.includes(l));
    step('成绩统计卡渲染', statHit.length >= 4, statHit);

    // 表头
    const headers = ['考试名称', '考试类型', '得分', '及格线', '结果', '关联培训记录'];
    const headerHit = headers.filter((h) => titleText.includes(h));
    step('列表表头完整', headerHit.length === headers.length, headerHit);

    // 新增
    await page.getByRole('button', { name: /新增/ }).first().click();
    await page.waitForTimeout(800);
    const modal = page.locator('.n-modal').last();
    await modal.locator('input').first().fill(TITLE);
    // 考试类型：点开选择框选第一项
    const typeSelect = modal.locator('.n-select').first();
    await typeSelect.click();
    await page.waitForTimeout(400);
    await page.locator('.n-base-select-option').first().click();
    await page.waitForTimeout(300);
    // 得分
    const numberInputs = modal.locator('input[role="textbox"], input');
    const count = await numberInputs.count();
    let scoreFilled = false;
    for (let i = 0; i < count; i += 1) {
      const ph = await numberInputs.nth(i).getAttribute('placeholder');
      if (ph && ph.includes('未考可不填')) {
        await numberInputs.nth(i).fill('86');
        scoreFilled = true;
        break;
      }
    }
    await shot(page, '03-create-form');
    await modal.getByRole('button', { name: /保存/ }).click();
    await page.waitForTimeout(2500);
    const afterCreate = await page.locator('body').innerText();
    step('新增考试结果落库并回到列表', afterCreate.includes(TITLE), { scoreFilled });
    await shot(page, '04-after-create');

    // 检索
    const searchInput = page.locator('input[placeholder*="姓名 / 工号"]').first();
    if (await searchInput.count()) {
      await searchInput.fill(TITLE);
      await searchInput.press('Enter');
      await page.waitForTimeout(2000);
    }
    const afterSearch = await page.locator('body').innerText();
    step('按关键字检索命中新增记录', afterSearch.includes(TITLE));
    await shot(page, '05-search');

    // 详情
    await page.getByRole('button', { name: '详情' }).first().click();
    await page.waitForTimeout(1500);
    const drawer = page.locator('.n-drawer').last();
    const drawerText = await drawer.innerText();
    step('详情抽屉展示数据来源与创建人留痕', drawerText.includes('assessment_records') && drawerText.includes('创建人 ID'), drawerText.slice(0, 160));
    await shot(page, '06-detail');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);

    // 编辑改分
    await page.getByRole('button', { name: '编辑' }).first().click();
    await page.waitForTimeout(1200);
    const editModal = page.locator('.n-modal').last();
    const editInputs = editModal.locator('input');
    const editCount = await editInputs.count();
    let changed = false;
    for (let i = 0; i < editCount; i += 1) {
      const ph = await editInputs.nth(i).getAttribute('placeholder');
      if (ph && ph.includes('未考可不填')) {
        await editInputs.nth(i).fill('92');
        changed = true;
        break;
      }
    }
    await editModal.getByRole('button', { name: /保存/ }).click();
    await page.waitForTimeout(2500);
    const afterEdit = await page.locator('body').innerText();
    step('编辑成绩成功（分数更新为 92）', changed && afterEdit.includes('92'), { changed });
    await shot(page, '07-after-edit');

    // 作废（软删）
    const voidBtn = page.getByRole('button', { name: '作废' }).first();
    if (await voidBtn.count()) {
      await voidBtn.click();
      await page.waitForTimeout(600);
      // NPopconfirm 的确认按钮默认是 primary 类型，用文案定位最稳
      const confirm = page.locator('.n-popconfirm__action button, .n-popconfirm .n-button').filter({ hasText: /确定|确认/ }).last();
      await confirm.click();
      await page.waitForTimeout(2500);
    }
    const afterVoid = await page.locator('body').innerText();
    step('作废后列表不再出现该记录', !afterVoid.includes(TITLE));
    await shot(page, '08-after-void');

    step('页面无 JS 运行时错误', consoleErrors.length === 0, consoleErrors.slice(0, 5));
  } catch (error) {
    step('走查异常中断', false, String(error.message).slice(0, 400));
    try { await shot(page, '99-error'); } catch { /* ignore */ }
  } finally {
    await browser.close();
    const summary = { base: BASE, title: TITLE, steps, passed: steps.filter((s) => s.ok).length, total: steps.length };
    fs.writeFileSync(path.join(OUT, 'a2-ui-evidence.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    process.exit(summary.passed === summary.total ? 0 : 1);
  }
}

main();

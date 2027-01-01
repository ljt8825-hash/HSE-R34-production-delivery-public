# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: hazard-business-loop.spec.ts >> BIF-02 隐患业务闭环真实浏览器 E2E >> PC 真实 UI 登录→新增→整改→提交复查→复查通过→正式关闭→详情/操作历史；390x844 基础检查
- Location: apps\web-naive\e2e\hazard-business-loop.spec.ts:404:3

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('.vxe-body--row').filter({ hasText: 'BIF02-UI-1798768622082 主闭环 消防通道被占用' }).first().locator('button').filter({ hasText: /^\s*整改\s*$/ }).first()

```

# Test source

```ts
  345 |   expect(errors, `browser pageerror detected in ${label}`).toEqual([]);
  346 | }
  347 | 
  348 | test.describe.configure({ mode: 'serial' });
  349 | 
  350 | test.describe('BIF-02 隐患业务闭环真实浏览器 E2E', () => {
  351 |   test.beforeAll(async () => {
  352 |     if (!TEST_PASSWORD) {
  353 |       throw new Error('E2E_TEST_PASSWORD is required (local synthetic template credential; do not commit real secrets)');
  354 |     }
  355 |     const healthResponse = await fetch(`${API_BASE}/api/health`);
  356 |     expect(healthResponse.status).toBe(200);
  357 |     const health: any = await healthResponse.json();
  358 |     expect(health?.data?.status).toBe('ok');
  359 | 
  360 |     const pgModulePath = resolvePgModulePath();
  361 |     if (!pgModulePath) throw new Error('pg module not found under ../server/node_modules/pg');
  362 |     const { Client } = nodeRequire(pgModulePath);
  363 |     pg = new Client({ host: DB_HOST, port: DB_PORT, database: DB_NAME, user: DB_USER });
  364 |     await pg.connect();
  365 |     const dbResult = await pg.query('SELECT current_database() AS db');
  366 |     expect(dbResult.rows[0].db).toBe(DB_NAME);
  367 |     auditBaselineId = Number(
  368 |       (await pg.query('SELECT COALESCE(MAX(id), 0)::bigint AS max_id FROM public.sys_operation_log')).rows[0]
  369 |         .max_id,
  370 |     );
  371 |     outboxBaselineId = Number(
  372 |       (await pg.query('SELECT COALESCE(MAX(id), 0)::bigint AS max_id FROM public.pg_sync_outbox')).rows[0]
  373 |         .max_id,
  374 |     );
  375 |   });
  376 | 
  377 |   test.afterAll(async () => {
  378 |     await sleep(300);
  379 |     let cleanupRecord: Record<string, unknown> = {};
  380 |     let cleanupError: unknown = null;
  381 |     try {
  382 |       cleanupRecord = await cleanupDb();
  383 |     } catch (error) {
  384 |       cleanupError = error;
  385 |       cleanupRecord = { error: String((error as Error)?.stack || error) };
  386 |     }
  387 |     writeFileSync(path.join(ARTIFACT_DIR, 'console-log.json'), JSON.stringify(consoleLogs, null, 2));
  388 |     writeFileSync(path.join(ARTIFACT_DIR, 'page-errors.json'), JSON.stringify(pageErrors, null, 2));
  389 |     writeFileSync(path.join(ARTIFACT_DIR, 'network-log.json'), JSON.stringify(networkLog, null, 2));
  390 |     writeFileSync(path.join(ARTIFACT_DIR, 'cleanup.json'), JSON.stringify(cleanupRecord, null, 2));
  391 |     writeFileSync(
  392 |       path.join(ARTIFACT_DIR, 'screenshots.json'),
  393 |       JSON.stringify({ runMark: RUN_MARK, screenshots: stepScreenshots }, null, 2),
  394 |     );
  395 |     if (pg) await pg.end().catch(() => {});
  396 |     if (cleanupError) throw new Error(`BIF-02 browser E2E cleanup failed: ${String(cleanupError)}`);
  397 |     const residual = (cleanupRecord as any).residual || {};
  398 |     const leaked = Object.entries(residual).filter(([, value]) => Number(value) > 0);
  399 |     if (leaked.length > 0) {
  400 |       throw new Error(`BIF-02 browser E2E cleanup leaked rows: ${JSON.stringify(residual)}`);
  401 |     }
  402 |   });
  403 | 
  404 |   test('PC 真实 UI 登录→新增→整改→提交复查→复查通过→正式关闭→详情/操作历史；390x844 基础检查', async ({
  405 |     browser,
  406 |   }) => {
  407 |     const adminContext: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  408 |     const hseContext: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  409 |     try {
  410 |       const adminPage = await adminContext.newPage();
  411 |       const hsePage = await hseContext.newPage();
  412 |       attachObservers(adminPage, 'admin-main');
  413 |       attachObservers(hsePage, 'hse-main');
  414 | 
  415 |       const description = `${RUN_MARK} 主闭环 消防通道被占用`;
  416 |       const rectifyText = '已清理消防通道并设置警示标识（真实浏览器操作）';
  417 | 
  418 |       // qa_admin 真实 UI 登录（滑块）并新增隐患
  419 |       await loginViaUi(adminPage, 'qa_admin', '01-admin-login-success.png');
  420 |       await gotoHazardsList(adminPage);
  421 |       const createModal = await openCreateAndFill(adminPage, description);
  422 |       await snap(adminPage, '02-create-modal-filled.png');
  423 |       const createResponsePromise = adminPage.waitForResponse(
  424 |         (res) =>
  425 |           res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/hazards',
  426 |         { timeout: 30_000 },
  427 |       );
  428 |       await createModal.locator('button').filter({ hasText: /^\s*保存\s*$/ }).first().click();
  429 |       const createResponse = await createResponsePromise;
  430 |       expect(createResponse.status()).toBe(200);
  431 |       await expect(createModal).toBeHidden({ timeout: 15_000 });
  432 |       await expect(hazardRow(adminPage, description)).toBeVisible({ timeout: 20_000 });
  433 |       await snap(adminPage, '03-created-list.png');
  434 | 
  435 |       const dbRows = await pg.query('SELECT id FROM public.hazards WHERE description = $1', [description]);
  436 |       expect(dbRows.rows.length).toBe(1);
  437 |       mainHazardId = Number(dbRows.rows[0].id);
  438 |       expect(mainHazardId).toBeGreaterThan(0);
  439 | 
  440 |       // qa_hse 真实 UI 登录：整改 + 提交复查
  441 |       await loginViaUi(hsePage, 'qa_hse', '04-hse-login-success.png');
  442 |       await gotoHazardsList(hsePage);
  443 |       const hseRow = hazardRow(hsePage, description);
  444 |       await expect(hseRow).toBeVisible({ timeout: 20_000 });
> 445 |       await hseRow.locator('button').filter({ hasText: /^\s*整改\s*$/ }).first().click();
      |                                                                                ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  446 |       const rectifyModal = hsePage.locator('.n-modal').filter({ hasText: '整改提交' }).first();
  447 |       await expect(rectifyModal).toBeVisible({ timeout: 10_000 });
  448 | 
  449 |       const correctorItem = rectifyModal.locator('.n-form-item').filter({ hasText: '整改人' }).first();
  450 |       const correctorInput = correctorItem.locator('input').first();
  451 |       await correctorInput.click();
  452 |       await correctorInput.fill('本地测试责任人乙');
  453 |       const correctorOption = hsePage
  454 |         .locator('.n-base-select-option:visible')
  455 |         .filter({ hasText: '本地测试责任人乙' })
  456 |         .first();
  457 |       await expect(correctorOption).toBeVisible({ timeout: 10_000 });
  458 |       await correctorOption.click();
  459 |       await rectifyModal.getByPlaceholder('请输入整改结果描述').fill(rectifyText);
  460 |       await snap(hsePage, '05-rectify-modal-filled.png');
  461 | 
  462 |       const rectifyResponsePromise = hsePage.waitForResponse(
  463 |         (res) =>
  464 |           res.request().method() === 'PUT' &&
  465 |           new RegExp(`^/api/hazards/${mainHazardId}/rectify$`).test(new URL(res.url()).pathname),
  466 |         { timeout: 30_000 },
  467 |       );
  468 |       await rectifyModal.locator('button').filter({ hasText: /^\s*提交\s*$/ }).first().click();
  469 |       const rectifyResponse = await rectifyResponsePromise;
  470 |       expect(rectifyResponse.status()).toBe(200);
  471 |       await expect(rectifyModal).toBeHidden({ timeout: 15_000 });
  472 |       await expect(hseRow).toContainText('整改中', { timeout: 20_000 });
  473 |       await snap(hsePage, '06-rectified-list.png');
  474 | 
  475 |       const submitReviewResponsePromise = hsePage.waitForResponse(
  476 |         (res) =>
  477 |           res.request().method() === 'PUT' &&
  478 |           new RegExp(`^/api/hazards/${mainHazardId}/submit-review$`).test(new URL(res.url()).pathname),
  479 |         { timeout: 30_000 },
  480 |       );
  481 |       await hseRow.locator('button').filter({ hasText: /^\s*提交复查\s*$/ }).first().click();
  482 |       const submitReviewResponse = await submitReviewResponsePromise;
  483 |       expect(submitReviewResponse.status()).toBe(200);
  484 |       await expect(hseRow).toContainText('待复查', { timeout: 20_000 });
  485 |       await snap(hsePage, '07-pending-review-list.png');
  486 | 
  487 |       // qa_admin 复查通过 → 正式关闭
  488 |       await gotoHazardsList(adminPage);
  489 |       const adminRow = hazardRow(adminPage, description);
  490 |       await expect(adminRow).toBeVisible({ timeout: 20_000 });
  491 |       await adminRow.locator('button').filter({ hasText: /^\s*复查通过\s*$/ }).first().click();
  492 |       const reviewPanel = adminPage.locator('.n-popconfirm__panel').filter({ hasText: '确认复查通过' }).first();
  493 |       await expect(reviewPanel).toBeVisible({ timeout: 10_000 });
  494 |       await snap(adminPage, '08-review-pass-popconfirm.png');
  495 |       const reviewResponsePromise = adminPage.waitForResponse(
  496 |         (res) =>
  497 |           res.request().method() === 'PUT' &&
  498 |           new RegExp(`^/api/hazards/${mainHazardId}/review$`).test(new URL(res.url()).pathname),
  499 |         { timeout: 30_000 },
  500 |       );
  501 |       await reviewPanel.locator('button').last().click();
  502 |       const reviewResponse = await reviewResponsePromise;
  503 |       expect(reviewResponse.status()).toBe(200);
  504 |       await expect(adminPage.getByText('复查合格，待正式关闭').first()).toBeVisible({ timeout: 15_000 });
  505 |       await expect(adminRow).toContainText('待复查', { timeout: 20_000 });
  506 | 
  507 |       await adminRow.locator('button').filter({ hasText: /^\s*正式关闭\s*$/ }).first().click();
  508 |       const closePanel = adminPage.locator('.n-popconfirm__panel').filter({ hasText: '确认正式关闭' }).first();
  509 |       await expect(closePanel).toBeVisible({ timeout: 10_000 });
  510 |       const closeResponsePromise = adminPage.waitForResponse(
  511 |         (res) =>
  512 |           res.request().method() === 'PUT' &&
  513 |           new RegExp(`^/api/hazards/${mainHazardId}/close$`).test(new URL(res.url()).pathname),
  514 |         { timeout: 30_000 },
  515 |       );
  516 |       await closePanel.locator('button').last().click();
  517 |       const closeResponse = await closeResponsePromise;
  518 |       expect(closeResponse.status()).toBe(200);
  519 |       await expect(adminPage.getByText('隐患正式关闭成功').first()).toBeVisible({ timeout: 15_000 });
  520 |       await expect(adminRow).toContainText('已关闭', { timeout: 20_000 });
  521 |       await snap(adminPage, '09-closed-list.png');
  522 | 
  523 |       // 重新进入详情：服务端权威详情 + 操作历史
  524 |       await adminRow.locator('button').filter({ hasText: /^\s*查看\s*$/ }).first().click();
  525 |       const drawer = adminPage.locator('.n-drawer').filter({ hasText: '隐患详情' }).first();
  526 |       await expect(drawer).toBeVisible({ timeout: 10_000 });
  527 |       await expect(drawer).toContainText('已关闭', { timeout: 15_000 });
  528 |       await expect(drawer).toContainText(rectifyText, { timeout: 15_000 });
  529 |       await expect(drawer).toContainText('合格', { timeout: 15_000 });
  530 |       await snap(adminPage, '10-detail-closed-info.png');
  531 | 
  532 |       await drawer.locator('.n-tabs-tab').filter({ hasText: '操作历史' }).first().click();
  533 |       await expect(drawer).toContainText('整改提交', { timeout: 15_000 });
  534 |       await expect(drawer).toContainText('提交复查', { timeout: 15_000 });
  535 |       await expect(drawer).toContainText('复查结论', { timeout: 15_000 });
  536 |       await expect(drawer).toContainText('正式关闭', { timeout: 15_000 });
  537 |       await expect(drawer).toContainText('状态流转', { timeout: 15_000 });
  538 |       await snap(adminPage, '11-detail-operation-history.png');
  539 | 
  540 |       // 数据库权威核对（闭环状态、整改/复查、履历、审计）
  541 |       const hazardDb = (
  542 |         await pg.query(
  543 |           'SELECT status, rectification, review_result, corrector_id FROM public.hazards WHERE id = $1',
  544 |           [mainHazardId],
  545 |         )
```
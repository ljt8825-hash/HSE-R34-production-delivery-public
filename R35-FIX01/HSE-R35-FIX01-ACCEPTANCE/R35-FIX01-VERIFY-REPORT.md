# R35-FIX01-VERIFY-REPORT：额外核验报告

## 1. R35 原始代码提交可读性

- 指定公开仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 查询：`gh api repos/ljt8825-hash/HSE-R34-production-delivery-public/commits/21911898b35eee8e45a079f6744ef06868f3d656`
- 结果：**HTTP 422 `No commit found for SHA: 21911898...`**，退出码 1。
- 结论：R35 私有业务代码候选**不能**从公开交付仓库读取（公开仓库只含公开快照，不含私有业务代码）；本地 origin `D:\hse-r10-r14-parallel-closure-01\repo.git` 的 `integration/hse-r35-production-readiness` 与 R35 工作树均为完整 SHA `21911898b35eee8e45a079f6744ef06868f3d656`，Tree `9db83d601455e8b51d11b642b09964d28cd06c19`。未擅自公开私有业务代码，记录为权限边界阻断。

## 2. FIX01 基线正确性

- FIX01 分支：`integration/hse-r35-fix01-acceptance`
- 第一提交：`64aff50bfe9217fd99eb3611f015769f90c932ba`，Parent = `21911898b35eee8e45a079f6744ef06868f3d656`
- 最终提交：`d58d312c6b46104921f9baed766480a907c26c94`，Tree `82666a4c55e3cedcfc3dcb2e60a51914886aaef0`，Parent `64aff50bfe9217fd99eb3611f015769f90c932ba`
- `git merge-base` 为 `21911898...`；确认基于正确 R35 完整 SHA，而非缩略 SHA、main 或 PR 分支。

## 3. 代码提交与公开交付脚本一致性

- 核对对象：R35 原始提交 `21911898...` 的 `scripts/ci/secret-scan.mjs` 与 9 个 `scripts/r35/*.sh`，对比 R35 公开包 `public-r35` 同名文件。
- 结果：**10/10 文件 SHA256 完全一致**（`fix01-baseline-consistency.json`，`allScriptsMatch=true`）。
- FIX01 最终代码提交与 FIX01 交付包脚本副本由同一工作树复制，逐文件 SHA256 在 `SHA256SUMS` 与远端回读报告中核对。

## 4. 新增测试进入执行入口验证

- `scripts/r35/run-r35-validation.sh` 已修改：第 0 步 `run_step "r35-fix01-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix01-scanner.sh"`，并仅在 `FAILED=0` 时继续后续步骤。
- 文件模式：`100755`（Git index 核验）。
- 独立执行结果：73 tests / 73 passed / 0 failed，退出码 0（`fix01-scanner-tests.log`）。
- `git diff 21911898..d58d312` 只含 3 个文件；无业务服务/路由/JWT/登录/权限/schema 变更。

## 5. 历史风险仍存在核验

- 未修改历史文件：`git diff 21911898..d58d312 -- docs/191副/_index.md grid-mobile-cloudflare/worker/test/seed-feishu-test-account.mjs grid-mobile-cloudflare/worker/test/verify-feishu-tables.mjs` 为空（`legacyFilesUnchanged=true`）。
- 修复后候选全量扫描仍命中上述文件 3 行（不复制凭据明文）；确认历史风险仍存在并已登记 `FIX01-R05`/`R06`。
- 禁止将上述含风险文件推送到公开仓库；FIX01 公开包不包含它们。

## 6. 交付核验

- FIX01 公开目录：`R35-FIX01/HSE-R35-FIX01-ACCEPTANCE/`（沿用 `ljt8825-hash/HSE-R34-production-delivery-public`，独立于 R35 目录，不覆盖 R35 原始交付）。
- 公开 upload、逐文件 SHA256 回读与远端克隆核验结果保存在本地证据 `F:/hse-r35-fix01/evidence/`，并随最终报告给出 commit/tree/parent、文件数与 ZIP SHA256。
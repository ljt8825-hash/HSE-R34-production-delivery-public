# SPRINT13FIX01-GIT-TRACEABILITY — Sprint-13-FIX01 Git 可追溯性记录

| 项 | 值 |
| --- | --- |
| 仓库 | `ljt8825-hash/HSE`（本地裸仓库 `F:\hse-sprint07\repo.git`） |
| 固定基线分支 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，first-parent `e2d4504c2b322100acfeca164844896d2ca6d13e`） |
| 候选分支 | `integration/hse-sprint13-fix01-release-candidate` |
| 候选 HEAD | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| 候选 Tree | `5c5812029ec2bd9b5cfd6be4313460eb714039c4` |
| HEAD Parent | `8cfd53aaae317137937c6b639b27dc9e9f538800`（WP-E 合并提交；first-parent 链：`8cfd53a → dc1ce39 → 2b3cc2f → 02b4d5a → d982b8a → 53933c1`） |
| 相对固定基线差异 | **15 files changed, 966 insertions(+), 259 deletions(-)**（含 4 个新增文件：WP-C 验证脚本、WP-B 补偿候选 up + rollback、无删除文件） |
| 差异补丁 | `patches/sprint13fix01-code.patch`（93,058 B，SHA256 `4c5e04ff758ba939cac36c8fb90a6fa55ae9961984f51a53c275e83b737672c8`） |
| 补丁独立复现 | 在基线 `53933c1` 的独立 detached worktree 上 `git apply --check` exit 0 → `git apply` exit 0 → `git add -A` → `git write-tree` = `5c5812029ec2bd9b5cfd6be4313460eb714039c4` = 候选 HEAD tree（**match=True**）；临时 worktree 已移除 |
| 未触碰 | `main`（本地/远端 `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` 未变）；PR #7（open / merged=false / head `a14382ea…` 未变）；`integration/hse-sprint13-production-candidate`（远端仍为 `53933c1…` 未变）；未覆盖 Sprint-08..13 历史交付 |

---

## 1. 提交图（基线之上 11 个提交）

| 序 | Commit | Parent(s) | 说明 | 来源分支 |
| --- | --- | --- | --- | --- |
| 1 | `57f633c` | `53933c1` | fix01(wp-b): 修复事件补偿失败回写 SQL 并实现并发安全领取 | `fix01/wp-b-assessment` |
| 2 | `d982b8a` | `53933c1`, `57f633c` | Merge WP-B (fix01) | 候选主线 |
| 3 | `4dce282` | `53933c1` | test(fix01/wp-c): add migration chain roundtrip/rollback verify harness | `fix01/wp-c-migration` |
| 4 | `02b4d5a` | `d982b8a`, `4dce282` | Merge WP-C (fix01) | 候选主线 |
| 5 | `0eaf9ad` | `53933c1` | fix01/wp-f-runtime: fp-self-test 库名适配 FP_DB_A/FP_DB_B 环境变量（保留 sprint13 默认值） | `fix01/wp-f-runtime` |
| 6 | `2b3cc2f` | `02b4d5a`, `0eaf9ad` | Merge WP-F (fix01) | 候选主线 |
| 7 | `d6c30cb` | `53933c1` | fix(sprint13-fix01-wpd): 收口 PC 网格台账身份 fail-closed、补齐详情 GET、培训部门读法与移动隐患写侧状态归一 | `fix01/wp-d-permissions` |
| 8 | `dc1ce39` | `2b3cc2f`, `d6c30cb` | Merge WP-D (fix01) | 候选主线 |
| 9 | `9790e56` | `53933c1` | fix01(web-naive): remove hardcoded demo password from dev auto-login and account prefill | `fix01/wp-e-pc` |
| 10 | `8cfd53a` | `dc1ce39`, `9790e56` | Merge WP-E (fix01) | 候选主线 |
| 11 | `a585862` | `8cfd53a` | chore(fix01): regenerate t3 schema compat audit after FIX01 candidates; align hazard/review contract test with canonical write status (G-4) | 候选主线（Organizer 集成修正） |

- WP-G（外部协调）为只读+文档工作线：分支 `fix01/wp-g-external` 无改动、无 commit。
- 各 WP 独立分支均在固定基线 `53933c1` 上开发，经 `--no-ff` 合并入候选分支，无相互覆盖、无冲突、无强推。
- 完整提交说明见 `patches/sprint13fix01-commit-log.txt`；逐文件增删行见 `patches/sprint13fix01-diffstat.txt` / `patches/sprint13fix01-numstat.txt`。

## 2. 相对固定基线逐文件差异（numstat）

| 文件 | + | − | 所属 |
| --- | ---: | ---: | --- |
| `deploy/tests/fix01/fix01-migration-verify.cjs`（新增） | 444 | 0 | WP-C |
| `deploy/tests/sprint13/fp-self-test.cjs` | 2 | 2 | WP-F |
| `server/__tests__/site-mgmt-write-authorization-closure.unit.test.js` | 1 | 1 | WP-D |
| `server/__tests__/sprint07-fix05-miniprogram-contract-audit.unit.test.js` | 13 | 9 | Organizer（G-4 契约测试对齐） |
| `server/controllers/siteMgmtController.js` | 4 | 0 | WP-D |
| `server/db/audit/t3-schema-compat-audit.json` | 125 | 149 | Organizer（重生成；occurrences 3410→3408，scannedSqlSourceFiles 201→203） |
| `server/routes/site-mgmt/main.js` | 1 | 0 | WP-D |
| `server/services/__tests__/assessmentEventService.unit.test.js` | 82 | 20 | WP-B |
| `server/services/assessmentEventService.js` | 107 | 61 | WP-B |
| `server/services/mobileV1OpsService.js` | 14 | 12 | WP-D |
| `server/services/siteMgmtService.js` | 92 | 2 | WP-D |
| `server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql`（新增，候选） | 51 | 0 | WP-B |
| `server/sql/pending-approval/rollback/20261230_fix01_assessment_event_compensation_rollback.sql`（新增，候选） | 24 | 0 | WP-B |
| `安全看板vben/apps/web-naive/src/bootstrap.ts` | 6 | 2 | WP-E |
| `安全看板vben/apps/web-naive/src/views/_core/authentication/login.vue` | 0 | 1 | WP-E |

## 3. 集成过程记录

1. 2026-12-30（+08:00）06:11–06:44：按 WP-B → WP-C → WP-F → WP-D → WP-E 顺序 `--no-ff` 合并，全部 exit 0（日志 `logs/organizer-merge-{b,c,f,d,e}.log`）。
2. 06:44：重生成 t3 审计 JSON（`logs/organizer-t3-audit-regen.log`，exit 0，occurrences=3408）。
3. 首轮全量 Jest（`logs/jest-full-fix01-prelim.log`）：165/166 suites 通过，1 suite 失败（3 tests：`sprint07-fix05-miniprogram-contract-audit.unit.test.js` 仍断言移动隐患复核 SQL 写 legacy 中文 `status='已闭环'`/`'待整改'`）。根因为 WP-D G-4 将写侧状态改为规范态参数绑定（`status=$2` = `closed`/`processing`），属**预期契约变更**，Organizer 将该测试的 mock 与断言同步为规范态语义（保留 action/result 兼容、权限、状态守卫全部断言），该文件重跑 16/16 PASS（exit 0）；与 t3 审计 JSON 一并提交为 `a585862`。
4. 最终全量 Jest 第一次运行（同一日志文件早期段落）遇到环境干扰：WP-E 联调时在 mainline `server/` 遗留了一个未跟踪且被 `.gitignore` 的 `.env`（含不一致的 `POSTGRES_PASSWORD`/`DB_PASSWORD`），导致 10 个加载 `app.js` 的套件在 `validateEnv` 阶段 `[PASSWORD_MISMATCH]` 退出、Jest worker 重试超限。Organizer 将该文件移出 mainline 至 `F:\hse-sprint13-fix01\tmp\org\mainline-server-env-created-by-wpe.txt`（未提交、未上传）后重跑：**166 suites / 2778 tests 全部 PASS，exit 0，75.08s**（`logs/jest-full-sprint13fix01-final.log` 最后一次运行段落）。
5. 全量 Jest 副作用：改写 `docs/AI智能分析/…/fix09-unit-evidence.json`，已 `git checkout -- docs` 还原，工作树干净。
6. 补丁生成与独立复现：见上表（`logs/organizer-patch-gen.log`、`logs/organizer-patch-verify.log`）。

## 4. 推送与远端坐标（推送完成后由上传回读记录补充）

- HSE 候选分支推送：见 `POST-UPLOAD-VERIFICATION.md` §HSE 分支回读。
- 公开证据仓库：见 `POST-UPLOAD-VERIFICATION.md`。
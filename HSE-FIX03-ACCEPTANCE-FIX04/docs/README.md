# HSE-FIX03-ACCEPTANCE-FIX04｜自动恢复数据归属证明加固

## 最终状态

- 回执状态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**
- 技术状态：**PASS_WITH_GAPS**（本轮代码、隔离 PostgreSQL 反例、异常中断恢复、E2E、全量 Jest 均通过；真实断电/重启、真实微信/飞书、生产环境未验证）
- 生产状态：**PRODUCTION_NOT_READY**
- 是否具备进入正式生产发布审批条件：**否**（存在需真实生产授权、外部联调与独立验收的 P0/P1 阻断，见 `PRODUCTION_BLOCKER_MATRIX.md`）

本轮只修复自动恢复/清理的数据归属证明与状态报告，不改变正式业务逻辑，不宣布任何 READY 状态。

## 固定基线与代码坐标

| 项 | 值 |
|---|---|
| 仓库 | `ljt8825-hash/HSE` |
| 任务书固定基线 Commit | `004cf3224c8c3a09915d2995a32c927403a3cd29`（远端 FIX03 分支实测） |
| 固定基线 Tree | `0b509dbecdd846357dcb2dabb9741be6a6e3e7db` |
| 固定基线 Parent | `a1b828e54beb7aa53d10e9c1a89dc535a9a560ca` |
| 本轮代码分支 | `integration/hse-preproduction-fix03-acceptance-fix04` |
| 远端 Commit（GitHub API 回读） | `304c544d41fdf8057723e3ab0966da65befb1cdf` |
| 远端 Parent | `004cf3224c8c3a09915d2995a32c927403a3cd29` |
| 远端 Tree | `6e037bc48f7ac8267e6ac847eace472555ce61bd` |
| 本地 Commit（Tree 与远端一致） | `6721f33caf271ed566c65e6b5d602beebcf19138`；本地 Parent 为同 Tree 的 FIX03 本地副本 `1bd42c075abca03e14d93d65ff862ef90229bfe4`，上传时显式使用任务书固定 Parent `004cf322...` |
| 文档分支 | `docs/hse-fix03-acceptance-fix04` |
| 公开证据仓库 | `ljt8825-hash/HSE-R34-production-delivery-public` |
| 公开证据目录 | `HSE-FIX03-ACCEPTANCE-FIX04/` |

远端代码树经 GitHub Git Data API 生成后与本地 `HEAD^{tree}` 比对相等（`6e037bc4...`），远端 Commit 经 `GET /commits/<branch>` 回读确认 Tree 与 Parent。

## 实际修改文件

| 文件 | 作用 |
|---|---|
| `server/scripts/lib/fix03-run-manifest.cjs` | FIX04 核心：新 schema `HSE-FIX03-ACCEPTANCE-FIX04-RUN-MANIFEST-1.2.0`，兼容 FIX02/FIX03 旧清单；`identityPairs` 精确配对；巡检/附件/login_attempts 的本轮归属证明；依赖子表独立证明与父记录 taint；FK-safe 保留；P1 锁忙状态与退出码 4；目录 fsync 能力上报 |
| `server/scripts/fix03-safety-cleanup-child.cjs` | login_attempts、pg_sync_outbox、hazard_versions、sys_operation_log 插入后 `RETURNING` 精确记录并写入 manifest；清理结果上报 `manifestDurability` |
| `server/scripts/fix03-miniprogram-release-e2e.cjs` | E2E 中显式捕获 hazard 子表、patrol Outbox、login_attempts；附件 `object_key` 使用本轮 runTag 命名空间；上报 `manifestDurability` |
| `server/scripts/fix03-interruption-recovery-tests.cjs` | 适配 FIX04 记录 kind；并发锁忙接受真实 exit 4 结果；新增 Case 4c `allTasksLockBusyNotReportedAsSuccess`；扩展到 12 个场景 |
| `server/scripts/fix03-recover-run-manifests.cjs` | CLI 退出码注释补充 `4=lock_busy_retry_required`；行为继续使用 summary.exitCode |
| `server/scripts/fix04-ownership-proof-tests.cjs` | 新增 P0 反例套件：巡检、附件、login_attempts、跨身份配对、未记录依赖行、旧 FIX03 清单兼容，共 6 个场景 |
| `server/__tests__/fix03-run-manifest-durability.unit.test.js` | 适配 `writeManifestAtomic` 返回对象；新增 identityPairs、旧 1.1.0 兼容、runTag 路径/分隔 token、锁忙 exit4、EIO 不降级等单测（该套 28 tests） |
| `server/db/audit/t3-schema-compat-audit.json` | 重新生成以匹配新增脚本/行号变化，保证 T3 静态审计测试通过 |

未修改 `main`、任何 PR、生产配置/数据库/凭据/飞书权限/生产服务、`D:\WeChatProjects` 原小程序；未新增依赖；未覆盖 FIX01/FIX02/FIX03 证据目录。

## 交付文件索引

- `docs/WP-P0-OWNERSHIP-PROOF.md` — P0-1～P0-5 修复说明
- `docs/AUTO-DELETE-PATH-AUDIT.md` — 全量自动删除路径审计表（discovery、manifest 证明、二次核验、DELETE WHERE、跨 runTag 风险）
- `docs/P0-COUNTEREXAMPLE-REPORT.md` — 四类 P0 反例 + 依赖行 + 旧清单报告
- `docs/DB-COUNTEREXAMPLE-RECORDS.md` — 数据库反例测试前后记录
- `docs/MANUAL-REVIEW-RESULTS.md` — manual_review 保留与退出码结果
- `docs/CONCURRENCY-LOCK-STATUS.md` — P1 并发锁忙状态与退出码 4 测试
- `docs/FSYNC-CAPABILITY-WINDOWS-LINUX.md` — P1 目录 fsync 能力报告
- `docs/TESTS-RAW-LOGS-EXIT-CODES.md` — 全部测试命令、原始日志、退出码、环境与未执行项
- `docs/BEFORE-AFTER.md` — 缺陷修复前后对照
- `docs/WP-D-PUBLIC-EVIDENCE.md` — 公开证据包与远端逐文件核验规则
- `docs/UNVERIFIED_ITEMS.md` — 未验证事项清单
- `docs/PRODUCTION_BLOCKER_MATRIX.md` — 生产上线阻断矩阵
- `docs/ENVIRONMENT.md`、`docs/RISKS_AND_ROLLBACK.md`、`docs/FINAL_RECEIPT.md`
- `source/before/`、`source/after/`、`source/source-code-diff.patch`、`source/commit-metadata.json`
- `evidence/`（全部 JSON 报告）、`logs/`（全部原始日志与 `.exit.txt`）
- `SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`

## 安全边界声明

本轮回执不构成生产准入。未连接生产 PostgreSQL，未执行生产迁移/写入，未部署或重启生产服务，未修改生产凭据/配置/飞书权限，未修改 `main`，未合并或更新 PR #7/#8/#9，未覆盖 D 盘原始微信小程序，未新增无必要依赖，未为通过测试删除任何安全校验或归属证明。

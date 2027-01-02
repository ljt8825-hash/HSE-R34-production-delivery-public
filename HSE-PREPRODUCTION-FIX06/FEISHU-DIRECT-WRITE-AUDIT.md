# FIX06 飞书直接写入路径审计（FEISHU-DIRECT-WRITE-AUDIT，含 WPS 外部写入）

状态：FIX06 在代码候选 worktree 重新执行静态审计（exit 0）；真实飞书租户联调 = **NOT_RUN**；生产旧 Worker 实际状态未只读核验（**EXTERNAL_APPROVAL_REQUIRED**）。

审计命令（cwd `F:\hse-preproduction-fix06\worktrees\code-fix06`）：
`node server/scripts/audit-feishu-write-paths.cjs --root . --out F:\hse-preproduction-fix06\evidence\fix06-feishu-direct-write-audit.json`

证据：`evidence/fix06-feishu-direct-write-audit.json`（重跑脚本本次退出码 0，未单独生成 exit 文件；失败时不会有该 JSON 输出）、stderr 日志 `logs/fix06-feishu-direct-write-audit.stderr`（0 字节）。
审计口径：目标架构为 `PG → pg_sync_outbox → Worker → 飞书展示副本（单向）`；任何运行时代码绕过 Outbox 直接写飞书均为风险。本审计不是关键词搜索，脚本按写操作调用模式扫描全仓 JS/MJS 并分类。

## 1. FIX06 重跑汇总

- schema：`hse.feishu-write-governance.v2`
- `direction`：`PG -> Outbox -> Worker -> Feishu display replica (one-way)`
- `allowed_production_writers`：仅 `server/services/feishuBitableClient.js`
- `finding_count = 34`：
  - `allowed_production_outbox_writer = 1`
  - `legacy_runtime_direct_writer = 1`
  - `legacy_worker_other = 3`
  - `development_tool_only = 14`
  - `test_only = 15`
  - `unclassified_runtime_count = 0`
- `legacy_runtime_entry`：`grid-mobile-cloudflare/worker/storage/feishuAdapter.js`
- `legacy_write_guard_present = true`
- `legacy_write_default_state = DISABLED_FAIL_CLOSED_UNLESS_ENV_EXPLICIT_TRUE`
- `production_ready = false`
- `cutover_blockers`：
  1. 旧 Cloudflare Worker 未授权下线/隔离前，其 `grid-mobile-cloudflare/worker/storage/feishuAdapter.js` 仍具备直接写飞书能力；
  2. 真实飞书测试应用未授权，限流/超时/权限失效联调未执行。

说明：静态扫描证明代码路径与分类；不等同生产实际调用审计。上线前需结合 Cloudflare 部署版本、Worker 环境变量、路由/访问日志做只读核验。

## 2. 逐路径审计表（文件 / 函数 / 调用链 / 风险）

| 路径 | 关键函数/位置 | 调用链 | 分类 | 风险等级 | 结论/处置 |
|---|---|---|---|---|---|
| 生产统一 Outbox 写端 | `server/services/feishuBitableClient.js` | `feishuOutboxWorker` → `outboxMappingAssembly` → `feishuSyncService`/client → 飞书 Bitable API | allowed_production_outbox_writer | 受控（低） | 唯一允许的生产飞书写入封装；真实租户联调验证限流/重试/错误分类；仅由 Worker Outbox 链路调用 |
| 旧 Worker 直写适配器 | `grid-mobile-cloudflare/worker/storage/feishuAdapter.js` | 旧 Cloudflare Worker 请求 → storage 层 `feishuAdapter` → 飞书 API 直接读写（旧 `STORAGE_BACKEND=feishu`） | legacy_runtime_direct_writer | **高（上线阻断）** | 即使有写入守卫（显式 env true 才写），旧 Worker 仍具直接写能力；切流前必须确认旧 Worker 路由下线/只读隔离/env 关闭，并经审批停用，不能只依赖代码默认值 |
| 旧 Worker 探针/脚本 | `grid-mobile-cloudflare/_feishu_probe/functions/fsprobe.js`；`grid-mobile-cloudflare/worker/_probe-accts.mjs`；`grid-mobile-cloudflare/worker/_probe-ledger.mjs` | 独立探针/脚本直接访问飞书 | legacy_worker_other（3） | 中（非业务运行时） | 不参与生产 API，但位于旧 Worker 仓库且含访问能力；确认不部署/不执行，凭据不共享到新服务 |
| 开发/运维工具 | `grid-mobile-cloudflare/worker/_scratch/fs-clean-t93.mjs`、`fs-find-sw.mjs`、`fs-probe-fields.mjs`、`fs-probe-ids.mjs`、`hazard-ai-fields.mjs`、`hazard-attach-test.mjs`、`hazard-cleanup.mjs`、`hazard-fields-extend.mjs`、`hazard-find-accounts.mjs`、`hazard-fs-repro.mjs`、`hazard-table-create.mjs`；`grid-mobile-cloudflare/worker/tools/backfill-person-bio.mjs`、`dedupe-patrol-ledger.mjs`；`scripts/verify-feishu-test-tenant.cjs` | 人工执行脚本 → 直接改飞书表/字段/数据 | development_tool_only（14） | 中（误执行/凭据泄露） | 生产环境不得执行；后续审批归档/移出生产仓库或加显式阻断，至少确保生产凭据不可用于这些脚本 |
| 测试文件 | `grid-mobile-cloudflare/worker/test/*`（15 个，含 `setup-feishu-tables.mjs`、`verify-feishu-tables.mjs`、`cfwps*-realtest/e2e` 等） | Jest/独立脚本 → 真实或模拟飞书 | test_only（15） | 低（测试资产） | 只允许隔离测试租户执行；测试凭据不得入生产 env 或证据包 |
| WPS 多维表外部写入（不在飞书扫描结果内，人工补充） | `server/routes/wps-dbsheet.js` + `server/services/wps/gridInspectionService.js`（`integrationTest()`、`cleanupTestRecords()`）；挂载 `server/app.js` `/api/wps/dbsheet`（admin/system_admin） | admin → `/api/wps/dbsheet/integration-test` 或 `/cleanup` → WPS 服务 → 向 WPS 多维表创建/删除 `WPS-INTEGRATION-TEST` 标记记录 | external_direct_write（WPS，非飞书） | **高（若配置生产 WPS 凭证）** | 首个生产候选不得配置 WPS 凭证/不得调用；FIX06 生产 env 模板 `WPS_GRID_SYNC=false` 且 WPS 凭证留空；上线前只读核验生产 env 未启用 |
| 旧 Worker 中 `worker/training.js` 等未挂载 handler | `grid-mobile-cloudflare/worker/training.js`（矩阵记录未在已提交 index.js 挂载） | 不确定，可能属未跟踪旧生产入口 | 未在写扫描命中的业务代码（需生产核实） | 中/未知 | 仓库存在未提交/未跟踪生产保全文件；必须只读盘点生产实际部署版本与源码，不能仅凭当前仓库判断旧 Worker 所有写入路径 |

> 注：上表列出审计工具命中的 34 个 finding 及人工补充的 WPS/未挂载路径。

## 3. 代码链路核对（统一入口与 Outbox 边界）

- 业务服务（如 `server/services/mobileV1OpsService.js`、`activityService.js`、`hazardService.js`、`inductionLedgerService.js`、`feishuSyncService` 等）在 PG 业务事务中写 `pg_sync_outbox`；飞书推送由 `server/workers/feishuOutboxWorker.js` 独立消费（`server/app.js` 内嵌 Worker 仅双开关 true 启动，默认关；独立 Worker 模板 FIX06 仍默认 `FEISHU_SYNC_ENABLED=false`）。
- Worker 必须显式配置 `FEISHU_SYNC_ENABLED=true`、合法 `FEISHU_SYNC_ALLOWED_TARGETS`、`FEISHU_OUTBOX_TARGET_MAP`、`FEISHU_CLIENT_MODULE`、`OUTBOX_FIELD_RESOLVER_MODULE` 等才运行；字段映射使用 `server/config/feishuSyncSchemas.js`，无内置字段名，未配置返回 `MAPPING_NOT_CONFIGURED` fail-closed。
- `server/services/feishuSyncClient.js` 仅作封装/委托，不是第二个独立生产写端。
- 旧 Worker 写入守卫存在（`r04-legacy-feishu-write-guard.unit.test.js` 等），但守卫是“显式 true 才放行”，不能证明旧生产 env 为 false；须由运维在 Cloudflare 侧只读确认。

## 4. 结论与上线前必办事项

1. 生产运行时允许的飞书写入路径**只有** Outbox Worker → `feishuBitableClient.js`；其他路径必须在生产不可达/不执行。
2. **P0 阻断**：Cloudflare 旧 Worker 下线或隔离（确认 `STORAGE_BACKEND` 不指向 feishu、写入守卫 env 非 true、旧路由不接收生产写请求）；需运维/旧 Worker 管理员配合，属外部授权项（B05）。
3. **P0 阻断**：真实飞书测试租户/测试应用/目标表副本与字段映射未授权（B07）；未完成真实限流、重试、权限失效、幂等、死信对账验证前，`FEISHU_SYNC_ENABLED` 必须保持 false，Worker 不启用。
4. 生产部署模板默认关闭 `FEISHU_SYNC_ENABLED`、`OUTBOX_IN_PROCESS_WORKER_ENABLED`、`OUTBOX_WORKER_ENABLED`、`WPS_GRID_SYNC`，WPS 凭证留空；上线前只读检查生产环境确保未被临时开启。
5. 开发工具/探针脚本不得连接生产飞书或使用生产凭据；后续单独审批做仓库归档/阻断改造（超出本轮范围）。
6. 本轮未关闭、未修改生产 Cloudflare Worker，未执行任何真实飞书写操作。

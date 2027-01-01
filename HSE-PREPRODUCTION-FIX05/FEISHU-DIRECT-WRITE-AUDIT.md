# FIX05 飞书直接写入路径审计（含 WPS 外部写入）

状态：静态代码审计完成；真实飞书租户联调 = NOT_RUN
审计工具：`server/scripts/audit-feishu-write-paths.cjs --root . --out evidence/feishu-write-audit-static.json`（exit 0）
审计口径：目标架构为 `PG → pg_sync_outbox → Worker → 飞书展示副本（单向）`；任何运行时代码绕过 Outbox 直接写飞书均为风险。

## 1. 静态审计汇总（可复查证据）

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
- `legacy_write_guard_present = true`
- `legacy_write_default_state = DISABLED_FAIL_CLOSED_UNLESS_ENV_EXPLICIT_TRUE`
- `production_ready = false`
- `cutover_blockers`：
  1. 旧 Cloudflare Worker 未授权下线/隔离前，`grid-mobile-cloudflare/worker/storage/feishuAdapter.js` 仍具备直接写飞书能力；
  2. 真实飞书测试应用未授权，限流/超时/权限失效联调未执行。

说明：静态扫描只能证明代码路径与分类，不等同于生产实际调用审计；上线前需结合 Cloudflare 部署版本、Worker 环境变量、访问日志做只读核验。

## 2. 逐路径审计表（文件 / 函数 / 调用链 / 风险）

| 路径 | 关键函数/位置 | 调用链 | 分类 | 风险等级 | 结论/处置 |
|---|---|---|---|---|---|
| 生产统一 Outbox 写端 | `server/services/feishuBitableClient.js` | Worker → `outboxMappingAssembly` → `feishuSyncService`/client → 飞书 Bitable API | allowed_production_outbox_writer | 受控（低） | 唯一允许的生产飞书写入封装；需真实租户联调验证限流/重试/错误分类，且只被 Worker 的 Outbox 链路调用 |
| 旧 Worker 直写适配器 | `grid-mobile-cloudflare/worker/storage/feishuAdapter.js` | 旧 Cloudflare Worker 请求 → storage 层 `feishuAdapter` → 飞书 API 直接读写（旧 `STORAGE_BACKEND=feishu`） | legacy_runtime_direct_writer | **高（上线阻断）** | 即便有写入守卫（默认 `DISABLED_FAIL_CLOSED_UNLESS_ENV_EXPLICIT_TRUE`，仅显式环境变量 true 才写），旧 Worker 仍具直接写能力；生产切流前必须确认旧 Worker 路由已下线/只读隔离/环境变量关闭，并经审批后停用，不能只依赖代码默认值 |
| 旧 Worker 探针/脚本 | `grid-mobile-cloudflare/_feishu_probe/functions/fsprobe.js`；`grid-mobile-cloudflare/worker/_probe-accts.mjs`；`grid-mobile-cloudflare/worker/_probe-ledger.mjs` | 独立探针/脚本直接访问飞书 | legacy_worker_other（3） | 中（非业务运行时） | 不参与生产 API，但位于旧 Worker 仓库且含访问能力；应确认不部署/不执行，凭据不共享到生产新服务 |
| 开发/运维工具 | `grid-mobile-cloudflare/worker/_scratch/fs-clean-t93.mjs`、`fs-find-sw.mjs`、`fs-probe-fields.mjs`、`fs-probe-ids.mjs`、`hazard-ai-fields.mjs`、`hazard-attach-test.mjs`、`hazard-cleanup.mjs`、`hazard-fields-extend.mjs`、`hazard-find-accounts.mjs`、`hazard-fs-repro.mjs`、`hazard-table-create.mjs`；`grid-mobile-cloudflare/worker/tools/backfill-person-bio.mjs`、`dedupe-patrol-ledger.mjs`；`scripts/verify-feishu-test-tenant.cjs` | 人工执行脚本 → 直接改飞书表/字段/数据 | development_tool_only（14） | 中（误执行/凭据泄露） | 不得在生产环境执行；建议后续归档/移出生产仓库或加显式阻断，至少确保生产凭据不可用于这些脚本 |
| 测试文件 | `grid-mobile-cloudflare/worker/test/*`（15 个，含 `setup-feishu-tables.mjs`、`verify-feishu-tables.mjs`、`cfwps*-realtest/e2e` 等） | Jest/独立脚本 → 真实或模拟飞书 | test_only（15） | 低（测试资产） | 只允许在隔离测试租户执行；不得将测试租户 token/凭据放入生产 env 或证据包 |
| WPS 多维表外部写入（不在飞书扫描结果内，人工补充） | `server/routes/wps-dbsheet.js` + `server/services/wps/gridInspectionService.js`（`integrationTest()`、`cleanupTestRecords()`）；挂载 `server/app.js:440` `/api/wps/dbsheet`（admin/system_admin） | admin → `/api/wps/dbsheet/integration-test` 或 `/cleanup` → WPS 服务 → 向 WPS 多维表创建/删除带 `WPS-INTEGRATION-TEST` 标记记录 | external_direct_write（WPS，非飞书） | **高（若配置生产 WPS 凭证）** | 首个生产候选必须不配置 WPS 凭证且不调用；路由虽需 admin，但具有真实外部写/删能力，需在上线检查清单中核验未配置 `WPS_*` 且未启用 `WPS_GRID_SYNC` |
| 旧 Worker 中 `worker/training.js` 等未挂载 handler | `grid-mobile-cloudflare/worker/training.js`（矩阵记录未在已提交 index.js 挂载） | 不确定，可能属未跟踪旧生产入口 | 未在 Feishu 写扫描命中的业务代码（需生产核实） | 中/未知 | 仓库存在未提交/未跟踪生产保全文件；必须只读盘点生产实际部署版本与源码，不能仅依据当前仓库判断旧 Worker 所有写入路径 |

> 注：上表只列出审计工具命中的 34 个 finding 及人工补充的 WPS/未挂载路径；未用关键词 grep 冒充审计完成，审计脚本覆盖写操作调用模式并给出分类计数。

## 3. 代码链路核对（统一入口与 Outbox 边界）

- 业务服务（如 `mobileV1OpsService.js`、`activityService.js`、`hazardService.js`、`inductionLedgerService.js`、`feishuSyncService` 等）在 PG 业务事务中写 `pg_sync_outbox`；飞书推送由 `server/workers/feishuOutboxWorker.js` 独立消费。
- Worker 必须显式配置 `FEISHU_SYNC_ENABLED=true`、合法 `FEISHU_SYNC_ALLOWED_TARGETS`、`FEISHU_OUTBOX_TARGET_MAP`、`FEISHU_CLIENT_MODULE`、`OUTBOX_FIELD_RESOLVER_MODULE` 等才运行；字段映射使用 `server/config/feishuSyncSchemas.js`，无内置字段名，未配置返回 `MAPPING_NOT_CONFIGURED` fail-closed。
- `server/services/feishuSyncClient.js` 仅作封装/委托，不是第二个独立生产写端（其测试归入 `test_only`/client 契约测试）。
- 旧 Worker 的写入守卫已验证存在（`r04-legacy-feishu-write-guard.unit.test.js` 等），但守卫是“显式 true 才放行”，并不能证明旧生产环境变量为 false；必须由运维在 Cloudflare 侧只读确认。

## 4. 结论与上线前必办事项

1. 生产运行时允许的飞书写入路径**只有** Outbox Worker → `feishuBitableClient.js`；其他所有路径必须在生产不可达/不执行。
2. **阻断项**：Cloudflare 旧 Worker 下线或隔离（至少确认 `STORAGE_BACKEND` 不指向 feishu、所有写入守卫环境变量非 true、旧路由不接收生产写请求）；需运维/旧 Worker 管理员配合，属外部授权项。
3. **阻断项**：真实飞书测试租户/测试应用/目标表副本与字段映射（GDP-03/GBD-03 业务口径）未授权；未完成真实限流、重试、权限失效、幂等、死信对账验证前，`FEISHU_SYNC_ENABLED` 必须保持 false，Worker 不启用。
4. 生产部署模板已默认关闭 `FEISHU_SYNC_ENABLED`、`OUTBOX_IN_PROCESS_WORKER_ENABLED`、`OUTBOX_WORKER_ENABLED`、`WPS_GRID_SYNC`，且 WPS 凭证留空；上线前只读检查生产环境确保未被临时开启。
5. 开发工具/探针脚本不得连接生产飞书或使用生产凭据；建议后续单独审批做仓库归档/阻断改造（超出本轮范围）。

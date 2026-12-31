# 真实飞书 API 验证方案（HSE-RELEASE-GATE-01 / 任务 B）

- 审查基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 当前验证状态：**真实飞书 API `NOT_RUN` / `EXTERNAL_BLOCKED`**；仅有本机 Mock 客户端与隔离 PostgreSQL 的 Worker 验证，**没有真实 API PASS**。
- 本轮动作：只读代码审查与方案设计；未读取/上传生产密钥、未调用真实飞书接口、未修改 `server/` 代码与生产配置。

## 1. 结论先行

1. 代码侧已具备真实飞书 Bitable 客户端与完整 Outbox 同步链设计：token 缓存/刷新、超时、429/5xx/408 重试、4xx 不重试、白名单与 test/prod 互斥、Search-Before-Create、`external_record_map` 幂等、租约/`SKIP LOCKED`、重试与死信审计、只读对账。
2. **真实飞书开放平台的连通性、权限、字段类型/选项映射、限流、Token 失效、网络超时与真实写入幂等均尚未验证**；不能用 Mock 结果代替真实 API 验收，也不能把 `scripts/verify-feishu-test-tenant.cjs` 的只读预检当作完整同步 PASS。
3. 建议验证隔离在**独立测试应用 + 独立测试 Bitable Base/表 + 合成数据 + 独立 `test_*` PostgreSQL 库**完成；所有生产凭据不得进入测试环境或公开证据仓库。
4. **生产首发策略建议：**在真实 API 验证完成前保持 `FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED` 关闭；PostgreSQL 作为唯一业务权威正常写入，飞书异步副本暂不更新。若业务要求首发即同步飞书，则真实 API 验证升级为**发布阻断项**，未授权/未通过前不得宣称双端同步闭环。
5. 现有部署模板/运维入口存在 3 个配套缺口：`deploy/.env.production.example` 未列 `FEISHU_CLIENT_MODULE` 与字段映射变量；`FEISHU_SYNC_ALLOWED_TARGETS` 注释格式与实际要求不一致；`check-outbox-reconciliation.cjs` 仅允许 `test_*` 库，生产开启同步后暂无生产只读对账入口。

## 2. 真实飞书应用所需权限、接口与认证方式

### 2.1 认证方式

- 接口：`POST https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal`
- 请求体：`{ app_id, app_secret }`（`server/services/feishuBitableClient.js:291-299,478-484`）
- 响应：`tenant_access_token` + `expire`（秒）；客户端按 `expire*1000 - 120000ms` 缓存（`:504-510`）
- 业务请求头：`Authorization: Bearer <tenant_access_token>`（`:596-600`）
- 应用类型：企业自建应用（需用户/管理员在飞书开放平台创建独立测试应用并授权可用范围）
- 凭据环境变量：`FEISHU_APP_ID`、`FEISHU_APP_SECRET`（`:291-292`）；**测试验证必须使用 `FEISHU_TEST_*` 专用凭据或隔离环境变量，不得复用生产应用凭据**。
- `scripts/verify-feishu-test-tenant.cjs:75-104` 已内置安全门：只有 `ALLOW_REAL_FEISHU_TEST=1` 才发请求；测试 appToken 与 `FEISHU_BITABLE_APP_TOKEN` 相同、或测试 appId 与启用中的生产 `FEISHU_APP_ID` 相同则拒绝执行。

### 2.2 接口与权限能力清单

> 飞书开放平台 scope 名称会随应用类型/版本变化；下表按**能力**列出，具体 scope 字符串须在开发者后台实际开通并由接口探针验证，不在本报告中猜测为已开通。

| 能力 | 客户端方法/路径（代码依据） | 必要权限/授权 |
| --- | --- | --- |
| 获取 tenant token | `POST /open-apis/auth/v3/tenant_access_token/internal`（`feishuBitableClient.js:479`） | 自建应用 `app_id/app_secret` 有效、应用未被停用 |
| 读取表字段结构 | `GET /open-apis/bitable/v1/apps/{appToken}/tables/{tableId}/fields`（`:820-837`） | 多维表格元数据/字段读取权限；应用需能访问该 Base 与表 |
| 搜索记录（幂等键查询） | `POST /open-apis/bitable/v1/apps/{appToken}/tables/{tableId}/records/search`，`page_size<=500`，默认 `maxPages=3`（`:702-738`） | 多维表格记录读取权限 |
| 创建记录 | `POST /open-apis/bitable/v1/apps/{appToken}/tables/{tableId}/records`（`:740-764`） | 多维表格记录创建/编辑权限 |
| 更新记录 | `PUT /open-apis/bitable/v1/apps/{appToken}/tables/{tableId}/records/{recordId}`（`:766-789`） | 多维表格记录编辑权限 |
| 批量创建（客户端备用，Worker 默认单条） | `POST .../records/batch_create`（`:791-818`） | 同上，1~500 条/次 |
| 附件上传/下载骨架（当前生产同步链未启用） | `POST /open-apis/drive/v1/medias/upload_all`；`GET /open-apis/drive/v1/medias/{fileToken}/download`（`:843-886`） | 云空间/素材上传下载权限与对应父节点权限；仅当后续启用附件同步时验证 |

**应用访问授权提醒：** 仅有 tenant token 不代表可访问任意 Bitable Base；需要把测试应用加入测试 Base 的协作者/授权范围（可编辑），或在测试租户下由该应用拥有/被授予对应 Base 与表权限。生产目标 Base 的 `appToken`/`tableId` 不应出现在测试应用可见范围内。测试应用权限应遵循最小权限：先只读验证 `listFields`/`searchRecords`，确认后再开放 record 创建/编辑；不授予通讯录、审批、消息发送等无关权限。

## 3. PostgreSQL → Outbox → Worker → 飞书完整同步链

```
业务事务（PG）
  ├─ 写业务主表（hazards / grid_inspection_records / training_activity_records / employee_induction_records）
  └─ 同事务 enqueueOutbox → public.pg_sync_outbox（status=pending，唯一约束防同聚合同版本重复）
        │
        ▼
独立 Worker 进程（server/scripts/run-outbox-worker.cjs / server/workers/outboxWorkerRuntime.js）
  ├─ 从 pg_sync_outbox 用 FOR UPDATE SKIP LOCKED 领取批次（默认 batch=5），写入 processing + locked_by + locked_at 租约（默认 lease=5min）
  ├─ 读取业务聚合行（aggregate_type → 表：patrol/activity/hazard/induction_ledger）
  ├─ targetResolver：仅从受控 targetMap 查目标 {appToken, tableId, searchField?, fieldMapping?}
  │    ├─ activity 优先 activity:<activity_kind>，回退 activity
  │    ├─ induction_ledger 依次查 induction_ledger / induction
  │    └─ 未命中/配置缺失 → 配置退避 retry_wait（不盲目写、不轻易 dead）
  ├─ assertFeishuTargetAllowed：显式 allowedTargets + test/prod 目标互斥（fail-closed）
  ├─ 字段映射：仅通过显式 schema/resolver（FEISHU_SYNC_SCHEMA_JSON / OUTBOX_FIELD_RESOLVER_MODULE /
  │   OUTBOX_FIELD_SCHEMA_MODULE）生成 fields；禁止内置/猜测生产字段名与裸字段拼装
  ├─ 幂等短路：若 external_record_map 已有 record_id 且 last_synced_sync_revision >= syncRevision、sync_hash 一致 → done（skipped_duplicate）
  ├─ 无 record_id：Search-Before-Create
  │    ├─ 用 searchField（默认“幂等键”；induction_ledger 默认“员工工号”）+ searchValue 搜索
  │    │    searchValue 默认 `PG:<biz_uuid>` 或 `PG:<aggregate_type>:<aggregate_id>`；induction 用 employee_code_snapshot
  │    ├─ 0 条 → createRecord，create fields 中显式写入 [searchField]: searchValue
  │    ├─ 1 条 → updateRecord（远端已存在则恢复/更新）
  │    ├─ >1 条 → update 第一条并把 map 标 manual_review、outbox 标 done（不重复建卡）
  │    └─ 搜索响应异常/缺 record_id → 可重试异常，不盲目 create
  ├─ 成功：短事务写 external_record_map（biz_type, pg_table, pg_id, appToken, tableId, record_id,
  │   sync_revision, sync_hash, sync_status=synced）+ outbox status=done
  └─ 失败：可重试 → retry_wait（指数退避 5s 起、上限 30min、jitter 5s，attempts 递增，最大默认 20 次）；
      不可重试或达到最大尝试 → dead + 同事务写审计；记录锁/租约丢失 → lease_lost 等待回收
        │
        ▼
飞书多维表格（只读协作副本，绝不反向写 PG）
        │
        ▼
只读对账（outboxReconciliationService / check-outbox-reconciliation.cjs）：扫描 done 缺 map、processing 滞留、重复映射、业务行缺 outbox 等；默认只读，纠错入队需显式授权
```

**架构边界：** PostgreSQL 是唯一正式业务权威源；飞书仅是异步协作副本；Worker 失败不影响 PG 业务事务；禁止 Feishu→PG 反向覆盖、禁止小程序直连 PG 或直写飞书、禁止旧 H5/旧 Worker 双写。

## 4. 限流、Token、超时、重试、幂等与对账机制（代码现状）

| 主题 | 代码机制（证据） | 真实环境仍需验证/注意 |
| --- | --- | --- |
| 真实接口限流 | 识别 HTTP 429 与飞书限流码 `99991400/99991402`，解析 `Retry-After`，标记 `rateLimit` 可重试（`feishuBitableClient.js:513-521` 及 `classifyHttpError`） | 代码无全局令牌桶/主动限速，仅请求级重试（`maxRetries=2`）+ Worker Outbox 退避；具体 QPS 配额以飞书控制台为准，需实测 429 与批量积压下的表现 |
| Token 过期/失效 | token 按 `expire-120s` 提前刷新；并发单飞；401 或错误码 `99991661/99991663`（请求层还覆盖失效码集合）清缓存重取一次后重试（`:504-510,545-563,665-674`） | 真实 token 7200s 生命周期下无法短时自然过期；需通过测试环境/受控故障注入验证失效路径，不能在报告中伪称已实测 |
| 网络超时 | 每次请求 `AbortController`，默认 `timeoutMs=15000`；超时/网络错误标记 `network` 且 `retryable=true`（`:276,430-456`） | 真实网络抖动/超时需在测试租户或受控网络条件下观测；不得在生产上人为断网 |
| 可重试错误 | 408/5xx/429、网络/超时、非预期响应体等可重试；4xx 业务/参数错误不可重试；客户端请求级 `maxRetries` 默认 2（可配置 0~10）（`:651-695`、`:315-321`） | 重试次数与退避是否满足真实飞书限流窗口需调参与观测；禁止无限重试 |
| Worker 重试/死信 | 不可重试错误首次 `dead`；可重试错误达到 `maxAttempts`（默认 20）后 `dead`；死信在事务内写审计；配置/映射缺失走 `retry_wait` 并且 attempts 不增长（`feishuOutboxWorker.js:744-769`） | 需验证真实 4xx（字段类型/权限/表不存在）是否正确不重试；真实 5xx/429 是否进入 retry_wait 而非死信 |
| 幂等 | `pg_sync_outbox` 部分唯一索引去重；`external_record_map` 持久化映射；Search-Before-Create；同一聚合 advisory lock；重复事件幂等短路（`feishuOutboxWorker.js:1021-1034,1082-1216`） | 需真实验证“远端创建成功但本地 map 未提交/进程崩溃”后重启通过搜索键找回并更新，不重复建记录 |
| 重复远端行 | 搜索返回 >1 条时仅更新第一条，标 `manual_review` 并保留 `DUPLICATE_REMOTE_ROWS` 审计，不自动删除远端记录（`:1109-1146`） | 需真实验证重复行检测与人工处置流程；不得自动删飞书数据 |
| 对账 | `outboxReconciliationService.js` 只读扫描 done 缺 map、processing 滞留/租约过期、重复映射、业务行缺 outbox；`requeueMissingOutbox` 默认返回 `BUSINESS_DECISION_REQUIRED`，需显式 allowWrites+enqueueFn（`:1-16`） | `check-outbox-reconciliation.cjs` 仅允许 `test_*` 库（`:8-16,25`）；生产开启同步前需设计生产只读对账入口（只读账号/只读事务/审批），当前缺口未关闭 |
| 租约与并发 | `FOR UPDATE SKIP LOCKED`、`locked_by/locked_at`、租约心跳、`OUTBOX_RETRY_SQL`、`advisory lock`、单实例 Worker 建议 | 真实 API 延迟 > 租约时可能发生回收重领；需用长延迟/超时场景验证租约回收与幂等；生产确保 Worker 单实例 |
| 脱敏 | 错误信息脱敏 token/app_secret/Authorization 后入库（`feishuSyncClient.js:7-25`；客户端 `scrub`） | 真实日志/证据需再次扫描确认无凭据、无个人信息 |

## 5. 独立测试表与合成测试数据设计

### 5.1 测试隔离原则

- 使用**独立测试应用**（建议名称 `HSE-Sync-Test-RG01`），不复用生产应用；若无独立测试应用/凭据，本轮只能保持 `EXTERNAL_BLOCKED`，不得用生产应用偷偷测试。
- 使用**独立测试 Bitable Base**（或测试租户下的专用 Base），不指向 `PROD_FEISHU_TARGETS` 中的任何生产 appToken/tableId（代码内生产表包括 `WX9TbTqJKa7sywsgrU4cVoKdnXb` / `BDEZbeKIyamlzvso4Yhcv601nLg` 下多张表与 `TEST_FEISHU_TABLE_IDS` 历史测试表，均不应作为本轮新同步目标；）。
- 使用独立 PostgreSQL 隔离库（例如 `test_rg_feishu_01`，仅本机 `127.0.0.1:55437` 或等价隔离实例），从 Task04 已验证模板克隆；不连接生产库。

### 5.2 测试表与字段

| 表（targetMap key） | 用途 | 最小字段（全部为合成/测试字段） |
| --- | --- | --- |
| `smoke`（或 `hazard`） | 冒烟/幂等主表 | 文本字段 `幂等键`（搜索键，唯一）、`标题`（文本）、`来源`（文本）、`记录状态`（单选或文本，若测试 void 则配置单选选项“已作废”） |
| `patrol` | 巡查记录 | `幂等键`、`标题`、`来源`、`记录状态` |
| `activity:daily_training`（回退 `activity`） | 培训活动（验证 `activity:<kind>` 优先解析） | `幂等键`、`标题`、`来源`、`记录状态` |
| `induction_ledger` | 三级教育台账（验证 `员工工号` 搜索键） | `员工工号`（文本，唯一搜索键）、`姓名显示`（仅合成代号）、`来源`、`记录状态` |

> 实际字段名/类型/选项必须显式写入测试环境 `FEISHU_SYNC_SCHEMA_JSON` 或测试专用 resolver 模块，并通过 `listFields` 读取结果核对；不得靠猜测字段名。若真实表字段类型为单选/日期/人员等，需先确认飞书写值格式（文本/选项/epochMs 等）并调整显式映射配置。字段映射采用 `feishuSyncSchemas.js` 的显式 schema（`type` 支持 text/number/datetime/datetime_ms/select/multi_select/bool/boolean，`optionMap/statusMap` 显式配置）。

### 5.3 合成数据

- 所有测试记录使用统一前缀 `RG01_TEST_<runId>_<seq>`；`runId` 取 UTC 时间戳+随机短码；`biz_uuid` 使用合成 UUID；姓名/部门等仅使用 `测试员工A` 等合成占位，不使用真实姓名、手机号、身份证号、工资、位置信息。
- 在隔离 PG 库手工插入合成业务行与对应 `pg_sync_outbox`（或通过隔离环境 API 创建），记录 `outbox.id`、`aggregate_type`、`aggregate_id`、`sync_revision`、`searchField/searchValue`，便于逐项对账。
- 测试结束清理顺序：停止 Worker → 仅在测试 Base 内按测试前缀/`幂等键` 清理测试记录（不得批量删除未知记录）→ 删除隔离库。测试 Base 中保留的合成记录必须在报告的测试清单中标注，不得混入生产表。

## 6. 真实 API 验证步骤与通过标准

> 执行前提：用户提供独立测试应用/测试 Base 与表 ID 凭据并明确授权真实网络调用；每一步输出 JSON（含时间戳、环境标识、脱敏摘要、PASS/FAIL/NOT_RUN/EXTERNAL_BLOCKED），不保存任何 token/app_secret。

| 阶段 | 操作 | 通过标准 | 当前状态 |
| --- | --- | --- | --- |
| P0 只读预检 | 设置 `ALLOW_REAL_FEISHU_TEST=1 FEISHU_TEST_APP_ID=... FEISHU_TEST_APP_SECRET=... FEISHU_TEST_APP_TOKEN=... FEISHU_TEST_TABLE_ID=...` 运行 `node server/scripts/verify-feishu-test-tenant.cjs --out ...` | `tenant_access_token` code=0；`list_fields` code=0；`list_records` code=0；输出状态为预检通过（不冒充完整同步通过） | `EXTERNAL_BLOCKED`（无测试凭据） |
| P1 Token 缓存与鉴权 | 连续两次只读请求；检查客户端日志/调用计数 | 只获取一次 token（安全窗口内命中缓存）；401/失效码路径通过受控测试或单元验证 | `NOT_RUN`（真实） |
| P2 字段结构核对 | 对 4 张测试表运行 `listFields`，比对 schema 配置的 target 字段与真实类型/选项 | 所有映射 target 字段存在且类型兼容；无缺失/多余关键字段 | `NOT_RUN` |
| P3 正常同步 | 启动隔离库 Worker（`FEISHU_SYNC_ENV=test`，allowedTargets 仅测试 `appToken:tableId`，`FEISHU_CLIENT_MODULE` 指向真实客户端模块，映射为测试 schema），插入 4 类合成 Outbox 事件 | Outbox→done；`external_record_map` 写入 synced + record_id；飞书 4 张表各出现 1 条对应记录且字段值匹配；日志脱敏无密钥 | `NOT_RUN` |
| P4 重复事件幂等 | 对同一事件重放/重复入队；对已同步事件跑 `--once` | 不新增重复飞书记录；`skipped_duplicate` 或 update 原记录；map/outbox 状态一致 | `NOT_RUN`（真实；Mock/隔离库已有证据） |
| P5 远端已有记录恢复 | 在测试表预先创建带同一 `幂等键` 记录（合成），本地无 map；运行 Worker | 通过 Search-Before-Create 找到并 update 同一 record_id；不 create 第二条 | `NOT_RUN`（真实） |
| P6 远端重复行检测 | 测试表单表人为制造 2 条同 `幂等键` 合成记录；运行 Worker | 更新第一条；map=`manual_review`、outbox=`done`；审计含 `DUPLICATE_REMOTE_ROWS`；不自动删远端 | `NOT_RUN`（真实） |
| P7 失败与重试（故障注入与真实边界分开记录） | 对真实接口制造 401/权限不足/字段不存在等 4xx（通过测试应用权限或测试表字段配置）；对 429/5xx/超时使用受控测试代理/本地故障注入（不伪造为真实接口限流）；验证客户端/Worker 分类 | 4xx 不重试并进入 dead/审计或配置退避；429/5xx/超时可重试进入 retry_wait 并退避；不无限重试 | `NOT_RUN`（真实/受控注入均未执行） |
| P8 Token 失效/超时（真实） | 若测试应用支持，使用最小权限/可撤销配置或受控代理返回 401/失效码/超时 | 清缓存重取 token 一次并成功重试；超时被 AbortController 中断并进入可重试；不泄露 token | `NOT_RUN`（真实；token 自然过期 7200s 不宜等待） |
| P9 Worker 崩溃/重启恢复（真实远端） | 隔离库+真实测试表，在领取后/远端创建后强制终止 Worker（`SIGKILL`），重启新 Worker | 租约过期回收；remote 搜索键找回，不重复建卡；最终 done；健康检查恢复 healthy | `NOT_RUN`（真实；隔离 Mock 版本已有 Task04 8/8 证据） |
| P10 只读对账 | 对隔离 `test_rg_feishu_01` 运行 `node server/scripts/check-outbox-reconciliation.cjs --db test_rg_feishu_01 --port 55437`，并用只读查询核对飞书测试表 | 只读事务，无写操作；无未映射 done、无重复映射、无异常 processing；差异输出可审计 | `NOT_RUN`（真实远端对账）；隔离库服务逻辑已有测试证据 |
| P11 生产启用前门禁 | 独立测试应用验证通过后，再由用户授权生产只读对账入口与生产应用最小权限审批；先在测试/预发完成演练 | 生产 `FEISHU_SYNC_ENABLED` 变更、目标表白名单、凭据注入与回滚开关均经单独审批；禁止把测试表写入生产模式 | `NOT_RUN` / 需单独授权 |

**总体验收判定规则：** 只有真实测试租户完成 P0–P10 并保留原始 JSON/日志与调用计数，才可声明“真实飞书 API 测试通过（测试租户范围）”；生产切换仍需 P11 单独审批。任何一项未执行都必须标 `NOT_RUN`/`EXTERNAL_BLOCKED`，不能标 PASS。

## 7. 测试应用凭据与安全注入方式

1. **凭据来源**：由用户/管理员在飞书开放平台创建独立测试应用并下发测试 `FEISHU_TEST_APP_ID` / `FEISHU_TEST_APP_SECRET`；测试 Base/表由测试应用创建或加入协作者后提供 `FEISHU_TEST_APP_TOKEN` / 表 ID；**不得提供生产应用密钥或生产 Base**。
2. **注入方式（任选其一，推荐 1/2）：**
   - 临时进程环境变量（一次执行完毕即销毁；不写入仓库/文档/命令历史；PowerShell/Shell 使用一次性会话或秘密管理注入）；
   - 生产原生部署使用 systemd `LoadCredential=` 或 root 拥有、`chmod 600` 的 `/etc/hse/feishu-test.env`，仅服务账号可读；`EnvironmentFile` 不得入库；测试结束后清理；
   - CI/密钥管理服务（GitHub Actions Secrets/组织密钥库）仅在受控工作流注入。
3. **禁止项：** 禁止把 `FEISHU_APP_SECRET`、`tenant_access_token`、真实 `appToken/tableId` 写入报告、日志、Git、证据 ZIP 或公开仓库；公开证据只保留布尔存在性、脱敏摘要和测试表别名。
4. **防误写门禁：** `FEISHU_SYNC_ENV=test`；`FEISHU_SYNC_ALLOWED_TARGETS` 仅列测试 `appToken:tableId`；`FEISHU_OUTBOX_TARGET_MAP` 仅指向测试表；`feishuSyncClient.js` 中 `PROD_FEISHU_TARGETS` 与 `TEST_FEISHU_TABLE_IDS` 互斥校验保持开启；测试脚本前先检查测试 appId/appToken 不等于生产变量。
5. **凭据缺失时的状态：** 若用户暂无独立测试应用/凭据，输出 `EXTERNAL_BLOCKED`（原因：缺少独立测试应用凭据/测试 Base），不得伪造 PASS，也不得读取生产密钥“借用测试”。

## 8. 环境配置示例（测试环境，值为占位符）

```dotenv
# 仅测试环境；真实值一次性注入，不写入仓库/证据
NODE_ENV=test
DB_HOST=127.0.0.1
DB_PORT=55437
DB_NAME=test_rg_feishu_01
DB_USER=postgres
DB_PASSWORD=
FEISHU_SYNC_ENABLED=true
FEISHU_SYNC_ENV=test
FEISHU_SYNC_ALLOWED_TARGETS=["<TEST_APP_TOKEN>:<SMOKE_TABLE_ID>","<TEST_APP_TOKEN>:<PATROL_TABLE_ID>","<TEST_APP_TOKEN>:<HAZARD_TABLE_ID>","<TEST_APP_TOKEN>:<ACTIVITY_TABLE_ID>","<TEST_APP_TOKEN>:<INDUCTION_TABLE_ID>"]
FEISHU_OUTBOX_TARGET_MAP={"hazard":{"appToken":"<TEST_APP_TOKEN>","tableId":"<HAZARD_TABLE_ID>","searchField":"幂等键"},"patrol":{"appToken":"<TEST_APP_TOKEN>","tableId":"<PATROL_TABLE_ID>","searchField":"幂等键"},"activity":{"appToken":"<TEST_APP_TOKEN>","tableId":"<ACTIVITY_TABLE_ID>","searchField":"幂等键"},"activity:daily_training":{"appToken":"<TEST_APP_TOKEN>","tableId":"<ACTIVITY_TABLE_ID>","searchField":"幂等键"},"induction_ledger":{"appToken":"<TEST_APP_TOKEN>","tableId":"<INDUCTION_TABLE_ID>","searchField":"员工工号"}}
FEISHU_CLIENT_MODULE=F:/hse-production-acceleration-01/worktrees/candidate/server/services/feishuBitableClient.js
FEISHU_APP_ID=<TEST_APP_ID>
FEISHU_APP_SECRET=<TEST_APP_SECRET>
# 字段映射必须显式配置（FEISHU_SYNC_SCHEMA_JSON 或 OUTBOX_FIELD_RESOLVER_MODULE），不得使用猜测字段
FEISHU_SYNC_SCHEMA_JSON=<按测试表实际字段和 feishuSyncSchemas 支持的 schema 结构显式配置，不在报告中伪造有效值>
OUTBOX_HEARTBEAT_FILE=F:/hse-local-test/logs/release-gate-01/feishu-worker-heartbeat.json
```

> 上例仅说明变量形状，不是已通过验证的配置；字段 schema 必须以真实测试表字段为准补全并先通过 `listFields` 比对。`FEISHU_CLIENT_MODULE` 在原生部署时应使用绝对路径或已安装模块可解析路径；`deploy/.env.production.example` 当前缺少该项（P2 配置模板修复项，启用 Worker 前必须补全）。

## 9. 当前缺口与发布判定

| 缺口 | 状态 | 是否影响首发 |
| --- | --- | --- |
| 独立测试应用/测试 Base 凭据未提供、真实 API 未调用 | `EXTERNAL_BLOCKED` | 开启真实飞书同步前必须完成；若保持 `FEISHU_SYNC_ENABLED=false` 且业务接受飞书副本暂不更新，可作为已知缺口随首发记录，不得宣称同步闭环 |
| 真实速率限制（429/Retry-After）、Token 自然过期/失效、网络超时未在真实接口验证 | `NOT_RUN` | 同上；仅 Mock/代码审查不足以证明真实环境 |
| `.env.production.example` 缺 Worker 必需项且 allowed targets 注释错误 | 已发现，待补 | 开启 Worker 前必须修复配置模板；不阻断 PG-only 首发 |
| 生产只读对账 CLI 仅允许 `test_*` | 已发现，待设计 | 开启真实同步后必须提供生产安全只读对账入口；当前不能拿测试脚本直接连生产 |
| 生产应用凭据/生产表权限/最小权限审批未提供 | 未授权 | 生产调用前必须由用户单独授权；本轮禁止读取/上传生产密钥 |

**最终状态：真实飞书 API 验证 `EXTERNAL_BLOCKED`，不伪造 PASS。生产状态仍为 `PRODUCTION_NOT_READY`；若业务要求首发即启用飞书同步，该项升级为 P1 发布阻断项。**

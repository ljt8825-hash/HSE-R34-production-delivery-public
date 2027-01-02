# HSE-GO-LIVE-ACCELERATION-03 最终报告（第三轮候选，待 ChatGPT 独立技术审查）

> 本报告基于第三轮最终 HEAD `a622f43a5c79b543365ce56ffa913827f7ab2fd4` 的真实工作树、原始测试日志与只读审计材料编写。
> 本报告**不是**生产发布批准，不宣称 `PRODUCTION_READY`；第三轮完成后停止，不开启第四轮。

## 0. 状态总览

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 交付状态 | `COMPLETED_WITH_GAPS` | 代码、提交、测试原始日志、证据包、生产只读核查材料均已产出；存在明确缺口 |
| 技术状态（第三轮范围） | `PASS_WITH_GAPS` | P0 TLS 实现与测试、P1 权限/移动写入口硬关闭/幂等/角色范围、API E2E、浏览器 E2E、迁移演练通过；全量 Jest 有 2 个既有日期敏感套件失败（13 用例，非本轮改动引入，详见第 11 项）；大量生产运行态项 `NOT_VERIFIED` / `NOT_RUN` |
| 生产状态 | `PRODUCTION_NOT_READY` | 未连接腾讯云生产库，未做生产 TLS/备份/PITR/恢复/部署/切流验证；未获得生产发布审批 |
| 是否可进入正式发布审批 | `false`（`eligibleForProductionReleaseApproval=false`） | 仅供 ChatGPT 审查第三轮候选；不得据此宣布发布就绪 |

**分支与最终坐标**

- 源码仓库：`ljt8825-hash/HSE`（仅本地分支与 worktree，未推送 HSE 业务仓库，未改 main、未合并 PR #7）
- 分支：`integration/hse-go-live-acceleration-03`
- worktree：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`
- 基线 HEAD：`3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`；Tree：`08baef8bf2644ca02e237fa1b21f5485a71d834a`；Parent：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`
- 最终 HEAD：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`；Tree：`86ac4ce9fc7daa02ba92c77740d551c8db274f39`；Parent：`3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`
- 最终提交后工作树：干净（`git status --short` 为空；测试运行生成的 `fix09-unit-evidence.json` 时间戳修改已还原，未纳入提交）

---

## 1. 第三轮最终回执（17 项逐条）

### 1) 最终 HEAD / Tree / Parent

- HEAD：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`
- Tree：`86ac4ce9fc7daa02ba92c77740d551c8db274f39`
- Parent：`3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`（与第三轮基线一致）

### 2) 新提交数量

- 相对第三轮基线新增 **1** 个提交：`feat(go-live-03): enforce PostgreSQL TLS (DB_SSLMODE) in pg pool with tests`。
- 本轮在提交定稿前对同一候选提交做过 amend（补充忽略规则下的 `.pem` 坏夹具、修正 E2E 审计异步落库等待），最终提交历史仍为 1 个新 commit，父提交严格为基线 `3b8e90b1…`。

### 3) 相对第二轮实际修改文件与代码差异

共 **19 个文件**变更，`889 insertions(+), 13 deletions(-)`；完整 diff 见 `PATCHES\001-go-live-03-candidate.patch`，统计见 `PATCHES\diff-stat.txt`、`PATCHES\changed-files.tsv`。

**修改（9 个）**

| 文件 | 变更摘要 |
| --- | --- |
| `server/config/db.js` | P0 授权改动：require `./dbTls`，创建 Pool 前 `resolveDbSslConfig(process.env)`，失败即 `console.error('[DB][FATAL] …')` 并抛错拒绝建池；仅当 `dbTls.ssl` 真值时设置 `pgConfig.ssl = dbTls.ssl`；`new Pool(pgConfig)` 原样保留；导出 `dbTlsSummary`（不含 CA 内容） |
| `server/__tests__/test-governance-config.unit.test.js` | 原“6 文件逐字等于 HEAD”保护中，将 `server/config/db.js` 移出字节相等清单，改为 P0 契约断言：必须包含 `require('./dbTls')`、`resolveDbSslConfig(process.env)`、`pgConfig.ssl = dbTls.ssl`、`new Pool(pgConfig)` 且不含 `rejectUnauthorized`；其余 5 个保护文件保持字节相等。**这是本轮授权改动，不宣称弱化测试**；60/60 通过 |
| `server/__tests__/e2e/hazardBusinessLoop.e2e.test.js` | 测试稳定性修正：创建审计由 `auditLog()` fire-and-forget 异步落库（已知不在业务事务内），在精确计数断言前有限轮询等待（最多 3s + 150ms 静置），断言仍为“恰好 1 条创建审计”，未降低标准 |
| `.env.example` | 增加非生产 TLS 说明与注释示例（默认 `disable`，生产禁止明文） |
| `deploy/.env.production.example` | 原“DB TLS 未实现”改为真实 `DB_SSLMODE=verify-full` + `DB_SSLROOTCERT=/etc/hse/certs/tencent-pg-ca.pem` 与 fail-closed 说明 |
| `deploy/native/env/hse-api.env.example` | 同上 TLS 生产模板说明与变量 |
| `deploy/native/env/hse-outbox-worker.env.example` | 同步 worker 连接数据库 TLS 变量说明 |
| `deploy/README.md` | TLS 章节改为已实现代码说明、各模式语义、CA 变量、生产模板；上线检查清单补充 DB TLS 项 |
| `server/db/audit/t3-schema-compat-audit.json` | 由仓库自带 `server/scripts/audit-t3-schema-compat.cjs` 按新工作树重新生成（仅新增 3 个 JS 文件计数变化），使静态审计确定性测试保持通过；未改业务语义 |

**新增（10 个）**

- `server/config/dbTls.js`（253 行）：TLS 配置解析与 CA/主机名校验核心。
- `server/__tests__/goLive03DbTls.unit.test.js`（328 行，27 个用例）。
- `server/__tests__/goLive03DbTls.pg.integration.test.js`（140 行，9 个真实 TLS PG 场景）。
- `server/__tests__/fixtures/goLive03Tls/` 7 个公开测试夹具：`good-ca.crt`、`bad-ca.crt`、`server-good.crt`、`server-wronghost.crt`、`invalid-ca.pem`、`empty-ca.pem`、`malformed-ca.pem`。**只有公开测试证书/坏 CA 文本，没有 private key**；测试私钥仅在本机 `F:\hse-local-test\tls-go-live-03\certs\`，未进入源码提交或公开交付包（`.pem` 因 `.gitignore` 规则以显式 `git add -f` 纳入提交）。

### 4) `DB_SSLMODE` 实现位置

- 解析核心：`server/config/dbTls.js`
  - 常量与错误类：`VALID_SSLMODES = ['disable','require','verify-ca','verify-full']`、`PRODUCTION_ALLOWED_SSLMODES = ['require','verify-ca','verify-full']`、`DB_SSL_CONFIG_ERROR`、`MIN_TLS_VERSION = 'TLSv1.2'`
  - `validateCaPem`（第 49 行）：逐证书 `new crypto.X509Certificate(block)` 解析并规范化 PEM
  - `loadCaCertificate`（第 76 行）：`DB_SSLROOTCERT` / `DB_SSL_CA_PATH` / `DB_SSL_CA`（文件或内联 PEM），多值冲突拒绝
  - `resolveDbSslConfig`（第 125 行）：模式/生产 fail-closed/CA/主机名校验，返回 `{ mode, ssl, summary }`
- 连接池接线：`server/config/db.js`
  - 第 4 行 require `./dbTls`
  - 第 8–14 行：`new Pool` 之前调用 `resolveDbSslConfig(process.env)`；异常打印 `[DB][FATAL] PostgreSQL TLS 配置无效，拒绝创建连接池:` 并重新抛出（错误信息不含明文口令/证书内容）
  - 第 27–30 行：仅 `dbTls.ssl` 为真时 `pgConfig.ssl = dbTls.ssl`
  - 第 38 行：`const pool = new Pool(pgConfig);`
  - 第 103 行：导出 `dbTlsSummary`（冻结摘要，不含 CA）

**语义**：非生产未设置/空 `DB_SSLMODE` 默认 `disable`（保留本机开发）；生产未设置 → `DB_SSL_MODE_REQUIRED`，`disable` → `DB_SSL_PLAINTEXT_FORBIDDEN_IN_PRODUCTION`，非法值 → `DB_SSL_MODE_INVALID`，均在创建 Pool 前抛错。`require` → `{rejectUnauthorized:false,minVersion:'TLSv1.2'}`；`verify-ca` → `rejectUnauthorized:true` + CA 链校验、不校验主机名；`verify-full` → `rejectUnauthorized:true` + CA + 对 `DB_HOST` 调用 `tls.checkServerIdentity`（覆盖 DNS SAN/CN 与 IP SAN）。CA 缺失/路径错误/空文件/非 PEM/畸形/冲突分别报 `DB_SSL_CA_MISSING` / `READ_FAILED` / `EMPTY` / `INVALID` / `CONFLICT`。

### 5) PostgreSQL 连接池 TLS 配置证据

1. **静态与隔离接线证据**：`goLive03DbTls.unit.test.js` 通过 child 进程 patch `Module._load` 拦截 `require('pg')`，捕获 `server/config/db.js` 实际传入 `new Pool(pgConfig)` 的配置：
   - 非生产默认 `disable`：Pool 配置**没有 `ssl` 属性**；
   - 生产 `require`：`{ rejectUnauthorized:false, minVersion:'TLSv1.2' }`；
   - 生产 `verify-ca`：`rejectUnauthorized:true`、`ca` 为规范化 good CA PEM、`checkServerIdentity` 为函数；
   - 生产 `verify-full`：同样注入 CA 与主机名校验函数，`summary.expectedHost=127.0.0.1`；
   - 生产缺失 `DB_SSLMODE` / 非法 CA / 非法模式：require `config/db.js` 直接退出 1，日志含 `[DB][FATAL]` 与对应 `DB_SSL_*` 原因，不含测试口令或证书文本。
2. **真实 TLS PG 运行证据**：使用本机隔离 good 集群 `127.0.0.1:55438`、wronghost 集群 `127.0.0.1:55440`（均 `ssl=on`，`pg_hba` 仅 `hostssl`、拒绝 `hostnossl`），通过 `server/config/db.js` 真实连接池查询 `pg_stat_ssl`：`verify-full`/`verify-ca`/`require` 成功返回 `ssl=true`、`version=TLSv1.3`（断言允许 TLSv1.2/1.3）与 `cipher`；所有失败场景均连接失败，无明文回退。
3. 证据文件：`evidence\tls-test-evidence.json`；原始日志：`TEST-LOGS\final-tls-unit-jest.log`、`TEST-LOGS\final-tls-pg-integration-jest.log`。

### 6) TLS 各测试场景结果

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 非生产默认/空/显式 `disable` 保持明文开发模式，不向 Pool 传 `ssl` | PASS | 单元 27/27 |
| 生产未设置 `DB_SSLMODE` → 拒绝启动（`DB_SSL_MODE_REQUIRED`） | PASS | 单元；child `require` exit 1 |
| 生产 `disable` → 拒绝启动（`DB_SSL_PLAINTEXT_FORBIDDEN_IN_PRODUCTION`） | PASS | 单元；真实 child 配置阶段失败 |
| 非法模式（`prefer/allow/no-verify/...`）→ `DB_SSL_MODE_INVALID` | PASS | 单元；child exit 1 |
| `require`：加密但不校验证书（无 CA 也可真实连接） | PASS | 单元 + 真实 PG 场景 3 |
| `verify-ca` + 正确 CA：证书链校验通过 | PASS | 单元 + 真实 good 集群 55438 |
| CA 缺失 / 路径不存在(ENOENT) / 空文件 / 非 PEM / 畸形 PEM / 多变量冲突 | PASS（全部明确报错、不降级） | 单元测试对应 `DB_SSL_CA_*` 断言 |
| `verify-full` + 正确 CA + IP SAN 匹配 `127.0.0.1` | PASS | 真实 good 集群 55438，`pg_stat_ssl.ssl=true` |
| `verify-full` 主机名不匹配（wronghost 55440，IP 不在 SAN） | PASS（拒绝；`Hostname/IP does not match`） | 真实 PG 集成 |
| `verify-ca` 对 wronghost 55440（不校验主机名，仅验证书链） | PASS（成功，体现与 full 差异） | 真实 PG 集成 |
| 错误 CA（bad-ca）对 good 集群 `verify-ca` | PASS（证书校验失败、不回退明文） | 真实 PG 集成 |
| TLS-only 集群上非生产 `disable` | PASS（`pg_hba` 以 no encryption 拒绝，不成功明文连接） | 真实 PG 集成 |
| 全部 TLS 场景汇总 | **单元 27/27 PASS；真实 PG 集成 9/9 PASS** | `final-tls-unit-jest.log`、`final-tls-pg-integration-jest.log` |

> 未测试：真实腾讯云 PostgreSQL 的 CA 证书链、实例主机名、网络可达性、`pg_hba` 与生产凭据——均 `NOT_VERIFIED`，需在生产只读核查窗口执行 `PRODUCTION-READINESS\02-TLS-CONFIG-CHECKLIST.md` 及 SQL/脚本。

### 7) PC 隐患闭环测试结果

- **API E2E**：`PASS`，**3/3**。日志 `TEST-LOGS\final-api-e2e.log`（最终 HEAD 上重跑，2027-01-02 11:13 UTC+8）。
  - 完整状态机：`登记 → 整改 → 提交复查 → 复查通过 → 正式关闭`，校验权限/审计/展示同步；
  - 重复提交幂等：同 `clientRequestId` 并发创建返回同一记录且库中仅一条；
  - 并发整改仅一个成功，另一个被状态机拒绝，失败事务回滚不提前记账。
- **真实浏览器 E2E（Playwright）**：`PASS`，**4/4**，耗时 1.6m；20 张截图位于 `SCREENSHOTS\browser-e2e\`；日志 `TEST-LOGS\final-browser-e2e.log`。
  - PC 真实 UI 登录→新增→整改→提交复查→复查通过→正式关闭→详情/操作历史（390×844 基础检查）；
  - `qa_viewer` UI 无写操作入口，浏览器上下文内真实 API 创建/整改/提交复查/复查/关闭全部 403；
  - 网络失败不产生记录；重试复用同一 `clientRequestId` 仅落库 1 条；
  - 连续快速点击保存仅 1 个 POST、库中仅 1 条。
- **静态审计**（`PERMISSIONS-AND-HAZARD-AUDIT.md`，只读，第三轮基线文件内容）：建议 `PASS_WITH_GAPS`。PC 四动作均在同一事务内 `FOR UPDATE` + 锁后重校 + 同事务写 `hazard_versions`/`sys_operation_log`；复查/关闭使用独立权限码 `hse:hazard:review/close`；`hse_manager` 为公司级有效角色。
- 重要限制：浏览器/API E2E 使用本机隔离合成库与合成账号；生产真实数据与正式部署环境的闭环仍未验证。

### 8) 移动端四写接口硬关闭结果

- 真实 PG 集成 `gl-accel02-mobile-write.idempotency.integration.test.js`：**7/7 PASS**（日志 `TEST-LOGS\final-mobile-idempotency-integration.log`，库 `test_gl_accel02_ab`）：
  - 未登录访问隐患写入口 401，不触碰业务表；
  - 默认关闭时 `submit/assign/rectify/review` 四个隐患写入口稳定返回 HTTP 403 错误码 `MOBILE_HAZARD_WRITE_DISABLED`，且 `hazards` / `hazard_versions` / `sys_operation_log` 计数与内容零变化；
  - 列表/详情只读入口不受关闭开关影响；
  - 同 `clientRequestId` 重试返回同一记录；跨用户复用被 409 隔离；并发同键仅落一条；`submitHazardForTest` 只写 `discovered` 且不生成 `hazard_versions` 履历/审计（已作为缺口记录）。
- 静态审计结论：路由层写入口硬关闭、**无环境开关**；唯一旁路为 `NODE_ENV=test` 专用 helper，路由层不可达；未发现生产 bypass。
- 移动端 `completeTask` 无事务/无行锁/缺非法状态守卫（`mobileV1OpsService.js:479-501`）仍为已登记缺口，未在本轮修改。

### 9) 权限和幂等测试结果

| 套件 | 结果 | 日志/证据 |
| --- | --- | --- |
| `goLive02RoleScope.integration.test.js`（真实路由 + 隔离 PG `test_gl_accel02_c`） | **30/30 PASS** | `TEST-LOGS\final-role-scope-integration.log`：admin/hse_manager 公司级；production/township 身份链收敛（`users.employee_id → employee_assignment → hse_org_unit` 子树）；viewer 只读；grid_inspector 403；unknown_role fail-closed 403；列表/详情/统计/CSV/更新/整改/提交复查/复查/关闭跨组织拒绝且数据不变；统计域 `statisticsTrustService` 真实库口径 `production-A total=3`、`production-B total=2`、`hse_manager total=6`、`unknown_role unavailable` |
| `gl-accel02-mobile-write.idempotency.integration.test.js` | **7/7 PASS** | 见第 8 项；移动硬关闭 + 三路径幂等/并发/跨用户隔离 |
| 单元套件（全量 Jest 内） | 通过 | `gl-accel02-mobile-write.gate.unit.test.js`、`goLive02RoleScope.unit.test.js`（27 用例，02 轮数字仅参考；本轮全量 Jest 中该套件 PASS）、`goLive02Health.unit.test.js` 等均无失败 |
| 权限静态审计（D-1~D-4） | `PASS_WITH_GAPS`；仅登记问题/现状/推荐/影响，`implemented:false`，未声称实施 | `PERMISSIONS-AND-HAZARD-AUDIT.md`、`evidence\permission-hazard-audit.json` |

**权限与审计缺口（保留披露）**：① 遗留 `hazard_record` 双台账未收口，遗留复查可独立结案且复查人取自请求体；② `completeTask` 无事务/无行锁/缺非法状态守卫；③ 统计域对 legacy 角色走身份链，与隐患域口径分叉（需确认是否有意）；④ `hazard-baseline` 占位路由、`demo-data` 种子/清理端点缺角色守卫；⑤ create/update/remove 审计与 `hse_events` 同步不在业务事务内（本次 E2E 创建审计异步落库即为例证）；培训路径未纳入本轮加固；⑥ D-1~D-4 业务规则待项目负责人裁定。另有本轮本地 Express 运行日志观察到 `safetyOverviewService.js:158` 查询 `hazards.org_unit_id` 列在本地完整迁移后 schema 中不存在（端点回退 200，日志 `[查询错误]`），属于未修改的既有口径问题，需单列跟进。

### 10) 空库初始化、迁移 manifest/账本/SHA256/回滚演练结果

第三轮在最终 HEAD 用新隔离库 `test_gl_accel03_d1~d4`（127.0.0.1:55437，`postgres` trust）重跑，未复用第二轮测试结果。

- 静态清单：190 个 SQL 全扫描，11 个正式迁移（`001,005,006,007,008,009,010,011,012,013,014`），`problems: []`，11/11 文件 SHA256 与 ledger 匹配（`DATABASE-MIGRATION-AND-HEALTH-AUDIT.md`、`evidence\migration-inventory.json/.csv`、`evidence\migration-health-audit.json`）。
- 空库初始化（d1，stage1 `auth_schema.sql` + 53 baseline 后执行正式链）：**exit 0**，应用 11 条，ledger 11 条，`shaAllMatch=true`；对象计数：tables 204、views 12、indexes 950、foreignKeys 57、checkConstraints 1390、triggers 21、sequences 187。
- 幂等（d2）：`final-d-verify.log` 中 d2 首次执行正式链为首次应用（11 条，作为首次结果参考）；对同一 d2 **再次**执行全链，`final-d-idempotent-2.log` 得 **appliedCount=0、appliedVersions=[]、ledgerCount=11**，版本保持 `001,005~014`，证明二次执行无重复入账。
- 失败回滚（d3）：注入错误迁移（引用不存在表 `public.__no_such_table_xyz`）→ 失败事务整体回滚，`rolledBack=true`、`dirtyTablePersisted=false`、`ledgerCount=0`。
- 回滚演练（d4）：先应用 11 条，再执行 `006` 的 down → `status=rolled_back`，ledger 10 条，`auditTableKept=true`，再 reapply 006 → ledger 11 条。
- 原始日志：`TEST-LOGS\final-d-verify.log`、`TEST-LOGS\final-d-idempotent-2.log`；结构化汇总：`evidence\migration-verification-final.json`。`013` 为不可逆数据迁移，未执行 down（仅静态确认不存在危险 down）；011/012 不可自动 down 仍为已知限制。

### 11) Jest / API E2E / 浏览器 E2E 结果

| 检查 | 结果 | 明细 |
| --- | --- | --- |
| 全量 Jest（最终 HEAD，`NODE_ENV=test node node_modules/jest/bin/jest.js --runInBand --ci`） | **FAIL（2 套件 / 13 用例失败）**；其余 **175/177 套件通过、2920/2933 用例通过** | 原始日志 `TEST-LOGS\final-jest-full.log`（含 `HEAD=a622f43a…` 首行，耗时 160s） |
| 失败 1：`__tests__/personnel-insurance.unit.test.js` | 3 用例失败 | 测试固定日期 `defaultExpireDate: '2027-01-01'` / `expireDate: '2027-01-01'`（第 280/302/321/325/329 行等），运行日 2027-01-02 已过期，业务“重复当前有效保单”判定不再命中 |
| 失败 2：`__tests__/import-personnel-behavior.unit.test.js` | 10 用例失败 | 夹具固定 `保险到期: '2027-01-01'`（第 163/222/251/277/314/328/340/368 行等），同上日期过期导致重复有效保单单校验分支不触发 |
| 失败归因 | 非第三轮改动引入 | 最终 diff 不包含这两个测试文件及其被测业务代码；第二轮在 2027-01-01 当天运行时 176/176、2906/2906 通过；本轮未修改、未跳过、未排除这两个套件，如实保留失败，不制造 PASS |
| 新增 TLS 单元 | 27/27 PASS | `TEST-LOGS\final-tls-unit-jest.log` |
| TLS 真实 PG 集成 | 9/9 PASS | `TEST-LOGS\final-tls-pg-integration-jest.log` |
| 全量 Jest 覆盖的 P1 单元 | 无失败 | `gl-accel02-mobile-write.gate.unit.test.js`、`goLive02RoleScope.unit.test.js`、`goLive02Health.unit.test.js` 等均 PASS；新增的 1 个单元套件/27 用例解释了总套件 176→177、总用例 2906→2933（+27） |
| API E2E | **3/3 PASS** | `TEST-LOGS\final-api-e2e.log`，真实 PG `test_bif_02_browser_e2e` |
| 浏览器 E2E | **4/4 PASS**，20 张截图 | `TEST-LOGS\final-browser-e2e.log`；Playwright `playwright.hazards.config.ts`；Express 5800 + Vite 5174 本地隔离服务 |
| 角色范围集成 | **30/30 PASS** | `TEST-LOGS\final-role-scope-integration.log` |
| 移动写关闭+幂等集成 | **7/7 PASS** | `TEST-LOGS\final-mobile-idempotency-integration.log` |
| 治理配置/环境模板回归 | `test-governance-config.unit.test.js` 60/60 PASS；`sprint07-fix01-production-env-guard.unit.test.js` 通过；`r04-t3-schema-compat-audit.unit.test.js`、`wps-reverse-write-hard-ban.unit.test.js` 通过 | `TEST-LOGS\governance-config-unit-jest.log`、`env-guard-regression-jest.log`、`t3-audit-regression-jest.log` |

### 12) TypeScript 新增错误数量

- 最终 HEAD 上执行 `vue-tsc --noEmit --skipLibCheck`：**229 个错误（历史基线 229 个）**，**新增错误 0**，移除 0；归一化加速目录前缀及转义 unicode 路径后与 `F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\ts-typecheck-current.log` 逐一相等。
- 原始日志：`TEST-LOGS\final-ts-typecheck.log`；对比证据：`evidence\ts-baseline-comparison.json`（`normalizedEqual: true`, `newErrorsInRound03: 0`）。注：TS 失败退出码 2 为历史错误所致，未伪报为全绿。

### 13) 未运行项目及原因

| 未运行/未验证项 | 状态 | 原因 |
| --- | --- | --- |
| 腾讯云 PostgreSQL 生产只读核查 SQL（`01-tencent-pg-readonly-audit.sql`） | `NOT_RUN` | 无生产账号/授权，未连接生产网络/数据库 |
| 腾讯云 PG 生产 TLS（CA 链、主机名、协议版本、实例配置） | `NOT_VERIFIED` | 无生产 CA 证书与实例只读入口；仅完成本机隔离 TLS 集群实测与代码测试 |
| 备份/WAL/PITR 配置核查 | `NOT_VERIFIED / NOT_RUN` | 需腾讯云控制台/生产只读权限；清单已备 `PRODUCTION-READINESS\03-*` |
| 隔离恢复演练与 RTO 实测 | `NOT_RUN` | 缺生产备份/授权；清单 `PRODUCTION-READINESS\04-*`；不连接生产库 |
| Nginx/TLS/进程/自启/自动拉起 | `NOT_VERIFIED` | 目标 Linux 生产主机不在本机；清单 `PRODUCTION-READINESS\06-*` |
| 版本/账本/健康门禁生产运行态 | `NOT_VERIFIED / NOT_RUN` | 未部署生产；清单 `PRODUCTION-READINESS\07-*`；本地已由单测/集成覆盖部分逻辑 |
| Linux 只读核查脚本实际执行 | `NOT_RUN`（仅 `bash -n` PASS） | 本机无 Linux 宿主、WSL 仅有桩无发行版；使用 Git Bash 5.3.9 仅做语法检查，未在 Linux 执行 `05-linux-runtime-audit.sh` |
| D-1~D-4 业务规则实施 | `NOT_IMPLEMENTED` | 仅登记问题/建议/影响，待项目负责人/ChatGPT 裁定，未编造实施 |
| 生产迁移/部署/重启/切流/回滚 | `NOT_RUN` | 明确禁止；本轮未执行任何生产变更 |
| 完整 integration 全量套件 | `NOT_RUN` | 本轮仅针对 TLS 真实 PG、API E2E、角色范围、移动写/幂等、D 线迁移跑定向真实库测试；其余集成用例不在第三轮强制清单，未冒充通过 |
| 第四轮 | 未开启 | 按任务边界完成第三轮后停止，等待 ChatGPT 独立技术审查 |

### 14) 尚存生产阻断项

**A. 生产运行态/外部审批（第三轮未闭环，全部仍阻断）**

1. 腾讯云 PostgreSQL 生产只读核查未执行：schema/账本/SSL/角色/归档/关键表行数/参数均为 `NOT_VERIFIED`；生产 CA PEM、主机名与 `verify-full` 实际握手未验证；生产 `DB_SSLMODE=verify-full` 未上线验证。
2. 备份/PITR、跨地域副本、备份加密、保留期、RPO/RTO 未验证；隔离恢复演练未执行（恢复能力未知）。
3. Nginx/TLS 终止、安全头/HSTS/Cookie、单一实例/自启/自动拉起、Native systemd 运行态未验证；Linux 只读脚本仅在 Git Bash 通过语法检查，未在 Linux 宿主执行。
4. 发布基线一致性、011~014 账本生产兼容性、生产健康严格 fail-closed 503、启动拒绝/越权拒绝/旁路写入/考核开关等生产运行态门禁未实测。
5. 未获生产发布审批授权；无任何部署/迁移/切流/回滚/重启操作。

**B. 代码/权限/测试缺口（第三轮审计新增或保留）**

6. 全量 Jest 仍有 2 个既有日期敏感套件（13 用例）在 2027-01-02 失败；虽然非本轮引入，但作为候选的技术门禁不能记作全绿，需另行安排测试日期去硬编码修复并重新审查。
7. PC 权限与隐患审计缺口：遗留 `hazard_record` 双台账未收口；`completeTask` 无事务/无行锁/缺状态守卫；统计域 legacy 角色口径分叉；`hazard-baseline`/`demo-data` 缺角色守卫；create/update/remove 审计与 `hse_events` 同步不在业务事务内；培训路径未加固；D-1~D-4 待裁定。
8. 移动端写关闭以外，`submitHazardForTest` 直调底层建档不生成 `hazard_versions`/审计（测试专用 helper，路由不可达，但保留披露）。
9. `safetyOverviewService.js:158` 查询 `hazards.org_unit_id` 与本地完整迁移 schema 不一致（既有问题，浏览器运行日志出现 `[查询错误]`，接口回退返回 200）；需后续单独核实生产 schema 与口径。
10. 健康响应未透出 DB TLS 状态；健康 `ready` 端点是否实现仍以生产构建为准（清单标注 `NOT_VERIFIED`）。
11. 生产只读核查脚本 `05-linux-runtime-audit.sh` 未在 Linux 实测；SQL `6.4` 账本列名假定 `version/name/checksum/applied_at`，若生产账本列名不同需按列清单调整（脚本有防御注释）。
12. 第二轮已登记的 B-01~B-12（PC 主体不可规避 9 项 + 条件性 3 项）及 G-1~G-7 本轮未宣布关闭；本轮未修改相关业务模块，仍按第二轮开放处理。

### 15) 完整源码分支地址

- 本地分支：`integration/hse-go-live-acceleration-03`，worktree：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`
- 最终 commit：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39`，Parent `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`）
- 仓库远端 `https://github.com/ljt8825-hash/HSE` **未推送**本轮分支/提交，未改 main、未合并 PR #7；完整差异补丁与坐标保存在 `PATCHES\001-go-live-03-candidate.patch`、`PATCHES\FINAL-CANDIDATE-GIT-COORDINATES.txt`。公开仓库不包含完整业务源码快照。

### 16) 第三轮公开证据提交地址

- 目标公开仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 目标目录：`Production-Acceleration-01/GO-LIVE-ACCELERATION-03/`
- 本报告生成于上传前，**不内嵌自引用 ZIP 哈希或公开提交号**；实际上传 commit、tree 与提交 URL 由上传后生成的 `REMOTE-READBACK-VERIFICATION.json` / `REMOTE-READBACK-VERIFICATION.md` 记录（见同目录），最终回执中同步给出。
- 上传仅包含本报告、证据 JSON、原始测试日志、截图、补丁、生产只读核查清单/脚本；不包含完整源码、测试私钥、生产数据、真实凭据或敏感个人信息。

### 17) SHA256 逐文件校验结果

- 本地上传前生成 `MANIFEST.json`、`SHA256SUMS`、`HSE-GO-LIVE-ACCELERATION-03.zip` 与 `evidence\SECURITY_SCAN.json`；上传后逐文件回读本地大小与 SHA256 与远端 blob 内容进行核对，并核对 `SHA256SUMS`、ZIP 哈希、前缀外 0 变更与匿名 raw 直链可达性。最终回读结果与不一致数量记录在 `REMOTE-READBACK-VERIFICATION.json/.md`（上传后生成；最终答复给出实际结果）。

---

## 2. 第三轮交付物清单（本地 `F:\HSE-GO-LIVE-ACCELERATION-03\`）

| 路径 | 说明 |
| --- | --- |
| `FINAL-REPORT.md` | 本报告（17 项最终回执） |
| `README.md` | 目录说明与状态摘要 |
| `SOURCE-BASELINE-VERIFICATION.md` | 基线/最终坐标核验记录 |
| `PERMISSIONS-AND-HAZARD-AUDIT.md`、`evidence\permission-hazard-audit.json` | P0 权限与 PC 隐患闭环只读静态审计（子 Agent 产出） |
| `DATABASE-MIGRATION-AND-HEALTH-AUDIT.md`、`evidence\migration-health-audit.json`、`evidence\migration-inventory.json/.csv` | 迁移 manifest/账本/健康检查只读静态审计（子 Agent 产出） |
| `PRODUCTION-READINESS\01~07`、`PRODUCTION-READINESS\README.md`、`PRODUCTION-READINESS\evidence\production-readiness-manifest.json` | 腾讯云 PG 只读 SQL、TLS/备份/PITR/恢复/Nginx/Linux/版本健康核查清单与脚本（8 文件 SHA256 0 不一致；仅语法检查） |
| `evidence\tls-test-evidence.json` | TLS 实现、单元/真实 PG 测试证据汇总 |
| `evidence\test-run-manifest.json` | 最终 HEAD、命令、测试结果、截图/日志清单汇总 |
| `evidence\migration-verification-final.json` | D 线 fresh/幂等/失败回滚/down006 结果 |
| `evidence\ts-baseline-comparison.json` | TS 229 历史 / 0 新增归一化对比 |
| `TEST-LOGS\` | 第三轮原始日志（full Jest、TLS 单元/真实 PG、API E2E、浏览器 E2E、角色范围、移动写/幂等、D 线、TS、治理/环境/T3 回归等） |
| `SCREENSHOTS\browser-e2e\` | 4/4 通过后的 20 张截图 |
| `PATCHES\` | 最终 diff、stat、changed-files、commit log、坐标文件 |
| `working\` | 第三轮辅助脚本（不进入公开上传） |
| `MANIFEST.json`、`SHA256SUMS`、`HSE-GO-LIVE-ACCELERATION-03.zip` | 打包清单与校验文件 |
| `REMOTE-READBACK-VERIFICATION.json/.md` | 上传后逐文件回读结果 |

---

## 3. 主要技术说明与审查提示（给 ChatGPT）

1. **TLS CA 冲突策略**：`resolveDbSslConfig` 对多个 CA 环境变量只接受字面相同的值；若同时设置不同路径（即使文件内容相同）或文件路径与内联 PEM 同时存在，会报 `DB_SSL_CA_CONFLICT` 要求只保留一种来源。这是有意的 fail-closed 选择，已在单元测试覆盖。
2. **verify-full 主机名来源**：由于 `pg@8.22.0` 对 IP 主机不自动设置 TLS `servername`，`verify-full` 使用显式 `checkServerIdentity: (_servername, cert) => tls.checkServerIdentity(DB_HOST, cert)`；`DB_HOST` 缺省回退 `127.0.0.1` 与 `pgConfig.host` 一致。单元测试用真实测试证书 SAN 验证了 IP SAN 与 DNS SAN 两种匹配/不匹配。
3. **受保护文件改动**：`server/config/db.js` 的 P0 改动与 `test-governance-config.unit.test.js` 的字节相等→契约断言变更是本轮唯一对既有保护契约的调整，已在第 3 项显式披露；其余 5 个保护文件仍按原字节相等校验。
4. **E2E 创建审计时钟**：`hazardService.createHazard` 的 `auditLog()` 为 fire-and-forget，未纳入业务事务；本轮只让 E2E 等待其落库以消除测试竞态，未改业务代码，也未掩盖该审计事务边界缺口（已列第 14 项）。
5. **测试库重建说明**：第三轮使用新建隔离基础集群 `F:\hse-local-test\pgdata-golive03`（端口 55437，`postgres` trust，非生产）；浏览器/API/RoleScope 测试库用 `bootstrap + 正式迁移链` 模板库复制后再执行 `local-test-seed.sql`，确保 `position/employee_assignment` 等合成夹具完整；未连接生产库，未接触其他任务实例 55439/5432。
6. **证据分级**：`evidence\test-run-manifest.json` 中第三轮实测均标注对应日志；第二轮数字仅在 `baselineJestReferenceOnly` 注明为参考，不作为第三轮结果；生产只读核查项全部保留 `NOT_VERIFIED`/`NOT_RUN`，未把清单生成等同于生产验证。

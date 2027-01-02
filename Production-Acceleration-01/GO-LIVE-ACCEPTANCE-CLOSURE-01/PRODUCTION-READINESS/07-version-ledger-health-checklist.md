# 07 · 版本 / 迁移账本 / 健康检查 / Fail-Closed 核查清单

> 项目：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F · 生产发布准备
> 基线：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（wt-f / `fix/ac-01-f-readiness`，Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39`）
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 本轮未在生产实例核对版本号、账本、健康端点与启动门禁。
> 代码依据：`server/services/healthLedgerService.js`、`server/app.js`（`/api/health`、`/api/health/ready`）、`server/db/migrations/run-migrations.cjs`、`run-production-migrations.cjs`、`server/utils/validateEnv.js`、`server/utils/productionEnvGuard.js`。

## 1. 只读安全声明

- 本轮不执行迁移、不改账本、不切换生产版本、不触发发布。
- 版本与账本核对以只读查询为准；不修改 `schema_migrations` 或任何业务表。
- 状态取值：`PASS / FAIL / NOT_RUN / NOT_VERIFIED / BLOCKED`；本轮生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. 基线静态审查要点

| 项 | 基线实现（只读审查） | 位置 |
|---|---|---|
| 账本表 | `public.schema_migrations(version, name, sha256, execution_ms, applied_at)` | `run-migrations.cjs` LEDGER_DDL |
| 账本兼容 | 最低要求 `014`；`latestVersion >= 014` 且 `appliedCount` 与清单一致 → `ready`；`strict`（`NODE_ENV=production`）下 `unknown/incompatible` → 就绪门禁拒绝 | `healthLedgerService.js` |
| 就绪端点 | `/api/health/ready`：真实 `SELECT 1`；DB 不通 → 503；账本阻塞 → 503；200 含 `status=ready`、`database=connected`、账本/兼容信息 | `app.js` |
| 存活端点 | `/api/health`：匿名仅返回存活最小字段；带 Token 才返回 DB/内存/AI 详情；不暴露库版本/主机/账号/错误详情 | `app.js` |
| 迁移幂等 | 已应用版本跳过；已应用版本 SHA256 与账本不一致 → 拒绝执行；单迁移事务 + advisory xact lock；失败回滚当前迁移 | `run-migrations.cjs` |
| 顺序门禁 | 版本范围之前存在未应用正式迁移 → 拒绝跳序；清单与磁盘不一致（未登记/缺失）→ fail-closed | `run-migrations.cjs` |
| 生产包装器 | 前置备份新鲜度校验、身份/口令/TLS 校验；禁止 `--down`/`--rollback`/`--to`；不自动执行 down migration | `run-production-migrations.cjs` |
| 回滚脚本 | `rollback-release.sh` 仅切应用版本软链并重启服务；明确不执行 DB down migration | `deploy/native/scripts/` |
| 启动密钥门禁 | 启动 `validateEnv()`；`DB_PASSWORD/JWT_SECRET/JWT_REFRESH_SECRET` 缺失/空/占位/弱默认/过短 → `process.exit(1)`；错误信息只含变量名与原因码 | `validateEnv.js`、`productionEnvGuard.js` |
| 迁移清单 | 正式集合以 `bootstrap-manifest.json` 为准；001、005~014；011/012/013/014 无 down 文件 | `bootstrap-manifest.json`、`rollback/` |

## 3. 版本与基线核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| VER-01 | 发布候选版本明确 | 待发布构建对应明确基线（commit/Tree/分支），可追溯到候选包 | 核对交付包清单与构建记录 | NOT_VERIFIED | 基线 `a622f43…` 以主执行线编号为准 |
| VER-02 | 前后端版本一致 | 后端 API 与前端静态资源为同一发布候选，无新旧包混部 | 核对构建产物与部署清单 | NOT_VERIFIED | — |
| VER-03 | 构建产物可追溯 | 产物哈希、构建时间、依赖清单可查；无未记录本地改动混入 | 核对构建日志与哈希清单 | NOT_VERIFIED | — |
| VER-04 | 环境标识正确 | 运行环境标识为生产；无本地/test 域名、测试账号或调试开关 | 只读核对环境变量与配置 | NOT_VERIFIED | 禁止客户端自行拼接外部 API 地址 |

## 4. 迁移账本核查表（兼容 011~014）

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| LED-01 | 账本表存在 | `public.schema_migrations` 存在且可读 | SQL 01 第 6 节 | NOT_VERIFIED | 账本缺失需先复核迁移来源 |
| LED-02 | 迁移条目完整 | 001、005~014 等既定迁移均已登记，无缺失/未登记库内结构变更 | 只读比对账本与基线清单 | NOT_VERIFIED | 兼容口径以账本为准 |
| LED-03 | 账本校验信息 | 条目 `version/name/sha256` 与基线一致；无被篡改或手工补录 | 只读核对账本与聚合指纹 | NOT_VERIFIED | — |
| LED-04 | 结构与账本一致 | 表/视图/索引/约束/触发器/序列与账本声明一致；无漂移 | 只读结构比对（SQL 01 第 4/5/10 节） | NOT_VERIFIED | 允许差异须书面记录 |
| LED-05 | 回滚策略 | 011~014 无 down 文件；结构回退须人工评审 + 备份恢复演练 + 单独授权，脚本不自动 DROP | 核对迁移设计与部署脚本 | NOT_RUN | 回滚策略待归档 |
| LED-06 | 空库可装配 | 空库按基线可重复初始化，账本自动登记完整；无固定默认管理员凭据残留 | 隔离环境演练（见 04） | NOT_RUN | 隔离演练未执行 |
| LED-07 | 重复执行安全 | 重复执行不重复写入、不报错破坏；已应用版本跳过、哈希不一致拒绝 | 隔离环境重放验证 | NOT_RUN | — |

## 5. 健康检查端点核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| HLT-01 | `/api/health` 存活 | 匿名访问 200；最小字段，不泄露敏感信息 | 只读回环/授权探测 | NOT_VERIFIED | — |
| HLT-02 | `/api/health/ready` 就绪 | 200 且 `status=ready`、`database=connected`、账本兼容；未就绪 503 | 只读探测 | NOT_VERIFIED | 探针脚本 `api-readiness-probe.cjs` |
| HLT-03 | DB ping 真实 | 就绪端点真实 `SELECT 1`，非静态 200 假存活 | 核对实现与实测响应 | NOT_VERIFIED | — |
| HLT-04 | 匿名最小化 | 匿名/异常 Token 不返回用户详情、内部依赖明细 | 只读核对响应字段 | NOT_VERIFIED | — |
| HLT-05 | 探针不被鉴权拦截 | 健康路径可被负载均衡/网管匿名访问；其余业务路由仍受鉴权保护 | 只读核对路由与中间件 | NOT_VERIFIED | — |

## 6. 生产 Strict Fail-Closed 核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读/隔离演练） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| FC-01 | 错误配置启动失败 | 关键配置缺失/错误时 fail-closed 启动失败，不带病上线 | 隔离环境启动演练 | NOT_RUN | — |
| FC-02 | 未批准跨组织访问拒绝 | 跨组织/越权数据访问默认拒绝；无放行后门 | 隔离环境权限用例 | NOT_RUN | 行级数据范围待核 |
| FC-03 | 隐患写入统一闭环 | 隐患写入走统一入口；前置条件不满足时拒绝写入，无旁路 | 隔离环境流程抽查 | NOT_RUN | — |
| FC-04 | 考核开关不可绕过 | 自动考核受总开关控制；关闭状态不产生扣分，不可绕过 | 隔离环境开关用例 | NOT_RUN | — |
| FC-05 | 依赖不可用时受控降级 | 下游不可用返回受控 503/错误，不静默放行或写飞书副本 | 隔离环境故障注入 | NOT_RUN | — |
| FC-06 | 503 语义明确 | 未就绪/熔断返回 503 与明确错误码，前端有受控提示 | 只读核对错误响应 | NOT_VERIFIED | — |
| FC-07 | 生产 TLS 强制 | `NODE_ENV=production` 下 TLS 未配置/`disable` 拒绝建池启动 | 隔离环境配置演练 | NOT_RUN | 代码门禁见 `dbTls.js` |

## 7. 启动门禁核查表（发布前）

| 编号 | 检查项 | 期望判据 | 状态 |
|---|---|---|---|
| GAT-01 | 配置完整性 | 生产必需 env 齐备；证书/CA 路径可达；缺失即拒启动 | NOT_VERIFIED |
| GAT-02 | 账本版本匹配 | 运行代码与库内账本版本匹配；不匹配拒绝启动或明确告警 | NOT_VERIFIED |
| GAT-03 | 历史库采纳门禁 | 历史库接入前通过结构/账本/行数核验；未核验不进入生产链路 | NOT_RUN |
| GAT-04 | 默认凭据清理 | 无固定默认管理员密码/默认 Token；初始账号经受控流程创建 | NOT_VERIFIED |
| GAT-05 | 启动自检 | 启动完成 DB 连通、关键表存在性自检；失败即退出 | NOT_VERIFIED |

## 8. 本机已完成的可验证项（隔离/静态，非生产）

| 项 | 结果 | 证据 |
|---|---|---|
| 健康/账本/迁移静态/治理相关单元测试（6 套件） | 138/138 通过，退出码 0 | `logs/03-health-ledger-migration-unit.log` |
| 关键 JS/CJS `node --check` 语法 | 10/10 退出码 0 | `logs/04-syntax-checks.log` |
| 部署/备份/回滚 shell `bash -n` | 11/11 退出码 0 | `logs/04-syntax-checks.log` |

> 上述仅证明基线代码在本机静态/隔离环境行为符合预期；生产实例上的账本、端点、启动门禁仍需授权后实测回填。

## 9. 本轮缺口与未验证项

- 发布候选基线、前后端版本一致性、产物追溯：**NOT_VERIFIED**。
- 账本 001/005~014 完整性、校验信息、结构漂移、回滚策略：**NOT_VERIFIED / NOT_RUN**。
- `/api/health`、`/api/health/ready` 实测响应与字段：**NOT_VERIFIED**。
- Fail-closed 启动门禁、越权拒绝、旁路写入、考核开关、503 受控降级：**NOT_RUN**（隔离演练）。
- 未连接生产实例、未执行迁移、未读取账本业务明细。

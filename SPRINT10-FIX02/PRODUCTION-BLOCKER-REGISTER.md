# SPRINT10-FIX02 生产发布阻断清单（PRODUCTION-BLOCKER-REGISTER）

- 基线：`integration/hse-sprint10-fix01` / `a77752dafbfe18e97ec55c18abd4d8563f9a12c8` / Tree `c7c6503077727de0336244f670ceda461468d858` / Parent `32f581b8ad9e33f25ba941eea20cefd477b3868c`
- FIX02 分支：`integration/hse-sprint10-fix02`（独立 worktree `E:\hse-sprint10-fix02`）；候选 HEAD `df821d396156e460ea20ac9ecc1107665945c193`，Tree `dbdf366de9869454a828e84269a7e65d86a2b701`，Parent `a77752dafbfe18e97ec55c18abd4d8563f9a12c8`
- 判定：`PASS_WITH_GAPS`（代码侧可关闭项已完成本轮可执行验证；生产审批仍被下列外部阻断项阻塞，不能判 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`）
- 状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`

| ID | 阻断项 | 责任方 | 当前证据/状态 | 所需材料/动作 | 关闭条件 |
|---|---|---|---|---|---|
| BLK-01 | 双底座权威 DDL、Schema 指纹、迁移账本未独立交付 | 双底座提供方 / DBA | `DUAL-BASE-SCHEMA-COMPATIBILITY.md`：全部缺，未自行造表 | 权威 DDL、schema 指纹文件、迁移账本记录、版本与签名/审批信息 | 与 FIX01/FIX02 候选逐项对照无差异，DBA 签字 |
| BLK-02 | `employee` 组织关系权威定义未确认 | 双底座提供方 / 人事数据责任方 | `ASSESSMENT-AND-EMPLOYEE-SCHEMA-CLOSURE.md`：仅候选/fixture；`employment_relation` 仍 fail-closed | `employee` 权威表结构、`employment_relation` 字段/约束/索引、迁移归属 | 权威定义到位并完成隔离 PG 真实迁移 |
| BLK-03 | 考核事件日志 `hse_assessment_event_log` 权威结构未确认 | 双底座提供方 | 同上：候选代码已保留降级与告警；未伪造表 | 权威事件日志 DDL、字段/索引/保留期、与月度考核服务契约 | 权威 DDL 到位、迁移账本登记、月度考核日志写入验证 |
| BLK-04 | 事故辅助表三张表定义未确认 | 双底座提供方 / DBA | `SCHEMA-COMPATIBILITY-REPORT.md` 列出代码依赖字段/外键/索引，等待权威 DDL | 三张表权威 DDL、外键/索引、迁移来源 | DBA 确认并合并到正式迁移 |
| BLK-05 | Outbox/Worker 契约、附件接口契约、事务边界与错误码未正式交付 | 双底座提供方 / 架构负责人 | 仅有候选实现与文档，缺少对方签署契约 | 契约文档、Outbox 表与 Worker 幂等键、附件存储接口、事务/错误码清单 | 契约签收并完成契约/集成测试 |
| BLK-06 | 生产只读盘点未由运维提供 | 运维 | `DBA-AND-OPS-PRODUCTION-READINESS.md` 为模板/只读命令；本轮未访问生产 | 脱敏只读盘点：Node/npm/Git/PG 版本、实际运行代码提交、Nginx/HTTPS、systemd/PM2、配置变量名称及缺失、迁移账本、磁盘/备份、H5/旧飞书直写入口、日志监控 | 运维回执与候选兼容性核对通过 |
| BLK-07 | 生产备份、隔离恢复与回滚未演练 | DBA / 运维 | 已提供步骤与命令模板；未执行任何生产/恢复写操作 | 最近可用备份、隔离恢复演练记录、回滚顺序与应用版本回退验证 | 演练报告签字，RPO/RTO 与回滚时间确认 |
| BLK-08 | 生产迁移执行审批未完成 | DBA / 生产审批人 | FIX02 未连接生产 PG、未部署、未迁移 | 权威迁移清单（FIX01 已固化 `sprint10-migration-manifest.json` 与 `run-sprint10-migrations.cjs`）、备份窗口、审批单 | 审批通过且按清单在隔离环境预演成功 |
| BLK-09 | 生产访问与配置变更边界 | 运维 / 业务负责人 | 本轮严格遵守禁止事项，未改 main/PR#7/生产 | 后续发布窗口、变更单、回滚联系人 | 生产发布审批会签 |
| BLK-10 | 非首批模块安全关闭状态未在生产核实 | 运维 / 业务负责人 | `FIRST-RELEASE-SCOPE-AND-SHUTDOWN.md` 已给出安全关闭方案；本轮未执行生产关闭 | Nginx 403/404、禁用路由/Worker/定时器、权限收口、旧直写入口核查回执 | 生产只读扫描确认无绕过 Express 的正式写入路径 |
| BLK-11 | 微信小程序/H5/飞书实时同步/COS 分阶段开放 | 业务负责人 / 双底座提供方 | 明确不在首批；需按阶段验收 | 阶段准入清单、安全关闭/开启审批 | 阶段验收通过后再开放 |`n| BLK-12 | hse_manager 直访 `/#/system/users` 仍渲染页面与“新增用户”按钮 | 开发 / 业务负责人 | 真实浏览器 E2E A17：接口 403、无数据、提示“权限不足”，但前端路由/按钮未隐藏；见 `PC-BROWSER-E2E-REPORT.md` | 前端路由 authority 守卫/按钮权限指令收口；明确 hse_manager 权限矩阵 | manager 直访系统管理被重定向或无权限页，按钮不渲染 |`n| BLK-13 | 候选隔离库 `GET /api/overview/cards` 返回 500（“数据库表不存在”） | 双底座提供方 / DBA | 浏览器 E2E 日志 2 次 500；未自行建表 | 权威概览卡表/视图定义或确认非首批页面数据源 | 隔离 PG 按权威 DDL 迁移后概览页无 500 |`n| BLK-14 | 候选 Vben 干净 clone 构建缺少 `.env*`（被 `.gitignore` 忽略） | 开发 / 运维 | `PC-BROWSER-E2E-REPORT.md`：本轮从工作区注入非秘密 `.env*` 后才生成 `VITE_GLOB_API_URL=/api` | 将 `.env.production` 纳入受控构建配置或 CI 显式注入 | 干净 clone 按冻结 lockfile 构建产物 `_app.config.js` 含 `/api` |

## 开发侧说明

- WP-A 浏览器联调发现并修复 5 个候选代码缺陷（默认首页路径、事故动态路由缺失、隐患创建多余 reviewerId、事故创建字段契约、三违 checkSource 必填），形成 FIX02 提交 `df821d396156e460ea20ac9ecc1107665945c193`。
- 所有本机写操作仅作用于隔离 PostgreSQL `127.0.0.1:55432/test_hse_fix01_e2e` 和隔离 worktree/work 目录。
- 不把本机 fixture 或候选 `server/sql/*.sql` 标记为权威 Schema。

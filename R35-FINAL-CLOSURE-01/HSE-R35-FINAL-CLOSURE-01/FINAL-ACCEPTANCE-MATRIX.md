# FINAL-ACCEPTANCE-MATRIX：R35 最终上线总控矩阵

> 状态只能取 `PASS` / `PASS_WITH_GAPS` / `BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` / `NOT_RUN`。本矩阵区分历史证据、本轮实际执行、外部待确认和未执行事项。

| 序号 | 事项 | 当前状态 | 本轮完成内容 | 缺少证据 | 责任方 | 是否需授权 | 上线阻断 |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | 主体架构 | PASS | 核验 FIX05 提交、Tree、Parent、分支与工作树；确认 FIX01–FIX05 技术候选与统一入口存在 | 无（架构候选已完成；不等于生产准入） | 技术负责人 / ChatGPT | 否 | 否（但整体仍受其他项阻断） |
| 2 | 前后端模块和交互 | PASS_WITH_GAPS | 复用 R35 本地隔离验证、FIX05 回归与静态检查；本轮未改业务模块 | 生产运行态与生产真实业务交互证据 | 用户 / 业务验收人 | 是 | 是（生产验证前） |
| 3 | PostgreSQL 数据底座 | PASS_WITH_GAPS | 核验 R35 本地 PostgreSQL 17.10 隔离库迁移、dry-run、账本与试点验证历史证据 | 生产实际 PG 版本、实例、角色、扩展、连接与权限只读核查 | DBA | 是 | 是（生产前） |
| 4 | 双底座迁移准备 | PASS_WITH_GAPS | 复核 001/059/060/061 迁移依赖、账本约束、重复执行保护与 rollback 限制，形成 DBA 确认材料 | BASE 权威 DDL、生产目标库现状、最小权限账号确认 | DBA / 业务负责人 | 是 | 是（生产迁移前） |
| 5 | 生产数据库迁移 | NOT_RUN | 本轮仅静态分析迁移脚本与历史隔离 dry-run，未连接生产、未执行生产 DDL/DML | 生产只读预检、备份验证、迁移审批、迁移执行与后检记录 | DBA | 是 | 是 |
| 6 | 历史文档风险 | BLOCKED | 只读核验 `docs/191副/_index.md:29` blame/历史元数据、文件哈希与同源扫描；保持 OPEN，未改原文、未输出明文 | 文档所有者分类确认、脱敏/处置授权、变更记录、同灵敏度复扫与统一入口复跑 | 文档所有者 | 是 | 是 |
| 7 | 测试账号轮换 | EXTERNAL_APPROVAL_REQUIRED | 形成 72 个引用文件盘点、轮换/验证/回退方案与最小授权清单；本轮未登录、未轮换 | 隔离测试环境账号轮换记录、验证结果、夹具固定测试身份参数化记录 | 测试管理员 | 是 | 是 |
| 8 | 生产 PostgreSQL 版本、角色和权限 | EXTERNAL_APPROVAL_REQUIRED | 制作 DBA 确认表与只读 SQL；生产参数全部标记 `NOT_CONFIRMED` | 生产 PG 版本/实例/连接/扩展、只读/迁移/应用角色与权限确认结果 | DBA | 是 | 是 |
| 9 | BASE 身份表权威 DDL | EXTERNAL_APPROVAL_REQUIRED | 梳理 001/059/061 对 `public.users(id)`、`public.employee(id)` 的依赖，形成 DDL 确认清单 | `public.users`/`public.employee` 权威 DDL、PK/唯一约束与类型/空值确认、数据一致性确认 | DBA / 业务负责人 | 是 | 是 |
| 10 | 生产备份和 RPO/RTO | EXTERNAL_APPROVAL_REQUIRED | 复核 R35 本地隔离恢复演练 PASS；形成生产备份核验表、RPO/RTO 模板与隔离恢复 Runbook | 生产备份位置/权限/保留/加密/异地副本/恢复责任人确认、生产 RPO/RTO 签字、生产备份验证记录 | DBA / 运维 | 是 | 是 |
| 11 | Docker 运行态 | NOT_RUN | 完成 Compose/Dockerfile/依赖/端口/卷/健康检查/重启策略静态审查；复用 Compose 静态解析 PASS | 生产或预发 Docker 运行态、容器健康、日志、端口/卷与配置注入核查证据 | 运维 | 是 | 是 |
| 12 | 部署门禁 | BLOCKED | 复核 deploy-preflight、precheck、静态语法与统一入口历史结果；复核回滚脚本静态动作 | 历史文档发现关闭；批准制品 SHA256；备份/迁移报告；生产授权文件；回滚脚本敏感副本整改或受控处置 | 用户 / 运维 / 文档所有者 | 是 | 是 |
| 13 | 健康检查 | PASS_WITH_GAPS | 审查 Compose healthcheck、healthcheck/smoke 脚本与失败停止条件；本地/静态准备齐备 | 生产部署后真实健康检查、核心 API 冒烟、业务验证与连续观察记录 | 运维 / 业务验收人 | 是 | 是（生产验证前） |
| 14 | 回滚能力 | PASS_WITH_GAPS | 复核 rollback-gate 10 类条件、rollback.sh/deploy.sh 语法与 `docker compose down` 不带 `-v` 的卷保护；识别敏感副本风险 | 回滚脚本敏感配置备份整改、隔离环境回滚演练、生产回滚联系人及授权流程 | 运维 / 发布负责人 | 是 | 是（生产使用前须关闭缺口） |
| 15 | DBA 和业务负责人确认 | EXTERNAL_APPROVAL_REQUIRED | 汇总 DBA 技术确认文件、业务负责人确认事项、文档/测试账号责任人边界 | DBA 签字确认的 PG/角色/BASE DDL/备份/RPO；业务负责人确认历史风险分类、测试轮换、业务验收口径 | DBA / 业务负责人 | 是 | 是 |
| 16 | 用户生产操作授权 | EXTERNAL_APPROVAL_REQUIRED | 形成 12 步上线顺序及每步授权点、前置条件、停止条件 | 每阶段书面生产授权、授权文件（如 `production_deploy_authorized=YES`）、执行窗口与回滚联系人确认 | 用户 | 是 | 是 |
| 17 | ChatGPT 最终独立验收 | NOT_RUN | 生成本轮收口证据包并等待独立审查 | ChatGPT 独立审查结论；上传公开包完成不等于验收通过 | ChatGPT | 否 | 是 |

## 汇总

- **PASS：** 主体架构（1 项）
- **PASS_WITH_GAPS：** 前后端、PG 数据底座、双底座迁移准备、健康检查、回滚能力（5 项）
- **BLOCKED：** 历史文档风险、部署门禁（2 项）
- **EXTERNAL_APPROVAL_REQUIRED：** 测试账号轮换、生产 PG 版本角色权限、BASE DDL、生产备份/RPO/RTO、DBA/业务负责人确认、用户生产操作授权（6 项）
- **NOT_RUN：** 生产数据库迁移、Docker 运行态、ChatGPT 最终独立验收（3 项）

**总体结论：技术准备材料可提交 ChatGPT 独立验收；R35 生产准入仍为 `BLOCKED`。** 任何前置条件不满足时，禁止进入后续上线步骤。
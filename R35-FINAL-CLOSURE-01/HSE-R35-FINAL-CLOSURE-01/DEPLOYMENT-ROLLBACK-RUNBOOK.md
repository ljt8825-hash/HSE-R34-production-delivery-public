# DEPLOYMENT-ROLLBACK-RUNBOOK：分阶段发布与回滚 Runbook

> 状态：**部署与切流 `BLOCKED`**；Docker 运行态 `NOT_RUN`。本 Runbook 仅制定方案，本轮未执行任何部署、重启、切流或生产回滚。所有阶段须逐阶段取得书面授权，任何前置条件不满足立即停止。

## 1. 回滚脚本静态安全审查

| 脚本/动作 | 静态事实 | 安全审查结论 | 生产前要求 |
| --- | --- | --- | --- |
| `deploy/deploy.sh` | 仅在 Docker 可用时构建/up；检查服务健康；`--down` 为 `docker compose down`（不带 `-v`） | 不主动删除 named volumes；但脚本依赖外部 Docker/环境变量，实际运行态未验证 | 隔离环境演练；生产执行需单独授权；禁止改成 `down -v` |
| `deploy/rollback.sh` 配置备份 | 回滚前执行 `docker inspect hse-frontend hse-backend hse-db` 保存到 `backups/rollback/pre_rollback_*.json`，并复制 `.env.production` 到 `backups/rollback/env_production_*.bak` | **高风险新发现：** `docker inspect` 输出可能包含环境变量秘密；`.env.production` 复制会落地明文生产秘密；备份目录权限、保留和清理未定义 | **阻断项：** 生产回滚使用前必须整改（移除/脱敏配置备份或改为加密/受控秘密存储、目录 0600、审计与过期清理），或由发布负责人/DBA 书面批准受控补偿方案；本轮未修改脚本 |
| `deploy/rollback.sh` 容器操作 | `docker compose down` 不带 `-v`，不自动删除 named volumes | 静态上不删持久化卷；但需确认实际 Compose 项目名/卷名与运行版本一致，且不执行数据库破坏性回滚 | 隔离环境实测卷保留；生产执行前 `docker compose config` 核对卷和项目名 |
| 数据库回滚 | 回滚脚本不做数据库自动回滚 | 避免自动执行不可逆 DDL；但应用代码回滚与新 Schema 兼容性需评估 | 与 DBA 迁移回滚方案联动；禁止用数据库自动 restore 覆盖生产 |
| `rollback-gate.sh` | 输出停止/回滚策略：`backup_unverifiable`、`db_connectivity`、`migration_failed`、`consistency_failed`、`health_failed`/`api_failed`/`business_unavailable`、`monitoring_abnormal`、`credential_leak`、`version_mismatch` 等 | 仅做判定/提示，不执行回滚；静态逻辑可作为门禁输入 | 发布负责人按真实信号决策；保留门禁日志 |
| `deploy-preflight.sh` | 静态门禁：批准 commit、clean worktree、artifact SHA256、production authorization marker、backup report PASS、migration report PASS、deploy/rollback bash syntax | 不覆盖 Docker 运行态或敏感副本风险；统一入口当前因历史 finding BLOCKED | 所有门禁真实 PASS 才继续；不得伪造报告/授权文件 |
| 本轮静态语法 | 14 个 shell 脚本 `bash -n` 全部 rc=0；7 个 `.cjs` `node --check` 全部 rc=0 | 只证明语法可解析，不证明运行态/回滚有效 | 仍须隔离运行演练 |

## 2. 分阶段发布清单

| 阶段 | 执行者 | 批准者 | 输入证据 | 成功条件 | 停止条件 | 本轮是否执行 |
| --- | --- | --- | --- | --- | --- | --- |
| P0 发布前检查 | 运维执行，发布负责人组织 | 用户/发布负责人；DBA 会签 | 批准 commit `7b4c55a...`、制品 SHA256、clean worktree、统一入口 PASS、历史 finding 关闭、测试账号轮换记录、生产授权签署、Rollback 脚本整改、隔离运行/回滚演练报告、备份报告、迁移报告、DBA 确认表、RPO/RTO 签字 | 全部门禁 PASS；无阻断；授权文件有效 | 任一证据缺失/不一致/历史 finding 未关闭/敏感副本未整改 → 停止，禁止部署 | 未执行（BLOCKED） |
| P1 数据库准备 | DBA | 用户 + DBA 负责人 | 生产只读预检结果、BASE DDL 确认、迁移脚本 SHA256、迁移账号权限、变更窗口、回滚方案、刚完成的已验证备份 | 目标库/角色/扩展/对象满足；迁移前检查 SQL 结果通过；备份 SHA/TOC/恢复验证 PASS | 版本/权限/DDL 不符、备份未验证、锁风险超阈值 → 停止，不执行迁移 | 未执行 |
| P2 应用部署 | 运维 | 用户/发布负责人 | P0/P1 PASS 证据、批准制品、受控秘密配置、Compose 配置校验、部署授权 | `deploy.sh` 构建/启动 exit 0；容器启动且健康检查通过；镜像摘要与批准一致 | 构建/启动失败、镜像不一致、秘密暴露、卷/端口异常 → 停止并进入回滚决策 | 未执行 |
| P3 健康检查 | 运维执行，DBA 配合 | 发布负责人 | P2 输出、容器 health、backend `/api/health`、DB 只读连接、日志/重启计数 | 全部容器 healthy；API 健康检查连续通过；DB 连接/只读查询正常；无 secret 泄露/重启循环 | 任一 healthcheck 失败、`api_failed`、`db_connectivity` 失败、日志异常 → 停止，禁止业务验证/切流 | 未执行（NOT_RUN） |
| P4 业务验证 | 业务验收人 + 运维 | 业务负责人/发布负责人 | P3 PASS、批准验证用例、测试/生产只读边界、验证数据准备 | 核心业务只读/冒烟用例全部通过；数据一致；无阻断缺陷；业务负责人确认 | `business_unavailable`、数据不一致、权限越界、阻断缺陷 → 停止并进入回滚决策 | 未执行 |
| P5 观察期 | 运维值班，DBA 值守 | 发布负责人 | P4 PASS、监控指标/日志/告警/错误率/延迟/重启/DB 健康基线 | 观察期内无停止条件；指标在阈值内；无 P1/P2 故障；备份/同步正常 | 监控异常、`consistency_failed`、`credential_leak`、`version_mismatch`、业务不可用 → 触发回滚决策 | 未执行 |
| P6 回滚决策/正式发布确认 | 发布负责人决策，用户批准；运维/DBA 执行 | 用户/发布负责人 | 观察期报告、rollback-gate 结果、回滚脚本整改验证、备份恢复方案、业务确认 | 观察期通过且签字 → 正式发布确认；或触发停止条件 → 按回滚方案执行并验证 | 任何停止条件触发不得宣称发布成功；回滚失败升级至 DBA/应急 | 未执行 |

> 阶段 P2/P3/P4/P5/P6 在本轮全部未执行；本表为授权后操作模板。

## 3. 发布前门禁清单（逐项打勾方可进入 P2）

- [ ] FIX05 基线 commit/Tree/Parent 与批准清单一致，制品 SHA256 一致；
- [ ] 统一验证入口真实复跑 PASS，历史文档 finding 已关闭且未降低扫描灵敏度；
- [ ] 测试账号轮换闭环完成，无生产账号/生产表被测试轮换触达；
- [ ] DBA 签字确认生产 PG 版本/角色权限/BASE DDL/迁移方案/回滚限制；
- [ ] 生产备份已验证可恢复，RPO/RTO 已签字，备份存储/权限/加密/异地确认；
- [ ] Docker 隔离运行验证通过（启动、健康、冒烟、卷、配置注入），生产运行态预检通过；
- [ ] 回滚脚本敏感副本风险完成整改/书面受控批准，隔离回滚演练通过；
- [ ] 生产发布窗口与每阶段授权、回滚联系人、监控告警值班确认。

## 4. 回滚执行原则（授权后）

1. 触发任一停止条件，由发布负责人汇总证据并决定是否回滚；涉及生产操作须用户单独授权。
2. 优先停止新增流量/切流（若已有切流），保护数据卷；应用回滚按批准版本执行 `rollback.sh`（整改版）；数据库是否需要回滚由 DBA 依据迁移版本、备份和不可逆风险单独决策。
3. 回滚后必须验证：容器健康、API 健康、DB 连接/对象状态、数据完整性、无秘密副本泄露；失败则升级应急联系人，不在生产上反复试错。
4. 任何回滚操作均记录操作人、时间、命令、退出码、证据和业务确认。
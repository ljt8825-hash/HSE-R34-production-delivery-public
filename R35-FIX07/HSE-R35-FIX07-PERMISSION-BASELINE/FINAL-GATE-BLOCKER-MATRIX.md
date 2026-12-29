# 最终上线门禁阻断矩阵（FIX07 复核）

> 状态取值：`PASS` / `PASS_WITH_GAPS` / `BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` / `NOT_RUN`。  
> 仅真实执行且可复核的证据可记为 PASS；模板、待签字表、历史结果或 stub 测试不得当作生产/运行态通过。  
> 生产准入门禁：**BLOCKED**。

| 序号 | 门禁事项 | 状态 | 本轮复核事实/已完成 | 缺少的真实证据/动作 | 责任方 | 上线阻断 |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | FIX05 历史唯一 finding `docs/191副/_index.md:29` | `BLOCKED` | 复用 FINAL-CLOSURE-01 只读结论：底层 OPEN；本轮未修改历史文档、未输出明文、未降低扫描灵敏度 | 文档所有者分类与处置授权、脱敏变更记录、同灵敏度复扫与统一入口复跑结果 | 文档所有者 | 是 |
| 2 | 测试账号实际轮换 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用 FINAL-CLOSURE-01 盘点/方案；本轮未执行轮换 | 隔离测试环境实际轮换记录、验证结果、回退记录、测试夹具参数化记录 | 测试管理员 | 是 |
| 3 | 生产 PostgreSQL 版本、角色和权限 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用 DBA 只读 SQL 模板；本轮未连接生产数据库 | 生产 PG 版本/实例/连接/扩展、角色最小权限只读核查及 DBA 签字 | DBA | 是 |
| 4 | BASE 身份表权威 DDL | `EXTERNAL_APPROVAL_REQUIRED` | 沿用 001/059/061 依赖梳理；无生产权威 DDL 新证据 | `public.users(id)`、`public.employee(id)` 权威 DDL、PK/唯一约束/类型/空值/一致性确认 | DBA / 业务负责人 | 是 |
| 5 | 生产备份与 RPO/RTO | `EXTERNAL_APPROVAL_REQUIRED` | 历史本地隔离恢复演练不等同生产；FIX07 未改备份策略 | 生产备份位置/权限/保留/加密/异地副本、恢复责任人、RPO/RTO 签字及验证记录 | DBA / 运维 | 是 |
| 6 | FIX06 历史文档 finding（`docs/191副/_index.md:29`） | `BLOCKED` | 与第 1 项同一事项，保持 OPEN | 同第 1 项 | 文档所有者 | 是 |
| 7 | Docker 隔离运行态 | `NOT_RUN` | 当前隔离环境 Docker=ABSENT；fake docker + Linux 真实权限故障注入完成 | 非生产 Docker daemon 下真实容器回滚、权限故障、卷保护、版本恢复记录 | 运维 / 发布负责人 | 是 |
| 8 | 回滚权限失败关闭整改（FIX07） | `PASS_WITH_GAPS` | `enforce_private_mode` fail-closed、chmod 后 stat 复验、失败清理/脱敏/不执行 compose down；Linux 43/43 PASS，FIX06 45/45 PASS | 真实 Docker daemon 运行态证据（见第 7 项）；原 FIX05 对象链恢复后重放确认 | 工程负责人 / 运维 | 是（运行态证据未补齐） |
| 9 | Git 基线对象链连续性 | `BLOCKED` | 原裸库缺失；候选 6 个对象库均不含原 FIX05 commit/tree/parent；保持快照基线 `bfdfa6c...`，未伪造原对象 | 原对象库可用备份/归档，或项目负责人明确接受重建快照基线及补丁重放 | 工程负责人 / 资产保管人 / 项目负责人 | 是（独立审查证据完整性） |
| 10 | DBA 和业务负责人确认 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用确认清单与责任边界；本轮未取得签字 | DBA 对 PG/角色/BASE DDL/备份/RPO 的签字；业务负责人对历史风险、测试轮换、业务验收口径的确认 | DBA / 业务负责人 | 是 |
| 11 | 用户逐阶段生产授权 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用阶段授权顺序与停止条件；本轮无任何生产授权 | 每阶段书面授权、批准 commit/制品 SHA256、执行窗口、回滚联系人、停止条件 | 用户 | 是 |
| 12 | 生产迁移/部署/切流/生产回滚 | `NOT_RUN` | 本轮严格保护边界：未连接生产库，未执行 SQL/DDL/迁移/写入、部署、重启、切流或生产回滚 | 前置门禁关闭后的生产预检、备份验证、迁移审批、部署授权、健康与业务验证记录 | DBA / 运维 / 用户 | 是 |
| 13 | ChatGPT 最终独立验收 | `NOT_RUN` | 已生成本 FIX07 公开脱敏交付包并等待独立审查；上传完成不等于验收通过 | ChatGPT 独立验收结论 | ChatGPT（独立验收方） | 是 |

## 汇总

- `PASS_WITH_GAPS`：回滚权限失败关闭整改代码级与 Linux 权限隔离实测（1 项，真实 Docker 运行态仍缺）。
- `BLOCKED`：历史文档 finding、Git 基线对象链连续性（2 项，其中历史文档事项在第 1/6 项重复列示以保持 FIX05/FIX06 追踪）。
- `EXTERNAL_APPROVAL_REQUIRED`：测试账号轮换、生产 PG 版本角色权限、BASE DDL、生产备份/RPO/RTO、DBA/业务确认、用户逐阶段授权（6 项）。
- `NOT_RUN`：Docker 隔离运行态、生产迁移/部署/切流/生产回滚、ChatGPT 独立验收（3 项）。

**生产准入结论：`BLOCKED`。** 不得因代码级修复完成或测试通过自动解除。
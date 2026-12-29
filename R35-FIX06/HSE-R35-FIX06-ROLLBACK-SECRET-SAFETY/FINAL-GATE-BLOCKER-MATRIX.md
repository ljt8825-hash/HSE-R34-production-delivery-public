# WP-D：最终上线门禁阻断矩阵（FIX06 复核）

> 状态取值：`PASS` / `PASS_WITH_GAPS` / `BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` / `NOT_RUN`。  
> 仅真实执行且可复核的证据可记为 PASS；模板、待签字表、历史结果或 stub 测试不得当作生产/运行态通过。  
> 生产准入门禁：**BLOCKED**。

| 序号 | 门禁事项 | 状态 | 本轮复核事实/已完成 | 缺少的真实证据 | 责任方 | 上线阻断 |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | FIX05 历史唯一 finding `docs/191副/_index.md:29` | `BLOCKED` | 复用 FINAL-CLOSURE-01 只读核验结论：底层 OPEN；本轮未修改历史文档、未输出明文、未扩大范围 | 文档所有者分类确认、脱敏/处置授权、变更记录、同灵敏度复扫与统一入口复跑结果 | 文档所有者 | 是 |
| 2 | 测试账号实际轮换 | `EXTERNAL_APPROVAL_REQUIRED` | 复用 FINAL-CLOSURE-01 盘点（72 引用文件）、轮换/验证/回退方案；**未执行轮换** | 隔离测试环境实际轮换记录、验证结果、测试夹具参数化记录 | 测试管理员 | 是 |
| 3 | 生产 PostgreSQL 版本、角色和权限 | `EXTERNAL_APPROVAL_REQUIRED` | 复用 DBA 确认表与只读 SQL 模板；生产参数仍为未确认；本轮未连接生产数据库 | 生产 PG 版本/实例/连接/扩展、只读/迁移/应用角色最小权限只读核查及 DBA 签字 | DBA | 是 |
| 4 | BASE 身份表权威 DDL | `EXTERNAL_APPROVAL_REQUIRED` | 复用 001/059/061 依赖梳理与 DDL 确认清单；无生产权威 DDL 新证据 | `public.users(id)`、`public.employee(id)` 权威 DDL、PK/唯一约束/类型/空值/数据一致性确认 | DBA / 业务负责人 | 是 |
| 5 | 生产备份与 RPO/RTO | `EXTERNAL_APPROVAL_REQUIRED` | 复用本地隔离恢复演练 PASS（历史隔离测试，不等同生产）；FIX06 未改备份策略 | 生产备份位置/权限/保留/加密/异地副本/恢复责任人确认、RPO/RTO 签字、生产备份验证记录 | DBA / 运维 | 是 |
| 6 | Docker 隔离运行态 | `NOT_RUN` | 当前主机无 Docker 命令；静态复核 Compose/rollback 卷保护；fake stub 逻辑测试通过 | 非生产 Docker 隔离环境真实回滚执行记录：正常/中断/配置失败/卷保护/版本恢复/日志备份扫描 | 运维 / 发布负责人 | 是 |
| 7 | 回滚安全整改（FIX06） | `PASS_WITH_GAPS` | `deploy/rollback.sh` 已移除全量 `docker inspect` 落盘与 `.env.production` 明文复制；改为白名单脱敏元数据；专项测试 45 项 43 PASS/0 FAIL/2 SKIP exit 0；未修改扫描灵敏度 | Linux POSIX 600/700 运行态权限实测；真实 Docker 隔离回滚演练；原 FIX05 私有对象库恢复后重放确认 | 工程负责人 / 运维 | 是（运行态证据未补齐前） |
| 8 | DBA 和业务负责人确认 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用 DBA 技术确认文件、业务负责人确认事项与责任人边界；本轮未取得签字或确认 | DBA 对 PG/角色/BASE DDL/备份/RPO 的签字确认；业务负责人对历史风险分类、测试轮换、业务验收口径的确认 | DBA / 业务负责人 | 是 |
| 9 | 用户逐阶段生产授权 | `EXTERNAL_APPROVAL_REQUIRED` | 沿用 FINAL-CLOSURE-01 阶段授权顺序与停止条件；本轮无生产授权、无生产操作 | 每阶段书面生产授权、批准制品 SHA256、执行窗口、回滚联系人、停止条件确认 | 用户 | 是 |
| 10 | Git 基线对象链连续性 | `BLOCKED` | 原私有裸库 `D:\hse-r10-r14-parallel-closure-01\repo.git` 缺失；以 FIX05 工作树重建快照基线（Tree `6775...`，非原 `ea918...`），候选 Parent 为快照基线而非原 `7b4c...`；详见 `GIT-BASELINE-DISCREPANCY.md` | 原私有对象库恢复/可用备份，或验收方明确接受重建快照基线与重放补丁；不得伪造原提交链 | 工程负责人 / 资产保管人 | 是（独立审查证据完整性） |
| 11 | 生产迁移与部署切流 | `NOT_RUN` | 本轮严格保护边界：未连接生产库、未执行 SQL/DDL/迁移/写入、未部署/重启/切流/生产回滚 | 生产只读预检、备份验证、迁移审批与报告、部署授权、健康检查与业务验证记录 | DBA / 运维 / 用户 | 是 |
| 12 | ChatGPT 最终独立验收 | `NOT_RUN` | 已生成本 FIX06 公开脱敏交付包并等待独立审查；上传完成不等于验收通过 | ChatGPT 独立验收结论 | ChatGPT（独立验收方） | 是 |

## 汇总

- `PASS`：无（本轮不将代码静态/专项测试直接标记为生产整体 PASS）
- `PASS_WITH_GAPS`：回滚安全整改代码级（1 项）
- `BLOCKED`：历史文档 finding、Git 基线对象链连续性（2 项）
- `EXTERNAL_APPROVAL_REQUIRED`：测试账号轮换、生产 PG 版本角色权限、BASE DDL、生产备份 RPO/RTO、DBA/业务确认、用户逐阶段授权（6 项）
- `NOT_RUN`：Docker 隔离运行态、生产迁移与部署切流、ChatGPT 独立验收（3 项）

**生产准入结论：`BLOCKED`。** 只有所有真实阻断事项均有可复核证据关闭并获得用户明确逐阶段授权后，才可重新评估生产状态；本轮不改变生产环境。
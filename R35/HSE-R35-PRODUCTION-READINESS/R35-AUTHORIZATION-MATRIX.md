# R35-AUTHORIZATION-MATRIX：授权矩阵

**当前总授权状态：** 未授权任何生产操作；生产准入 `NOT_READY`。  
**授权规则：** 每阶段授权独立、书面、限定范围与时间窗；阶段授权不自动延伸；无批准即视为拒绝。

| 授权项 | 是否必需 | 批准角色 | 允许范围 | 禁止事项 | 当前状态 |
| --- | --- | --- | --- | --- | --- |
| 阶段 1 生产只读预检 | 必需 | 用户（运维执行，DBA 提供只读账号） | 只读连接、版本/角色/磁盘/Compose/健康只读检查；设置 `R35_ALLOW_PRODUCTION_READONLY=YES` | 任何写操作、DDL、ACL、凭据读取输出 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 2 生产备份与有效性确认 | 必需 | 用户 + DBA | 执行生产备份、SHA256、隔离实例恢复验证 | 覆盖旧备份、恢复生产库 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 3 数据库变更授权 | 必需 | DBA + 用户/变更负责人 | 审核迁移 SQL、备份、回滚/恢复策略、窗口 | 在授权前执行迁移 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 4 生产 Migration | 必需 | 用户 + DBA | 按批准版本与顺序执行迁移、只读后检 | 自动重跑、回滚未批准、扩大权限 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 5/6 应用部署授权与执行 | 必需 | 用户/发布负责人 | 按批准 commit/制品部署 | 未批准版本、修改 main/PR #7、绕过门禁 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 7 健康/业务验证 | 包含在部署授权内 | 运维 + 业务验收人 | 只读健康检查与业务验证 | 写入生产业务数据（除非用户另行授权测试账号/数据策略） | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 8 观察期 | 包含在部署授权内 | 运维/值班 | 只读监控日志观察 | 擅自进入阶段 9 | `EXTERNAL_APPROVAL_REQUIRED` |
| 阶段 9 验收关闭 | 必需 | 用户/验收负责人 | 验收记录与关闭 | 未验收宣称生产 READY | `EXTERNAL_APPROVAL_REQUIRED` |
| BASE 身份表 DDL 权威确认 | 必需（迁移前置） | DBA | 确认 `public.users` / `public.employee` 权威基线及来源 | 假定仓库缺失 DDL 可直接空库迁移 | `EXTERNAL_APPROVAL_REQUIRED` |
| 数据库角色/权限最小化 | 必需 | DBA | 生产应用/迁移账号最小权限方案与核验 | 使用超级用户作为应用运行账号 | `EXTERNAL_APPROVAL_REQUIRED` |
| 凭据轮换 | 仅在泄漏/事件时 | 用户/安全负责人（DBA 协助） | 撤销/轮换受影响生产凭据 | 未经授权轮换 | 不适用（本轮未执行；见风险登记） |
| GitHub Actions/Workflow 权限 | 否（本轮不申请） | GitHub 管理员/用户 | 仅在明确需要且批准后 | 扩大 OAuth/Workflow 权限、运行生产部署工作流 | 未申请；保持现状 |
| 公开仓库 R35 目录上传 | 是（非生产操作） | 用户（本轮已明确要求） | 仅提交允许公开的 R35 文档、通用验证脚本、测试摘要、ZIP/SHA256；不包含业务源码/私密配置/凭据/数据库数据 | 覆盖历史 R34/R35 证据、推送私有业务代码 | 执行中（见公开回读报告） |
| 私有候选分支推送 | 视权限 | 仓库管理员/用户 | 本地 origin 可推送；GitHub 私有远端需权限 | 权限不足时绕过/强制推送 | 仅已推本地 origin；GitHub 私有候选未擅自推送 |

## 执行约定

- `R35_ALLOW_PRODUCTION_READONLY=YES` 与 `R35_ALLOW_LOCAL_TEST_DB=YES` 都是显式开关；不得默认或写入仓库配置。
- 生产授权申请必须附带：阶段号、候选 commit SHA、制品 SHA256、预检报告、备份报告、迁移报告、回滚方案、窗口与回滚联系人；缺项直接拒绝。
- 任何阶段失败后，重新申请下一阶段授权；不得沿用旧授权。
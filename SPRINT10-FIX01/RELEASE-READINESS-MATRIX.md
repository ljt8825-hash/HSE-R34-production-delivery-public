# RELEASE-READINESS-MATRIX（HSE-SPRINT10-FIX01）

- 基线：`integration/hse-sprint10-production-candidate` HEAD `32f581b8ad9e33f25ba941eea20cefd477b3868c`
- 独立候选分支：`integration/hse-sprint10-fix01`
- 判定：**`PASS_WITH_GAPS`**（未达到 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`；代码/隔离测试通过不等于生产审批通过）

## 1. 主体交付条件矩阵

| 条件 | 开发侧状态 | 证据/说明 | 生产审批影响 |
|---|---|---|---|
| Express 统一后端候选版本存在 | 可用 | FIX01 worktree 基于 Sprint-10 候选；本机 15811 候选 Express 健康 200 | 需与最终 commit 绑定 |
| PostgreSQL 正式业务底座迁移顺序/账本/回滚 | 隔离库 `PASS` | 11 条显式迁移 `--up` 两次幂等；失败回滚探针 `rollbackVerified=true` | 生产执行待 DBA 审批 |
| 隐患核心业务闭环 | Sprint-10 隔离 PG E2E 已有历史闭环记录；FIX01 浏览器逐步操作 `NOT_RUN` | 候选 API `/api/hazards`、`/api/hazards/stats` 200 且真实库 1 条已完成隐患 | 需候选 PC 构建浏览器重新闭环 |
| 事故、三违首批模块 | API `PASS`（只读查询/统计 200 且有真实记录）；浏览器事故入口 `BLOCKED` | `api-pc-endpoints.log`：`/api/accidents`、`/api/accidents/stats`、`/api/violations` 200；旧 dist 无 `/accidents` 路由 | 事故辅助三表权威 DDL 缺失 + 浏览器入口未验证 |
| 用户身份、角色权限与数据隔离 | API 层 `PASS`（部分） | admin 200；无 token/无效 token 401；manager 访问 `/api/core/users`、POST 创建用户 403，角色列表 200 | 需候选前端完整菜单/按钮级验证 |
| Outbox / 单向同步机制 | 未在本轮独立权威契约核对 | 仅 Sprint-10 历史交付记录（FIXUP02+FIX09 已合并）；本轮未取得独立 Outbox/Worker 契约交付 | `EXTERNAL_APPROVAL_REQUIRED` |
| 附件安全能力 | 未完成生产闭环验证 | 缺事故附件三辅助表权威 DDL、附件存储契约；飞书/COS 无测试凭据未发请求 | `EXTERNAL_APPROVAL_REQUIRED` |
| 备份、恢复、监控、回滚能力 | 隔离迁移回滚 `PASS`；生产备份/恢复/监控 `NOT_RUN`/`NOT_VERIFIED` | 生产只读盘点未访问；仅提供运维命令模板 | 运维/DBA 回执缺失 |
| PC 管理端浏览器级真实联调 | 部分 `PASS_WITH_GAPS` / 完整 `BLOCKED` | 旧 dist 完成登录、隐患列表、三违列表、用户/角色列表；候选 Vite 未成功启动；事故页 404；manager 登录跳转失败 | 必须完成后才能 READY |
| 双底座权威 Schema 接入 | 未完成 | 权威 DDL/Schema 指纹/账本/契约均未取得；未知对象 fail-closed | `EXTERNAL_APPROVAL_REQUIRED` |
| 生产环境兼容/配置/入口关闭 | `NOT_VERIFIED` | 未访问生产；仅本机 Node v22.23.2 + PG 17 隔离验证 | 运维回执缺失 |

## 2. 代码缺陷修复清单（开发可解决部分）

1. `hse_assessment_rule` / `hse_assessment_event_log` 迁移依赖顺序：已用显式 manifest 固定并隔离实测。
2. 可重复、失败停止、账本校验迁移执行器：已实现并测试（含重复执行幂等、失败回滚探针）。
3. `sql/sprint10_*.sql` 与 `server/db/migrations/` 关系：已纳入 manifest 并标明权威来源与状态。
4. 每迁移文件依赖/顺序/幂等/回滚策略/权威来源：manifest 已逐条登记。
5. 补列与候选定义一致性：隔离库后验存在（`hazards_checker_fixer=2`、`accidents_handler=3`、`violations_source_type=1`），权威性待确认。
6. 未知 Schema 对象 fail-closed：执行器不扫目录、不自动创建 manifest 外对象。

## 3. 最终十一问逐项回答

1. **主体系统哪些模块真实可用？** Express 统一后端、隔离 PG 迁移、认证/权限基础、隐患/事故/三违只读查询与统计在真实候选 Express + 隔离 PG 下可用；Vben PC 旧 dist 仅列表类页面部分可用，候选前端构建未跑通。
2. **隐患闭环是否真实通过隔离 PG E2E？** Sprint-10 历史隔离 PG E2E 有闭环记录；FIX01 本次未重跑完整浏览器逐步闭环，浏览器侧标记 `NOT_RUN`。
3. **事故、三违等首批模块是否真实可用？** API 列表/统计 200 且返回真实库记录；浏览器事故入口因旧 dist 无路由 `BLOCKED`，三违登记 UI `NOT_RUN`；事故辅助表权威 DDL 缺失。
4. **PC 管理端是否真实联调通过？** **否，未完整通过**。仅部分页面/API 实测通过，候选 Vben 构建与事故/闭环/退出/错误提示等未完成。
5. **双底座是否已接入权威 Schema？** **否**。未取得权威 DDL/Schema 指纹/迁移账本/Outbox 等契约，仅接入候选仓库定义并在隔离库验证。
6. **权限和员工身份是否正确？** API 层基础权限差异（401/403）实测正确；员工身份关联完整性、`employment_relation` 权威列与完整菜单/数据权限未验证。
7. **生产环境是否兼容？** **未验证**。仅本机 Node v22.23.2 + PostgreSQL 17 隔离环境通过；生产版本/配置/证书/进程均 `NOT_VERIFIED`。
8. **备份恢复和回滚是否具备可执行证据？** 隔离 PG 迁移失败回滚探针通过；生产备份/隔离恢复/应用回滚演练 `NOT_RUN`，仅命令模板。
9. **尚有哪些必须由外部解决的问题？** 双底座提供方：权威 DDL/Schema 指纹/迁移账本/事故辅助三表/员工组织关系/考核事件日志确认/Outbox-Worker/附件存储/事务错误码；DBA：生产差异比对、备份恢复、迁移审批；运维：生产只读盘点、备份演练、兼容确认、入口关闭；业务负责人：首批范围、事故/三违业务验收、非首批关闭确认。
10. **哪些功能可以在上线后完善？** 非首批模块（小程序、H5、飞书实时同步、COS）在安全关闭写路径后可分阶段开放；PC 完整浏览器自动化覆盖、展示样式/统计类非关键功能可后补，但不得绕过安全门禁。
11. **是否已经形成唯一生产候选版本？** 已形成独立 FIX01 候选分支/worktree 与提交（见 FIX01-FINAL-REPORT 的 HEAD/Tree/Parent），但尚未达到提交正式生产发布审批条件。

## 4. 严格权限遵守

未修改 `main`、PR #7、Sprint-10 基线分支历史、生产环境、生产数据库/环境变量/Nginx/systemd/飞书权限、G 工作区用户源码、D 盘原始小程序；仅在独立 worktree `F:\hse-sprint10\worktrees\sprint10-fix01`、隔离 PG `test_hse_fix01_*`、本机测试端口与证据目录操作。
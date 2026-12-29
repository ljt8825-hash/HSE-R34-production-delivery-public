# SPRINT09-EXTERNAL-DEPENDENCIES

## 1. 双数据底座任务需交付

| 依赖项 | 当前缺口 | 主体侧调用位置示例 | 阻塞影响 |
|---|---|---|---|
| 权威 PostgreSQL Schema 与版本指纹 | 仓库仅有局部迁移，无法复现完整业务库 | 全后端 | 核心业务 E2E 与迁移门禁 |
| `accidents` 闭环 DDL | 缺 `accident_attachments`、`accident_versions`、`accident_investigations` 及事故扩展列 | `server/services/accidentService.js` `REQUIRED_SCHEMA` | `/api/accidents` 503 |
| `hazards` 完整列与附件/版本关联 | 缺 `checker_id` 等业务列 | `server/routes/hazards/main.js`、hazard service/controller | 隐患创建与全流程 |
| `users` 扩展列 | 缺 `employee_id`、`is_deleted`、`is_locked` 等 | 移动端身份解析、用户管理 | `/api/mobile/v1/todos` 503、用户管理 |
| `roles` 定义与 `is_deleted` | 仓库 RBAC 定义与代码查询不一致 | `/api/core/roles` | 角色列表 500 |
| `sys_operation_log` 审计列 | 统一旧 Schema 与运行代码列名不一致 | `server/routes/audit.js` 等 | 审计写入失败（未关闭） |
| 考核/规则表 | 缺 `hse_assessment_rule`、`hse_org_unit` 等 | 三违、组织名称、考核 | 三违 `code=-1`、组织展示降级 |
| 完整迁移账本与执行顺序 | 多个 SQL 互相依赖/版本冲突，RBAC 种子失败 | `sql/`、`server/sql/` | 新环境不可复现 |
| Outbox/Worker/飞书同步契约 | 由双底座独立任务负责；本轮只读未改 | Worker/同步边界 | Docker/Worker 发布门禁 |
| 移动 v1 接口契约与联调数据 | 身份解析依赖上述 users 列；待办/巡查需真实数据 | `/api/mobile/v1/*` | 小程序内部使用 |

## 2. DBA / 运维需交付

- 生产数据库兼容性与 Schema 指纹只读核对结果。
- 备份/恢复演练、RPO/RTO 与回滚窗口。
- 生产秘密受控注入方案及执行记录（不得输出秘密）。
- Docker Compose 运行态验证环境与 Worker 独立健康检查验证。
- 正式环境配置、Nginx/API/Worker 启动顺序与发布后冒烟测试安排。

## 3. 用户/业务需确认

- 正式发布授权与维护窗口。
- 生产测试账号生命周期与轮换策略。
- `hse_manager` 之外的角色授权矩阵（尤其 `/api/core/users` 的 admin 范围）。
- 历史 finding 处置决策；原 FIX05 对象链限制的独立决策。

## 4. 本轮未做（按边界）

未连接生产数据库、未修改权威 Schema、未建 Outbox/Worker、未重做飞书同步、未执行历史数据迁移、未修改 D 盘现有小程序。
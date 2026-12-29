# SPRINT09-BUSINESS-MODULE-MATRIX

状态说明：PASS = 在隔离库真实调用通过；FAIL = 真实调用触发业务/ Schema 错误；NOT_RUN = 本轮未完成真实调用；EXTERNAL_BLOCKED = 权威 Schema/外部依赖缺失。

| 模块 | 页面/路由存在 | 后端接口存在 | 隔离库表/字段 | 真实读写结果 | 权限控制 | 自动化测试 | 结论 |
|---|---|---|---|---|---|---|---|
| 现场检查 | 仓库有相关 PC/小程序页面（静态核对） | 有 mobile v1/网格巡查相关路由 | 部分表缺失，未完整初始化 | NOT_RUN | 代码有认证中间件 | 不完整 | NOT_RUN |
| 隐患发现/登记 | 有 | `POST /api/hazards` 存在 | `hazards` 缺 `checker_id` 等列 | FAIL：200 + `column "checker_id" does not exist` | `requirePermission('hse:hazard:create')` | 单测存在 | FAIL（Schema） |
| 隐患列表/查询 | 有 | `GET /api/hazards` | 基础表可读 | PASS：200 `code=0` 空列表 | `requireHazardView` | 单测存在 | PASS（读） |
| 整改分派/反馈/复查/关闭 | 有 | `PUT /api/hazards/:id/{rectify,submit-review,review,close}` | 写入链路依赖完整 `hazards` 列 | NOT_RUN（被写入缺列阻断） | 分动作权限 | 单测存在 | NOT_RUN |
| 事故管理 | 有 | `GET/POST /api/accidents` 等 | 缺 `accident_attachments`、`accident_versions` | FAIL：503 `SCHEMA_NOT_READY` | 写入口 `admin/hse_manager` 门禁生效 | 单测存在 | FAIL（Schema） |
| 应急管理 | 静态有路由/页面 | `/api/emergency` 前缀本轮 404（实际挂载子路径需核对） | 未完整验证 | NOT_RUN | 未验证 | 部分 | NOT_RUN |
| 培训管理 | 仓库小程序有 training 页面 | `/api/training` 根路径 404（应用子路由） | `training_records`、`training_roster` 已建 | NOT_RUN | 未验证 | 部分 | NOT_RUN |
| 三违管理 | 有 | `GET /api/violations` | 缺 `hse_assessment_rule` 等 | FAIL：HTTP 200 `code=-1`（失败未如实映射 HTTP 状态） | 未完整验证 | 部分 | FAIL（Schema + 返回契约） |
| 人员管理 | 有 | `GET /api/personnel` | `personnel` 可读 | PASS：200 `code=0` | 已认证 | 部分 | PASS（读） |
| 组织管理 | 有 | 组织相关子路径未全部调用 | 缺 `hse_org_unit` | NOT_RUN | 未验证 | 部分 | NOT_RUN |
| 角色/权限 | 有 | `GET /api/core/roles`、`/api/core/users` | `roles` 缺 `is_deleted`；`users` 缺 `employee_id` 等 | roles 500；users 对 `hse_manager` 403（`adminOnly` 合法拒绝） | `hse_manager` 合法保留；`safety_manager` 未引入 | 单测存在 | FAIL（roles Schema） |
| 移动待办 | 有 | `GET /api/mobile/v1/todos` | `users.employee_id` 缺失 | FAIL：503 `IDENTITY_LOOKUP_FAILED` | 统一认证后身份解析 | 部分 | FAIL（Schema） |
| 考核/档案关联 | 有部分 | 子路由存在 | 缺 `hse_assessment_rule` 等 | NOT_RUN | 未验证 | 部分 | NOT_RUN |

## 角色与业务边界核实

- `hse_manager`：合法角色，已在合成账号登录与访问中验证；未见新增 `safety_manager`。
- `/api/core/users`：`adminOnly` 设计，`hse_manager` 403 属于权限控制生效，不是接口故障。
- AI 辅助边界：本轮未新增 AI 自动判定或自动关闭；合规状态仍由人工动作确认。
- 用户职责边界：未将一线整改职责迁移到管理端。
# Sprint-10 API 与权限矩阵

## 一、隔离实测接口矩阵

| 接口 | 身份 | HTTP | 业务 code | 实测结论 | 状态 |
|---|---|---|---|---|---|
| `POST /api/auth/login` | admin / hse_manager | 200 | 0 | 登录成功并签发 token | PASS |
| `GET /api/core/roles` | admin | 200 | 0 | 返回角色列表 | PASS |
| `GET /api/core/roles` | hse_manager | 200 | 0 | 返回角色列表 | PASS |
| `GET /api/core/users` | admin | 200 | 0 | 返回用户列表 | PASS |
| `GET /api/core/users` | hse_manager | 403 | 403 | 权限不足，adminOnly 设计保留 | PASS |
| `GET /api/hazards` | admin | 200 | 0 | 列表成功 | PASS |
| `POST /api/hazards` | admin | 200 | 0 | 创建成功，落库 discovered | PASS |
| `PUT /api/hazards/:id/rectify` | admin | 200 | 0 | 进入 processing | PASS |
| `PUT /api/hazards/:id/submit-review` | admin | 200 | 0 | 进入 pending_review | PASS |
| `PUT /api/hazards/:id/review` | admin | 200 | 0 | 复查通过 pass | PASS |
| `PUT /api/hazards/:id/close` | admin | 200 | 0 | 关闭 closed | PASS |
| `GET /api/hazards/:id` | admin | 200 | 0 | 重启后仍 closed | PASS |
| `GET /api/hazards?status=closed` | admin | 200 | 0 | 返回 1 条 | PASS |
| `GET /api/violations` | admin | 200 | 0 | 依赖补齐后恢复 | PASS |
| `GET /api/personnel` | admin | 200 | 0 | 空库列表成功 | PASS（空库） |
| `GET /api/mobile/v1/todos` | admin（未绑员工） | 403 | 403 | `EMPLOYEE_NOT_BOUND`，缺列错误已消除 | PARTIAL |
| `GET /api/accidents` | admin | 503 | `SCHEMA_NOT_READY` | 缺 `accident_attachments, accident_versions` | FAIL |

## 二、权限与数据隔离检查

- 合法角色保留 `admin`、`hse_manager`、`grid_inspector` 等既有角色；**未引入 `safety_manager`**。
- `hse_manager` 访问 `/api/core/users` 的 403 为设计预期，不放开。
- 隐患写操作使用事务内 `hazard_versions` 与 `sys_operation_log`，失败整体回滚；已实测 8 条版本记录、4 条操作日志。
- 数据隔离依赖 `hazards.responsible_dept_id`，本轮补齐列与索引，但在隔离库仅有单条无部门归属数据，未做跨组织行级隔离双用户 E2E，标记 `NOT_RUN`，列为上线前补测项。
- 端口隔离：所有测试/迁移/盘点/验证入口必须显式非 5432 端口；缺失、5432、越界、非法、双变量不一致均在数据库连接前失败（定向测试 57/57 PASS）。

## 三、剩余 API/权限风险

1. 事故接口因缺表 503，事故附件/版本对象未验证；
2. 移动待办需员工绑定数据后才能验证业务正确性；
3. 文件上传权限与 COS 安全未真实联调；
4. 跨组织、跨乡镇数据权限矩阵未完成双用户实测。
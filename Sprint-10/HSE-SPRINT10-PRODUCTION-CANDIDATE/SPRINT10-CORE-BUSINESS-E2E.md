# Sprint-10 核心业务 E2E 报告

## 一、环境与边界

- 隔离 PostgreSQL：`127.0.0.1:55432/test_hse_sprint10`
- 原生 Node.js Express：`PORT=15810`
- 使用合成测试账号：`admin`、`sprint10_hse_manager`（测试库已清理）
- 未连接任何生产库/生产服务

## 二、核心隐患闭环（PASS）

测试流程与真实响应（详见 `evidence/core-business-e2e.md`）：

| 步骤 | 接口 | 结果 |
|---|---|---|
| 隐患登记 | `POST /api/hazards` | `code=0`，id=1，status=`discovered` |
| 整改反馈 | `PUT /api/hazards/1/rectify` | `code=0`，status=`processing`，写入 rectification |
| 提交复查 | `PUT /api/hazards/1/submit-review` | `code=0`，status=`pending_review` |
| 复查 | `PUT /api/hazards/1/review` | `code=0`，reviewResult=`pass`，status=`pending_review` |
| 关闭 | `PUT /api/hazards/1/close` | `code=0`，status=`closed`，reviewResult=`pass` |
| 详情回读 | `GET /api/hazards/1` | status=`closed`，rectification 保留 |
| 已关闭列表 | `GET /api/hazards?status=closed` | total=1 |
| 履历/审计 | SQL 查询 | `hazard_versions=8`，`sys_operation_log=4` |
| 服务重启 | 重启 Express 后重新登录并 GET | 仍为 `closed/pass`，rectification 保留，数据一致 |

修复前失败证据：
1. `POST /api/hazards` 缺少 `hazards.checker_id`（v68 迁移未执行）；
2. 应用 v68 后仍缺 `hazards.responsible_dept_id`；
3. `rectify` 因 `sys_operation_log.user_id` 缺失事务回滚；
4. 补齐迁移后全链贯通。

## 三、其他模块验证

| 模块/接口 | 状态 | 实测结果 |
|---|---|---|
| `GET /api/core/roles` | PASS | admin/hse_manager 均 200 |
| `GET /api/core/users` | PASS | admin 200；hse_manager 403（adminOnly 保留） |
| `GET /api/violations` | PASS | 补齐迁移后 200 且 `code=0`，total=0 |
| `GET /api/personnel` | PASS（空库） | 200，空列表 |
| `GET /api/mobile/v1/todos` | PARTIAL / NOT_RUN（业务） | 不再缺列；无员工绑定返回 403 `EMPLOYEE_NOT_BOUND`，未做员工绑定后的待办 E2E |
| `GET /api/accidents` | FAIL | 503 `SCHEMA_NOT_READY`，缺少 `accident_attachments, accident_versions` |
| 事故管理 | FAIL | 同上，阻断首批上线 |
| 三违管理 | PASS（列表级） | 列表查询恢复；新增/整改闭环未做 E2E，列为上线前补测项 |
| 应急管理 | NOT_RUN | 未建立完整业务数据与 E2E |
| 培训管理 | NOT_RUN | 未做 E2E |
| 人员管理/组织管理 | PARTIAL | 人员列表 200 空库；组织/考核/档案未做完整业务 E2E |
| 文件上传 | NOT_RUN | 未验证 COS 凭据与上传链路，生产外部依赖阻断 |
| 数据库连接失败/重启恢复 | PASS（重启）；端口故障注入 PASS（定向测试） | 端口校验在连接前拒绝；服务重启数据一致 |
| 数据库备份恢复 | NOT_RUN | 本轮无生产备份恢复演练 |

## 四、结论

核心隐患闭环在隔离 PostgreSQL 上真实持久化贯通，可作为候选版本主要正向证据；但事故、应急、培训、移动待办业务、文件上传等尚未达到首批上线标准，不得以 HTTP 200 或代码修改替代业务验收。
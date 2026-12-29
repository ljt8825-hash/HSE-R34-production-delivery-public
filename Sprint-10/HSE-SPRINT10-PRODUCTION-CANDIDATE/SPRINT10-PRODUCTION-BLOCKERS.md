# Sprint-10 生产阻断清单

## P0 阻断（禁止进入正式发布审批）

1. **事故模块不可用**：`GET /api/accidents` 返回 503 `SCHEMA_NOT_READY`，缺 `accident_attachments`、`accident_versions`；仓库无这两张表的可执行建表 SQL，现有待审批迁移只补 `accident_rectifications` 与 `accidents` 字段，无法解除。
2. **双底座权威 Schema/接口契约未核验交付**：权威 Schema 指纹、完整 DDL、迁移账本、数据访问/Outbox/Worker/文件存储契约未由双底座工作线交付，无法证明主体系统与正式 PG 权威底座兼容。
3. **PC 管理端真实联调 `NOT_RUN`**：首批上线必须具备真实登录、权限、页面与隐患闭环联调证据，静态检查不能替代。
4. **微信小程序真实联调 `NOT_RUN`**：无微信开发者工具/真机；若纳入首批必须联调，若分阶段发布须用户/审批明确批准。
5. **备份恢复与回滚未验证**：生产备份、恢复演练、部署/迁移回滚均 `NOT_RUN`，属数据安全门禁。
6. **生产秘密/COS/外部服务未验证**：无法证明生产秘密注入、文件上传访问安全、飞书只读副本配置正确。

## P1 阻断/上线前必须补测

1. 移动待办真实员工绑定后的业务 E2E（当前仅验证缺列错误消除，403 `EMPLOYEE_NOT_BOUND` 为无绑定测试账号预期行为）。
2. 跨组织/跨乡镇数据权限双用户矩阵（`responsible_dept_id` 行级隔离）未实测。
3. 三违新增—整改—复查闭环未做真实 E2E（仅列表恢复 `code=0`）。
4. 应急、培训、档案、考核等模块未完成真实业务 E2E。
5. 文件上传/下载与访问权限未联调。
6. 生产运维回填脚本仍含 `DB_PORT || 5432` 默认回落，需在上线前单独评审，不能作为测试工具处理。

## 已解除的 Sprint-09 阻断

- 测试/验证入口端口绕过：已统一 `resolveTestPort()`，定向测试与全量 Jest PASS；
- `roles.is_deleted` 缺失、RBAC 菜单种子 INSERT 列数错误：已修复并在隔离库验证；
- `hazards.checker_id` 及 `responsible_dept_id/hazard_source` 缺失：已由既有 v68 迁移 + Sprint-10 幂等迁移补齐；
- `sys_operation_log` 审计列缺失：已补齐并实测隐患状态流转审计写入；
- `/api/violations` HTTP 200 `code=-1`：已定位 `source_type` 与考核规则依赖并修复至 `code=0`；
- `/api/mobile/v1/todos` 缺 `users.employee_id` 的 503：已补齐 auth schema 列，当前为 403 业务身份未绑定。
# WP-D：核实员工手机号与账号绑定关系

## 结论

**PASS_WITH_GAPS（真实微信联调外部待授权）。**

## 账号体系核实

- `users.username` 是独立账号字段（`sql/auth_schema.sql` 及 `routes/users.js`、`routes/auth.js`、`routes/system-mgmt.js` 的创建逻辑）；`users.phone` 与 `employee.phone` 是独立手机号字段，不能假设手机号等于 username。
- 企业现有账号可能采用手机号作为 username，也可能 username 独立、手机号保存在 `employee.phone`/`users.phone`。本轮修正绑定解析，而不是要求员工更换账号。

## 绑定解析实现

`server/routes/wechatAuth.js` 导出 `resolveBindUserByIdentifier(db, identifier)`：

1. 优先精确匹配 `users.username`（保留原 SQL 形态，兼容既有契约测试）；
2. 否则仅当输入为 `^1[3-9]\d{9}$` 手机号时，按 `employee.phone`（未删除）、`users.phone`、`users.employee_id` 解析唯一账号；
3. 员工手机号重复、账号重复、用户名账号与手机号账号冲突一律返回 409；
4. 非手机号且 username 不存在返回 401；不按姓名匹配，不凭手机号直接授予业务权限；
5. `/bind` 仍要求 bcrypt 密码验证，并调用 `resolveAuthenticatedEmployee(user.id)` 由服务端确定唯一员工身份；停用员工（`employee.is_deleted=true` 或 `users.is_active=false`）拒绝；
6. 微信身份与 HSE 业务身份保持分离。

小程序登录页输入框标签改为“绑定员工账号（手机号或账号）”，类型放宽为文本，未改其他页面。

## 验证结果

| 验证 | 结果 | 证据 |
|---|---|---|
| 新增单元测试 `fix01-employee-bind.unit.test.js` | 7 tests PASS（exit 0） | `evidence/logs/wp-d-employee-bind-test-final.log` |
| 真实隔离 PG 绑定负向：员工手机号重复 | HTTP 409，无绑定记录 | `evidence/logs/wp-d-binding-integration-final.log` |
| 真实隔离 PG 绑定负向：员工软删除 | HTTP 409 `EMPLOYEE_DELETED`，无绑定记录 | 同上 |
| 真实隔离 PG 绑定负向：用户名账号与手机号账号冲突 | HTTP 409，无绑定记录 | 同上 |
| 36 项 API 集成：密码错误、正常绑定（username 独立、手机号在 employee.phone）、停用账号、绑定冲突、未绑定 token 拒绝 | 36/36 PASS | `evidence/logs/wp-f-api-integration-final.log` |

## 未覆盖/外部阻断

- 真实微信 AppID/Secret 未授权，未执行真实 `wx.login` code2Session 联调；模拟登录路径已验证。真实联调标记 `EXTERNAL_APPROVAL_REQUIRED`。
- 员工 `leave_date` 到期未纳入原身份解析控制链，本轮未改动既有 `authenticatedEmployeeResolver`，停用以 `employee.is_deleted` / `users.is_active` 为准；如需按离职日期自动停用，应另行变更并补齐回归。

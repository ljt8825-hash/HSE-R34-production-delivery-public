# 操作人真实身份验证报告

## 1. 身份来源规则

| 写入入口 | 权威身份来源 | 缺失/非法时行为 |
|---|---|---|
| PC 隐患 create/update/remove/rectify/submitReview/review/close | `req.user.id` 存在且 `realName || username` 非空；`changed_by` 写 trim 后真实姓名/登录名（≤64 字符） | 返回 `-3`，不执行写入 |
| PC 附件上传 | 同上；`uploaded_by` 取真实姓名/登录名 | 返回 `403`，清理临时文件，不写附件/版本 |
| PC 附件删除 | 同上；不再固定 `admin`，不读请求体 `changed_by` | 返回 `-3`，不更新附件/版本 |
| 移动端 submit/assign/rectify/review | `actor.userId` 正整数且 `employeeName || username` 非空、非 `unknown/system` | 抛 `HAZARD_AUDIT_ACTOR_REQUIRED` |
| 风险点生成隐患 | 后端 `user.realName || user.username`；忽略 `body.changedBy/createdBy` | 返回 `-3`，不生成隐患/风险版本 |
| 版本存储层 `insertHazardVersion` | 强制 `requireVersionActor(changedBy)` | 抛 `HAZARD_VERSION_ACTOR_REQUIRED` |

## 2. 真实 PostgreSQL 验证结果

证据：`evidence/pg-func-results.json`、`logs/pg-func-raw.log`（退出码 0）。

- 请求体伪造字段被忽略：
  - `hazardService.create` 请求体传入 `changedBy:'伪造客户端操作人'`、`changed_by:'伪造操作人'`，实际版本操作人为 `张安环`。
  - 附件上传请求体传入 `uploaded_by:'client_forged_admin'`、`changed_by:'伪造人'`，实际附件 `uploaded_by=王安全`、版本操作人 `王安全`。
  - 附件删除请求体传入 `changed_by:'伪造人'`，实际版本操作人为 `李复核`，非 `admin`。
  - 风险点生成请求体传入 `changedBy:'伪造客户端'`，实际版本操作人为 `风险管理员`。
- 缺少 actor 全拒绝：
  - PC create/update/remove/rectify/submitReview/review/close 全部返回 `-3`；附件上传返回 `403` 且临时文件已清理；附件删除返回 `-3`。
  - 移动端四路径均抛 `HAZARD_AUDIT_ACTOR_REQUIRED`；`userId=null/0`、`employeeName=''`、`employeeName='unknown'` 均被拒绝。
  - 风险点生成返回 `-3`。
- 无虚假操作人：
  - SQL 校验新测试隐患对应 `hazard_versions.changed_by` 不存在 NULL、`admin`、`unknown`、`system`，计数为 0。
- 历史数据：
  - 旧数据中已有的 `admin` 等历史记录保持原样，未重写、未伪造。

## 3. 结论

`ACTOR_IDENTITY_INTEGRITY=PASS`。所有本轮涉及的新正式写入均要求后端认证后的真实业务身份；缺失即拒绝；客户端请求体字段不再作为权威身份；未再生成 `admin` 等占位操作人。

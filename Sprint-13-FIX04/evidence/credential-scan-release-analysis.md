# 公开证据包凭据扫描分析（Sprint-13-FIX04）

扫描对象：`release/Sprint-13-FIX04`（不含私有目录、数据库 dump、原始云盘点日志、任何真实秘密）。
扫描器：`scan-secrets.cjs`；原始结果：`evidence/credential-scan-release.json`、日志：`logs/credential-scan-release.log`。

- `totalFindings=1`，`SENSITIVE_ASSIGNMENT=1`，涉及文件 1 个：`logs/jest-full.log` 第 3950 行。
- 唯一命中内容为 Jest 测试标题中的**占位弱口令赋值字面量**（用例断言前端登录页不包含默认弱口令赋值；6 位纯数字占位，非真实账号/生产凭据，此处不复写该字面量）；按规则保留原始 Jest 日志、不删除、不掩盖命中，分类为**测试标题误报**。
- 未在公开包发现真实生产凭据、生产 IP/域名、数据库口令或私有密钥文件；`private/`、`fix04_iso.dump`、`cloud-readonly-inventory.log`、隔离 secrets 均未进入公开包。
- 该分类不代表生产凭据全部安全；生产 DB 用户层/历史泄露见 `deliverables/06_WP-E_CREDENTIAL_AUDIT.md`（`PARTIAL — EXTERNAL_BLOCKED`）。
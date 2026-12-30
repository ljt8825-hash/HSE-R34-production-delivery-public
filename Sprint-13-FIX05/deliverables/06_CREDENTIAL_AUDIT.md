# 06 WP-F 凭据风险核验

## 状态

`CREDENTIAL_AUDIT_STATUS = PARTIAL — EXTERNAL_BLOCKED`

## 本轮只读核验

1. 候选代码与公开交付包执行秘密扫描器 `scan-secrets.cjs`：`totalFindings=2`，均为 `SENSITIVE_ASSIGNMENT`，位于 `logs/jest-full.log` 与 `logs/jest-full-run1-failed.log` 的 Jest 测试标题中，扫描器已脱敏为 `pa***56`。核对为单元测试标题里的弱口令占位字面量，非生产凭据、非真实账号，不删除测试日志；记录为测试标题误报。结果文件 `evidence/fix05-public-secret-scan.json`。
2. 未在公开交付包放入 `private/`、隔离数据库 dump、原始云端盘点日志或隔离 secrets 文件；其中隔离测试账号/JWT/数据库口令来自本地 `F:\hse-sprint13-fix03\private\iso-secrets.json`，未复制到公开包。
3. 候选 `server/` 配置检查未新增硬编码生产数据库口令；`zod` 依赖修复不涉及凭据。
4. 沿用 FIX04 核验：生产旧 H5 环境文件中 4 个历史测试字符串 0 匹配；无法在本轮验证生产数据库角色是否复用历史测试口令、旧 JWT 密钥是否仍被旧 H5/Worker 使用、旧 H5 是否保留不必要高权限凭据，因为缺少生产只读数据库入口与生产环境文件授权读取。

## 风险判断与分批轮换方案（未执行，待审批）

按潜在泄露处理历史测试凭据：

- 第一批（低影响）：轮换仅用于测试/隔离环境的 JWT 密钥与测试账号口令；确认不影响生产。
- 第二批：轮换生产数据库应用角色口令与 JWT 密钥，先新增/并行接受新旧密钥窗口，观察旧 H5、Worker、PC/H5 客户端后，再撤销旧密钥；必须评估旧 H5 与 Worker 重启影响，不在本轮执行。
- 第三批：清理旧 H5 环境变量中不必要的高权限凭据；确认替代入口验证通过后再执行。

本轮未公开任何秘密值，未修改生产凭据，未扩大 Git 历史改写范围。

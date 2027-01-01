# 执行环境

- 代码 worktree：`F:\hse-preproduction-fix03\worktrees\code`
- 文档 worktree：`F:\hse-preproduction-fix03\worktrees\docs-fix02`
- 本机：Windows 11；Node.js v22.23.2；本地隔离 PostgreSQL 17.10 `127.0.0.1:55433`，数据目录 `C:\hse-fix03-pgdata`
- 测试库：`test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`
- 真实 POSIX 信号验证：Linux 云主机，Node v22.24.0，PostgreSQL 17.12（用户态临时二进制），数据库 `test_hse_fix03_safety`，最小 fixture schema（10 类表，列名与代码一致，非完整迁移 schema）
- 未连接生产 PostgreSQL、真实飞书或真实微信；未使用生产凭证。

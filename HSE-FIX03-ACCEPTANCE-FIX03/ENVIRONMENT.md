# 环境与版本

- 执行机（Windows）：Microsoft Windows 11 专业版 10.0.26300；Node.js v22.23.2；npm 10.9.8；本地隔离 PostgreSQL 17.10（127.0.0.1:55433）。
- 隔离测试库：`test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`（全部白名单，非生产）。
- 已有依赖：server `pg`、`jest 30.4.2`、`cross-env` 等；未新增依赖。
- Linux 云主机（仅真实 POSIX 信号/目录 fsync 针对性测试）：Node.js v22.24.0；PostgreSQL 17.12 用户态临时二进制；`pg 8.23.1`；`test_hse_fix03_safety` @ 127.0.0.1:55433，最小 fixture schema 10 类表（非完整迁移 schema）。
- 未使用真实生产数据库、生产账号、真实微信或真实飞书凭据。

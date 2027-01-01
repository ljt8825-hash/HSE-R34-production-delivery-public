# 测试与执行环境

- 执行日期：2027-01-01（Asia/Shanghai）
- Windows 执行机：Microsoft Windows 11 专业版，版本 10.0.26300，Build 26300
- PowerShell 7.6.4；Node.js `v22.23.2`（Windows）；`server/node_modules/jest` 30.4.2
- PostgreSQL 隔离实例：`127.0.0.1:55433`，`PostgreSQL 17.10 on x86_64-windows`（测试库 `test_hse_fix03_safety`、`test_hse_fix03_e2e`；非生产）
- 主要依赖版本（`server/package.json`）：`pg ^8.22.0`、`express ^4.19.2`、`jest ^30.4.2`、`supertest ^7.2.2`；直接 dependencies 21 项、devDependencies 13 项；本轮未新增依赖
- Linux 探针 VM：Node `v22.24.0`，hostname `vefaas-i5x0vxom-8a9bd3mrv5-dcrn1d81j8i974ivmsc0-sandbox`，工作目录 `/tmp/fix04-fsync`（仅执行目录 fsync 文件系统探针，不连接数据库）
- 代码工作树：`F:\hse-preproduction-fix03\worktrees\code-fix04`
- 公开证据工作目录：`F:\hse-preproduction-fix03\release\HSE-FIX03-ACCEPTANCE-FIX04`

无生产数据库、无真实生产账号/凭据、无收费云资源。

# 环境说明

- 代码工作区：`F:\hse-preproduction-fix03\worktrees\code`（候选分支 `integration/hse-preproduction-fix03-acceptance-fix01`）。
- Node.js v22.23.2；Windows；PostgreSQL 17.10 本机独立临时集群 `127.0.0.1:55433`，数据目录 `C:\hse-fix03-pgdata`。
- 测试库白名单：`test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`；Worker Mock 使用 `test_hse_fix03_outbox`。
- 未连接生产 PostgreSQL、生产飞书、微信生产凭证；未运行收费云资源或 GitHub Actions；未修改 main、PR #7/#8/#9、生产配置与 D 盘原始小程序。
- 真实微信、真实飞书、Vben PC UI 自动化均未执行（外部资源未授权/本轮范围限制）。

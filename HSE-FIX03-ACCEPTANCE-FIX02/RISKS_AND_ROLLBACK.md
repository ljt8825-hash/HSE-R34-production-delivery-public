# 风险、边界与回滚说明 — HSE-FIX03-ACCEPTANCE-FIX02

## 1. 已降低/关闭的主要风险

- **额外主键漏检**：结构指纹已双向比较主键，未经兼容映射的额外主键 fail-closed；破坏性测试证实 status 只读且对象/数据不变。
- **误删测试库原有数据**：清理改为持久化运行清单 + 逐条 ID/归属证明匹配，仅删除能证明属于本轮的记录；无法证明归属的记录保留并进入 `manual_review`。
- **强杀/中断遗留孤儿**：每次 seed 后持久化清单，提供幂等恢复 CLI（身份复核 + advisory lock + 事务回滚）；Linux 真实 SIGINT/SIGTERM 与 Windows SIGKILL 强杀恢复测试通过。
- **E2E 启动竞态**：DB-down 子服务改为有界轮询可达后请求，未放宽 fail-closed 断言。
- **静态审计漂移**：已重生成 T3 SQL 审计 JSON 并全量 Jest 通过。

## 2. 剩余风险与未验证项

- 真实微信 AppID/AppSecret/测试账号/开发者工具登录态/HTTPS 域名未提供：真实编译/登录/真机验收为 `NOT_RUN / EXTERNAL_BLOCKED`。
- 真实飞书测试租户/多维表格/最小权限凭证未提供：Worker 仅本地 HTTP Mock 16/16 通过，真实飞书同步为 `NOT_RUN / EXTERNAL_BLOCKED`。
- 培训、密码修改、任务办理及巡检/培训/任务 PC 跨端全链路真实 PG E2E 仍未覆盖（沿用 FIX01 缺陷 FIX02-D-008）。
- Linux 真实信号测试使用最小 fixture schema，不是完整迁移 schema；POSIX signal handler 在 Windows 本机无法用 TerminateProcess 等价验证，已如实披露。
- 未实际执行整机断电/重启恢复演练，以 SIGKILL 强制终止子进程模拟孤儿恢复路径。
- 未执行 Vben PC 构建/UI 自动化；小程序 vendored 微信 typing 仍 1 条错误。
- 结构指纹未对真实生产数据库执行审计；本轮未触碰生产。

## 3. 安全边界声明

未修改 `main`；未合并/更新 PR #7/#8/#9；未写入/迁移/部署生产数据库或服务；未修改生产 Nginx/systemd/配置/密钥；未修改生产飞书权限；未覆盖 `D:\WeChatProjects\miniprogram-1`；未使用真实员工账号联调；未创建收费云资源；未触发 GitHub Actions。未宣布内部试用 READY 或生产 READY。

## 4. 回滚说明

- **代码回滚**：独立分支 `integration/hse-preproduction-fix03-acceptance-fix02` 基于 FIX01 固定基线；如需撤回本轮，仅需将候选引用恢复到固定基线 `185664022a66bbd6d9e0779c07ea937e61529f42` 或丢弃本分支，不影响 FIX01/main/生产。
- **数据库**：本轮仅操作本地隔离测试库（`127.0.0.1:55433` 白名单库），无生产 DDL/DML；测试库可从本地迁移重建，无需生产回滚。
- **清理工具**：恢复 CLI 对无法证明归属的数据不自动删除；如出现 `manual_review`，停止自动处理，人工核对清单 `preservedUncertain` 后按审批处置。回滚代码不影响已清理的测试数据，但运行旧版脚本前必须确认其白名单/清单版本兼容。
- **文档与证据**：仅追加/覆盖本任务目录 `HSE-FIX03-ACCEPTANCE-FIX02/` 与文档分支 `docs/hse-fix03-acceptance-fix02`；未修改 FIX01 公开证据目录。

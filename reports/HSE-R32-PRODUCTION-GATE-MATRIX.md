# HSE-R32 生产准入门禁矩阵

- 总体状态：`PASS_WITH_GAPS`
- 生产准入：`NOT_READY`
- 说明：`PASS` 仅代表该门禁在本轮范围内有真实证据；外部技术依赖与生产操作未执行项不得视为通过。

| # | 门禁项 | 状态 | 证据 | 说明 |
|---|---|---|---|---|
| 1 | 扫描器大写下划线字面量漏报封闭 | PASS | `scripts/ci/secret-scan.mjs`、`evidence/r32/logs/r32-secret-scan-tests.log` | 删除 `UPPER_CASE_WITH_UNDERSCORES` 整类豁免；仅整值明确变量引用/严格占位符放行 |
| 2 | 扫描器正反向测试 | PASS | `evidence/r32/logs/r32-secret-scan-tests.log` | 110/110 通过，0 失败；含 R32 正向 6 组、反向 1 组，明文不回显 |
| 3 | 当前候选全量扫描 | PASS | `evidence/r32/credentials/r32-candidate-scan.json` | 0 findings，exit 0，7048 文件，72,538,539 bytes |
| 4 | 公开交付最终远端全量扫描 | PASS | `release/HSE-R32-REMOTE-VERIFICATION.json > publicCredentialScan` | 唯一权威；最终远端克隆扫描 0 findings，具体文件数/字节数/时间/退出码见该 JSON |
| 5 | 扫描阶段差异校准 | PASS | `evidence/r32/credentials/r32-r31-evidence-reconciliation.json` | 解释 R31 三份记录不同对象阶段；R31 classification 过期值不沿用 |
| 6 | R31 测试数 88/90 校准 | PASS | `evidence/r32/credentials/r32-credential-classification.json` | R31 日志真实 90/90，R32 实际 110/110；历史文件不改写 |
| 7 | 唯一隐患主表 `public.hazards` | PASS | `evidence/r32/wp-b/r32-wpb-master-table-and-w5-recheck.json` | `HAZARD_ALLOWED_MASTER_TABLES=['hazards']`；`raw !== 'hazards'` fail-closed |
| 8 | 生产模板写入开关保持关闭 | PASS | 同上；三个 env 模板 | `HAZARD_MASTER_TABLE=hazards`，`HSE_HAZARD_WRITE_ENABLED=false` |
| 9 | `verify-w5-runtime.js` 默认密钥清理 | PASS | `server/scripts/verify-w5-runtime.js`、`evidence/r32/logs/r32-syntax-and-w5-runtime.log` | 仅从 `D_LINE_JWT_SECRET` 读取；缺失 exit 2；非测试库 exit 2；旧默认密钥说明已删除 |
| 10 | 启动脚本默认数据库口令回退 | PASS | `docker-entrypoint.sh`、`evidence/r32/credentials/r32-candidate-scan.json` | 移除 `${DB_PASSWORD:-postgres}`；未设置 `DB_PASSWORD` 即 fail-closed |
| 11 | 测试夹具明确假值 | PASS | 5 个测试脚本/夹具改动；候选扫描 0 findings | 大写下划线假令牌统一 `TEST_ONLY_*`；无真实凭据 |
| 12 | 统一 PG 隐患闭环/附件/版本/提醒 | PASS（沿用 R30/R31 未受影响证据） | R31 报告与定向 Jest 47/47；本轮无业务运行时改动 | 本轮未重复未受影响 E2E |
| 13 | 跨属地权限、PG fail-closed、无飞书回退 | PASS（沿用 R30/R31 未受影响证据） | `evidence/r30`、`evidence/r31` | 本轮无相关运行时代码改动；未重跑 |
| 14 | 生产凭据实际轮换 | NOT_EXECUTED_EXTERNAL_DEPENDENCY | `reports/HSE-R32-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md` | rotatedCredentials=0；旧失效/新可用均未验证；不得标记关闭 |
| 15 | Git 历史凭据保留审计不重写 | PASS | R29 盘点、R32 分类 JSON | 当前树已脱敏/假值；历史提交保留 |
| 16 | 私有代码候选 GitHub 推送 | EXTERNAL_TECHNICAL_DEPENDENCY | `evidence/r31/ci/r31-private-code-push-attempt.log`、`evidence/r32/ci/r32-private-scope-check.log` | 缺 `workflow` scope，不重复无效推送、不强推、未伪造 |
| 17 | 私有文档证据分支推送 | PASS | `evidence/r32/ci/r32-docs-push.log`、远端 API 回读 | `docs/hse-r32-closure` 推送并回读核验 |
| 18 | 公开交付仓库完整源码/证据/ZIP | PASS | `release/HSE-R32-MANIFEST.json`、`release/HSE-R32-REMOTE-VERIFICATION.json` | 逐文件 Blob SHA/大小/SHA256、ZIP 解压内容与 SHA256 核对 |
| 19 | 公开仓库后续验证记录同步 | PASS | `evidence/r32/release/r32-public-remote-final-readback.json` | 区分快照提交与加入验证记录后的最终 HEAD/Tree |
| 20 | GitHub Actions 真实成功 run | EXTERNAL_TECHNICAL_DEPENDENCY | 六个 workflow 静态核对；权限/计费未恢复 | 未伪造成功 |
| 21 | Actions 故意失败阻断 run | EXTERNAL_TECHNICAL_DEPENDENCY | 同上 | 未执行，不伪造 |
| 22 | 小程序真机验证 | EXTERNAL_TECHNICAL_DEPENDENCY | 既有 R30 开发者工具预览证据；D 盘项目只读盘点 | 无登录/真机条件，未伪造真机通过 |
| 23 | 备份恢复与隔离 PG 证据复核 | PASS（沿用 R30/R31） | `evidence/r30/backup`、`evidence/r31/backup` | 本轮未改动备份/恢复流程；未重跑恢复 |
| 24 | 正式 PG schema/迁移、回滚、生产 ACL | NOT_READY | 仅隔离验证与准备方案 | 未操作 `safety_dashboard`、未执行正式迁移、未部署生产 |
| 25 | 生产可用判定 | NOT_READY | 全部门禁汇总 | 外部依赖与生产轮换未完成，不得宣布生产 READY |

## 外部依赖清单

1. GitHub OAuth `workflow` scope 与 Actions 计费/权限恢复（私有代码分支推送与真实 CI 成功/失败阻断测试）。
2. 项目所有者授权的生产凭据轮换（生产 PostgreSQL、管理员账号、JWT、Worker、飞书、WPS、COS、微信等），以及旧凭据失效/新凭据可用验证。
3. 微信开发者工具登录态与真机环境。
4. 正式生产迁移窗口、生产 schema/ACL、部署与回滚审批/执行。
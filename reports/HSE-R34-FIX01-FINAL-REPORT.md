# HSE-R34-FIX01 独立验收问题合并修复报告

## 1. 固定基线与状态

- 状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产准入：`NOT_READY`
- 生产操作：未部署、未迁移、未切流、未修改生产数据库/配置/密钥/账号/ACL，未执行真实生产备份恢复；未修改 main、历史 PR #7、GitHub Actions workflow。
- 固定基线（R34 候选）：分支 `integration/hse-r34-production-candidate`，HEAD `02d7129d8822f31d470669d9974e9408ad7c26f0`，Tree `685fa794db0c1fb9757d5e7f6fd01df4c3df8f2a`，Parent `a53bd9c3f6df47f0f1280e180d627d169794d59d`。
- 修复代码分支：`integration/hse-r34-fix01-acceptance`
  - 本地 HEAD：`0d38235fd8740107b8765e20ecec4cc12e338e12`
  - Tree：`01708b6c70bfe1948dfe9b680d3e6adcbdd751d3`
  - Parent：`02d7129d8822f31d470669d9974e9408ad7c26f0`
  - 已推送至本地 origin `D:\hse-r10-r14-parallel-closure-01\repo.git`（`[new branch]`），并设置上游 `origin/integration/hse-r34-fix01-acceptance`。GitHub 私有候选仓库未配置为当前工作树 origin；未向 GitHub 私有候选强推或伪造推送成功。
- 文档分支：`docs/hse-r34-fix01-acceptance`（从 R34 文档分支 `docs/hse-r34-closure` 增补，不覆盖既有 R34 报告与证据）。

## 2. WP-A：占位符严格匹配修复

文件：`scripts/ci/secret-scan.mjs` 的 `isPlaceholder()`。

- 删除原先“任意位置出现词段即豁免”的模式；改为整值匹配或从字符串开头匹配的明确前缀。
- 允许整值：`CHANGE_ME`、`PLACEHOLDER`、`REDACTED`、`TEST_ONLY`、`DO_NOT_USE`、`NOT_A_SECRET`、`E2E_ONLY`、`LOCAL_ONLY`（含 `-`/`_` 变体）。
- 允许起始前缀：`TEST_ONLY_`、`test-only-`、`CHANGE_ME_`、`CHANGE-ME_`、`REDACTED_`、`PLACEHOLDER_`、`DO_NOT_USE_`、`NOT_A_SECRET_`、`E2E_ONLY_`、`LOCAL_ONLY_`、`UNIT_TEST_ONLY_`、`LOCAL_TEST_ONLY_`（大小写不敏感、必须从字符串开头匹配）。
- 未重新引入 `SAMPLE/FAKE/MOCK/DUMMY/EXAMPLE` 宽泛豁免；未扩大文件、目录、注释、Markdown、测试文件排除范围。
- 新增正向测试：`TEST_ONLY`/`CHANGE_ME`/`PLACEHOLDER` 嵌入凭据、Unicode 混合凭据内嵌 `TEST_ONLY`、`REDACTED`/`DO_NOT_USE` 嵌入凭据；均要求发现凭据且输出脱敏。
- 新增反向测试：整值合法占位符、`TEST_ONLY_` 起始前缀夹具、环境变量引用、普通中文说明/UI 文案；均要求无误报。
- 既有 R34 测试夹具中内嵌 `TEST_ONLY` 的旧写法已按新策略迁移为 `TEST_ONLY_` 起始前缀，测试项数量与语义保留。全量扫描同时暴露 21 个历史测试/证据脚本中的旧式无前缀测试夹具，已仅将其测试夹具字面量规范为 `TEST_ONLY_` 起始前缀（未改业务逻辑、路由、JWT、登录、权限或数据库 schema）。

## 3. WP-B：敏感字段 URL 判断优先级修复

文件：`scripts/ci/secret-scan.mjs` 的 `shouldSkipValue()`。

- 删除“只要字段名以 `_URL/_URI/_ENDPOINT` 结尾就跳过”的优先级；敏感凭据字段（`PASSWORD/SECRET/API_KEY/TOKEN/JWT` 等）带 URL 后缀时不再自动跳过。
- 普通 `API_BASE_URL`、`SERVICE_URL` 等非敏感 URL 字段继续正常通过；已知非凭据端点配置 `WPS_TOKEN_URL` 保留普通 URL 豁免。
- 敏感 URL 值继续由全局规则检查 URL userinfo、敏感 query 参数；不删除既有 URL 检测规则，PostgreSQL URI、环境变量引用、模板变量反向测试保持通过。
- 新增测试覆盖：`DB_PASSWORD_URL`、`API_KEY_URI`、`JWT_SECRET_ENDPOINT` 敏感字段 + URL 后缀组合（均检出且脱敏）；敏感 URL query；URL userinfo；普通 URL 字段；模板变量和环境变量引用反向无误报。

## 4. WP-C：四个备份/恢复脚本环境变量修复

涉及：`server/scripts/backup.sh`、`server/scripts/restore.sh`、`deploy/backup-db.sh`、`deploy/cron-backup.sh`。

- 统一优先级：非空运行环境变量 `DB_PASSWORD` 优先；未注入时再从对应环境文件读取（server 脚本读取 `.env`；deploy 脚本读取 `.env.production`，`cron-backup.sh` 依次 `.env.production`、`.env`）。
- 读取环境文件不再先把已注入的环境变量覆盖为空；环境文件中密码为空也不会覆盖非空运行环境密码。
- 两处来源均无有效密码时 fail-closed（exit 1）；`cron-backup.sh` 的 `exec` 与 `run` 模式均在 Docker/数据库工具调用前校验密码，缺失凭据时数据库工具调用次数为 0。
- 未改变数据库地址、端口、用户、库名、备份路径、保留策略与恢复流程；不打印密码、不写日志；`PGPASSWORD` 仅用于必要子进程环境传递（`backup.sh`/`restore.sh` 导出给 `pg_dump`/`pg_restore`/`psql`；`deploy` 脚本通过 `docker exec -e PGPASSWORD=...` 传递），不写入文件或 Git。

新增隔离测试脚本：`scripts/ci/test-backup-script-env.sh`，使用 PATH stub/mock 隔离 `pg_dump`/`pg_restore`/`psql`/`docker`，不连接真实数据库。对每个脚本覆盖 A~G：

- A 仅运行环境注入密码、无环境文件：exit 0，密码传递匹配。
- B 运行环境注入密码、环境文件存在但无 `DB_PASSWORD`：exit 0，运行环境密码优先。
- C 运行环境未注入、环境文件有有效密码：exit 0，环境文件密码回退成功。
- D 运行环境与环境文件均无密码：exit 1。
- E 环境文件密码为空、运行环境有有效密码：exit 0，使用运行环境密码。
- F 缺失凭据时数据库工具调用次数 = 0：通过（四个脚本均为 0）。
- G 日志与测试输出不含密码明文：通过（累计 A~F 输出与 stub 调用日志检查）。

隔离行为测试结果：`tests: 56, passed: 56, failed: 0`。

## 5. 统一回归结果

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| R34 原有扫描器测试保留 | 168 项全部保留并通过 | `evidence/fix01/logs/fix01-secret-scan-tests.log` |
| 新增扫描器测试 | 37 项（205 - 168），全部通过 | 同上（总计 `tests: 205, passed: 205, failed: 0`） |
| 扫描器完整测试 | 205/205 通过，exit 0 | 同上 |
| 四脚本隔离行为测试 | 56/56 通过，exit 0 | `evidence/fix01/logs/fix01-backup-env-tests.log` |
| Shell 语法检查 | 6/6 PASS（4 脚本 + 2 测试脚本） | `evidence/fix01/logs/fix01-bash-syntax.log` |
| Node 语法检查 | PASS（`node --check scripts/ci/secret-scan.mjs`，exit 0） | `evidence/fix01/logs/fix01-node-syntax.log` |
| 候选全量扫描 | 0 findings，exit 0，7049 文件 / 72,565,538 bytes | `evidence/fix01/credentials/fix01-candidate-scan.json` |
| 全部 Compose 文件静态解析 | 4/4 通过（PyYAML） | `evidence/fix01/wp-b/fix01-compose-static-check.json` |
| 4 个备份/恢复脚本静态检查 | 4/4 通过（bash -n + 凭据优先级/fail-closed/无明文输出检查） | 同上 |
| diff 业务/schema 范围检查 | 28 文件（7 核心修复文件 + 21 测试/证据夹具规范化），业务服务/路由/JWT/登录/权限/schema 变更 0 | `evidence/fix01/wp-b/fix01-diff-check.json` |
| R30/R31 全量 E2E | 按任务要求未重复执行 | 不适用 |

## 6. 交付与公开仓库

- 代码与测试：`integration/hse-r34-fix01-acceptance` 提交完整源码、测试、日志、修复前后差异（`release/fix01-changes.patch`）、ZIP、SHA256SUMS、远端回读验证。
- 公开交付仓库：`ljt8825-hash/HSE-R34-production-delivery-public`（基于既有历史增量更新，不 force push、不重写历史；公开快照不冒充私有候选分支）。
- 公开仓库远端坐标与回读结果：见本报告第 7 节及 `evidence/fix01/release/fix01-public-remote-final-readback.json`、`release/HSE-R34-FIX01-REMOTE-VERIFICATION.json`。

## 7. 公开仓库回读与逐文件核验

（待公开快照推送后回填最终远端 HEAD/Tree、文件数、ZIP/SHA256SUMS 匹配与远端克隆核验结果。）

## 8. 最终问题回答

1. **占位符嵌入词段是否不再绕过扫描？** 是。`TEST_ONLY`、`CHANGE_ME`、`PLACEHOLDER`、`REDACTED`、`DO_NOT_USE` 内嵌普通真实凭据不再豁免，正向测试均检出并脱敏。
2. **敏感字段 URL 是否不再被 URL 后缀规则跳过？** 是。`DB_PASSWORD_URL`、`API_KEY_URI`、`JWT_SECRET_ENDPOINT` 命中敏感字段且 URL 值均被检出；普通 `API_BASE_URL`、`SERVICE_URL` 仍通过。
3. **四个脚本是否都支持环境变量注入？** 是。四个脚本均支持非空运行环境 `DB_PASSWORD` 优先、环境文件回退，隔离测试 A/B/C/E 均通过。
4. **缺少凭据时数据库工具调用是否为 0？** 是。四个脚本在场景 D/F 中数据库工具调用次数均为 0，且 exit 1 fail-closed。
5. **R34 原有 168 项测试是否保留？** 是，168 项全部保留并通过；完整测试现为 205 项（新增 37 项）全部通过。
6. **新增测试总数和通过数？** 扫描器新增 37 项全部通过（205/205）；WP-C 隔离测试 56 项全部通过。
7. **是否出现业务代码或数据库 schema 意外变更？** 否。28 个变更文件中 7 个为核心修复/测试文件，21 个为测试/证据夹具前缀规范化；业务服务、路由、JWT、登录、权限、数据库 schema、Compose、Dockerfile、workflow 均无变更。
8. **公开交付是否完整回读？** （待公开快照推送与远端克隆回读后回填。）

## 9. 固定回执

- 完成状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产状态：`NOT_READY`
- 本轮只修复独立验收发现的代码问题，不执行任何生产操作。

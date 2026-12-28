# R35-PRECHECK-PLAN：生产环境只读预检体系

脚本：`scripts/r35/precheck.sh`，输出 `precheck-summary.json`、`secret-scan.json`、`deploy-files.sha256`、`compose-check.txt`。  
模式：`static`（默认）、`local`、`staging`、`production-readonly`。生产只读模式必须设置 `R35_ALLOW_PRODUCTION_READONLY=YES`，否则退出码 3 且 `productionContacted=false`。

## 14 项检查与执行层级

| # | 检查项 | 静态 | 本地模拟 | 非生产实际 | 生产只读 | 本环境状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Git 版本与提交基线（branch/HEAD/clean/dirty） | 是 | 是 | 是 | 是 | static PASS（post-commit clean） |
| 2 | 环境变量完整性（仅键名/空值，不输出值） | 是（提供 `--env-file`） | 是 | 是 | 是 | 未提供 env 文件，静态 NOT_RUN；生产禁止输出值 |
| 3 | 敏感凭据检查（扫描器 + 候选全量） | 是 | 是 | 是 | 是 | PASS：7059 文件，0 finding |
| 4 | PostgreSQL 连通性 | 否 | 是（隔离 test_* 库） | 是 | 是 | 本地隔离 PASS；生产未连接 |
| 5 | PostgreSQL 版本与兼容性（>=13） | 否 | 是 | 是 | 是 | 本地 17.10 / 170010 PASS；生产未检查 |
| 6 | 数据库角色与权限最小化 | 否 | 部分（当前角色查询） | 是 | 是 | 本地只读查询 PASS；生产角色/权限方案见 DATABASE-READINESS |
| 7 | 迁移前置条件（BASE 身份表、ledger、059 哈希） | 静态文件契约可检查 | 是 | 是 | 是 | 本地空基线预期阻断、最小 BASE 通过；生产未执行 |
| 8 | Docker / Compose 配置 | 是（4/4 PyYAML 解析） | 是 | 是 | 是 | Compose 4/4 PASS；Docker runtime 本机未安装 NOT_RUN |
| 9 | 服务依赖与健康检查 | 静态检查脚本存在 | 否 | 是 | 是 | 生产服务未联系 NOT_RUN；健康检查命令在 Runbook |
| 10 | 磁盘空间与资源 | 是（阈值 1024MB） | 是 | 是 | 是 | PASS（F 盘约 66GB 可用；C 盘临时目录需注意） |
| 11 | 备份空间与存储可用性 | 路径存在性 | 是 | 是 | 是 | 工作树 backups 目录不存在 NOT_RUN；生产备份路径待确认 |
| 12 | 网络及访问权限 | 否 | 否 | 是 | 是 | 未连接生产；需授权阶段 1 |
| 13 | 部署文件一致性 | 生成 SHA256 清单（10 文件） | 是 | 是 | 是 | PASS（生成哈希清单；与生产对比需阶段 1） |
| 14 | 日志与监控准备 | 仓库 runbook 检查 | 部分 | 是 | 是 | PASS_WITH_GAPS：文档/脚本存在，运行态监控未验证 |

## 使用说明

```bash
# 静态（不接触任何 DB/生产）
bash scripts/r35/precheck.sh --mode=static --output=/tmp/r35-precheck

# 本地模拟（仅 localhost + 隔离库）
R35_ALLOW_LOCAL_TEST_DB=YES bash scripts/r35/precheck.sh --mode=local --output=/tmp/r35-precheck-local

# 生产只读（必须先取得用户阶段 1 授权，脚本本身不会申请权限）
R35_ALLOW_PRODUCTION_READONLY=YES R35_DB_HOST=<prod-host> R35_DB_NAME=<prod-db> \
  bash scripts/r35/precheck.sh --mode=production-readonly --output=<受控证据目录>
```

禁止事项：未授权不得设置生产只读开关；脚本日志只输出键名/状态，不输出凭据值；本地检查强制 `127.0.0.1` 与 `test_*` 库；生产检查只执行 `SELECT` 与只读事务。
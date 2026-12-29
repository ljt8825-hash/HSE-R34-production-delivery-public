# Sprint-08 测试结果

## 1. 测试环境

| 项 | 值 |
| --- | --- |
| 候选工作树 | `F:\hse-sprint08\worktrees\sprint08-mainline` |
| 操作系统（主机） | Windows（PowerShell 7.6.4），Git Bash 用于 shell 语法/部分测试 |
| Node | `C:\Program Files\nodejs\node.exe` v24.18.0 |
| Jest 依赖 | `server/node_modules`（本地 junction，指向既有依赖目录，不纳入提交） |
| 隔离 PostgreSQL | PostgreSQL 17.10，`127.0.0.1:55432`（非生产、非 5432；仅用于 010 迁移测试） |
| Linux 非生产隔离环境 | 云主机 `vm`，bash + python3.12 + Node 22.24；**未安装 Docker**；验证目录 `/tmp/sprint08-linux-v2` |
| Docker | 不可用（本机与 Linux 云主机均无 `docker` 命令）→ Docker Compose/容器运行态 `NOT_RUN` |

## 2. 最终全量 Jest

命令（在 `server/` 下）：

```bash
NODE_ENV=test node ./node_modules/jest/bin/jest.js --runInBand --ci
```

结果：

- `Test Suites: 162 passed, 162 total`
- `Tests: 2738 passed, 2738 total`
- `Snapshots: 0 total`
- `Time: 161.382 s`
- 退出码：`0`（`evidence/jest-exit.txt` 记录 `jest_exit=0`）
- 失败：0；跳过：0
- 原始日志：`evidence/jest-full-final.log`（679,969 bytes）

说明：运行 Jest 会临时改写 tracked 文件 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json` 的时间戳；运行后已 `git checkout` 还原，候选工作树 clean，该文件未进入提交。全量运行前曾出现 3 suites/13 fails（新增 JS 导致 T3 审计计数变化、治理探针占位符误拒），均已修复后复跑全绿；最终日志为修复后的复跑结果。

## 3. 生产配置 + Worker 定向回归

命令（在 `server/` 下）：

```bash
NODE_ENV=test node ./node_modules/jest/bin/jest.js --runInBand --ci \
  __tests__/sprint07-fix01-production-env-guard.unit.test.js \
  __tests__/r03-outbox-worker.unit.test.js \
  __tests__/r04-t0b-pkg2-worker-di.unit.test.js
```

结果：`Test Suites: 3 passed, 3 total; Tests: 42 passed, 42 total; exit=0`。日志：`evidence/jest-targeted-worker-env.log`。

覆盖：生产 env guard 的缺失/空/占位符/弱默认/示例/过短/脱敏与 Nginx 上游一致性；Outbox Worker 独立运行 unit；Worker DI（含 `healthcheck.disable` 等契约）。

## 4. 010 迁移隔离 PostgreSQL 专项

命令：

```bash
node deploy/tests/sprint08/test-010-migration-isolated.cjs
```

环境：仅本地隔离 PG 17.10（127.0.0.1:55432）；使用临时测试库，结束后已清理（`remaining=0`）。

结果：`13/13 PASS`，退出码 0。覆盖：

1. 首次应用 010，建立 11 个索引并登记账本；
2. 删除账本重放，45 个对象来源不变、11 个索引定义不变；
3. 同名不同定义索引 `idx_hazards_township` → `[010][INDEX_DEFINITION_MISMATCH]`，事务整笔回滚，不新增列、不登记账本；
4. 修正定义后重跑成功；
5. 同名非唯一 `ux_hazards_client_request_id` → 同样报错回滚；
6. 恢复唯一索引后重跑成功。

日志：`evidence/test-010-isolated-pg.log`（1,342 bytes）。未连接生产数据库。

## 5. Linux 非生产隔离回滚与权限故障注入

### 5.1 FIX06 回滚安全/清理/卷保护/脱敏

- 环境：Linux 云主机 `vm`，临时目录 `/tmp/sprint08-linux-v2`，bash 真实执行，使用 fake docker 与合成秘密。
- 结果：`tests: 45, passed: 45, failed: 0, skipped: 0`，退出码 0。
- 覆盖摘要：正常回滚、中断清理、inspect 失败、健康失败、卷保护（不使用 `-v/--volumes`）、临时目录/备份清理、扫描器正反对照、stdout/stderr/日志无合成秘密泄漏。
- 日志：`evidence/linux-fix06-rollback-safety.log`（SHA256 `0F48A6D34F4924EBF28E3D89D448400E8552940AC285EFFD52001BE8F27BF340`）。

### 5.2 FIX07 权限失败关闭故障注入

- 环境：同上，Linux 真实权限位语义，fake docker + 合成秘密。
- 结果：`tests: 43, passed: 43, failed: 0, skipped: 0`，退出码 0。
- 覆盖摘要：
  - bash 语法；无 `chmod || true`；未重新引入 raw `docker inspect` 全量输出；未重新引入 `.env.production` 明文复制；保留 `umask 077`；
  - 目录 chmod 成功且最终权限 700；文件 chmod 成功且最终权限 600；权限实际调用 chmod；正常继续回滚；
  - 目录 chmod 故意失败：非零退出、脱敏错误、不执行 compose down、无最终/临时元数据残留、无 env 备份、无合成秘密泄漏；
  - 文件 chmod 故意失败：同上；
  - 文件 stat 验证失败：非零退出、脱敏错误、chmod 后确实 re-stat、不执行 compose down、无临时/最终元数据残留、无泄漏；
  - 目录 stat 验证失败：同上；
  - 无合成秘密进入 stdout/stderr/日志。
- 日志：`evidence/linux-fix07-permission-fail-closed.log`（SHA256 `1CF06C100A545C8BA4CA8244B71C26FC697143C609AE61D70CA09C0D577F38EE`）。

说明：Windows Git Bash 下因权限位持久化语义限制，FIX07 测试曾出现 `5 pass / 6 skip`（仅用于 shell 语法/逻辑预检），**不作为运行态 PASS 依据**；最终以 Linux 43/43 实测为准。

## 6. 未执行 / 不可执行项（如实登记）

| 项目 | 状态 | 原因 |
| --- | --- | --- |
| 全量 Jest | PASS | 162 suites / 2738 tests，exit 0 |
| 010 迁移专项 | PASS（隔离 PG） | 13/13 |
| Worker 独立运行/故障恢复（Docker 容器） | `NOT_RUN` | 无 Docker daemon；仅有单测/静态证据 |
| 生产配置非法值拒绝 | PASS | 42 tests 定向通过（含 env guard） |
| 回滚权限失败关闭（Linux 隔离） | PASS | 45/45 + 43/43；真实 Docker 运行态 `NOT_RUN` |
| 原生 Node.js + 隔离 PostgreSQL 冒烟 | `PASS_WITH_GAPS`（部分冒烟） | 本地隔离克隆库实测：Express 启动/健康 200、合成 `hse_manager` 登录 200、`/api/hazards` 与 `/api/personnel` 只读 200、未授权 401；但模板隔离库 schema 不完整，事故/移动端待办 503 `SCHEMA_NOT_READY`、角色接口 500，完整业务 E2E 仍 `NOT_RUN`。详见 `NATIVE-RUNTIME-SMOKE-ADDENDUM.md` |
| 核心业务流程真实 E2E | `NOT_RUN` | 缺少预置隔离业务 schema 与测试账号，不得用 Jest mock 单测冒充真实业务 E2E |
| 关键角色和数据权限真实联调 | `NOT_RUN` | 同上；单测/契约通过仅作为代码级证据 |
| PC 与后端接口真实浏览器联调 | `NOT_RUN` | 无可用浏览器运行环境/测试账号与隔离业务服务；仅静态核验 Vite proxy 与 Nginx 配置 |
| 小程序现有项目接入验证（微信开发者工具/真机） | `NOT_RUN` | 无开发者工具/测试账号；仅静态核对仓库小程序 `/api/mobile/v1/*` 与 D 盘旧版本路径 |
| Docker Compose 运行态 | `NOT_RUN` | 环境无 Docker；未伪造 PASS |
| 生产备份恢复/RPO/RTO | `EXTERNAL` | 仅历史隔离演练资料，未验证生产；不得连接生产 |
| 生产数据库/角色/BASE DDL | `EXTERNAL` | 未连接生产数据库，DBA 确认缺失 |

## 7. 证据文件索引

| 文件 | 内容 |
| --- | --- |
| `evidence/jest-full-final.log` | 最终全量 Jest 原始日志 |
| `evidence/jest-exit.txt` | 最终 Jest 退出码 `jest_exit=0` |
| `evidence/jest-targeted-worker-env.log` | 生产配置 + Worker 定向回归 42/42 |
| `evidence/test-010-isolated-pg.log` | 010 隔离 PG 13/13 |
| `evidence/linux-fix06-rollback-safety.log` | Linux FIX06 45/45 |
| `evidence/linux-fix07-permission-fail-closed.log` | Linux FIX07 43/43 |
| `evidence/git-commit-summary.txt` / `git-changed-files.txt` / `git-coordinates.json` | 提交坐标与变更清单 |
| `patches/sprint08-minimal-code.diff` | 最小代码补丁 |
| `scripts/` | 可复制的专项测试脚本（需在候选仓库环境中运行） |
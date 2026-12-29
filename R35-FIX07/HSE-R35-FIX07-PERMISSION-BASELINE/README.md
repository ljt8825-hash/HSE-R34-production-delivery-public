# HSE-R35-FIX07 — PERMISSION FAIL-CLOSED & BASELINE RECOVERY

- 任务日期：2026-12-29
- 最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产准入状态：`BLOCKED`
- 本轮未进入 R36，未修改 main，未修改/合并 PR #7，未执行任何生产操作。

## 1. 结论摘要

1. `deploy/rollback.sh` 的 `enforce_private_mode()` 已改为失败关闭：权限不符必须执行 `chmod`；`chmod` 失败立即返回非零，不使用 `|| true` 掩盖；`chmod` 后重新 `stat` 并只有在实际权限严格等于目标值时才返回成功。
2. 备份目录无法确认 `700` 时，回滚立即停止并清理临时元数据，返回非零；此时**不会**执行 `docker compose down`、容器停止或其他容器变更。
3. 元数据临时文件无法确认 `600` 时，删除临时文件并停止回滚，返回非零；同样不会执行任何容器变更。
4. 保留 FIX06 的白名单脱敏元数据、`umask 077`、`mktemp` + 同目录原子 `mv`、EXIT/INT/TERM 清理 trap、默认失败清理、错误脱敏以及卷保护逻辑；未重新引入 `.env.production` 明文备份或 docker inspect 全量环境变量输出。
5. 新增 `scripts/r35/test-r35-fix07-permission-fail-closed.sh`（fake docker/curl/stat/chmod + 合成秘密）并注册统一入口步骤 `0g`；同时修复 FIX06 测试 harness 在 Linux 上的进程/env 注入可移植性问题，未降低任何断言或扫描灵敏度。
6. Linux 非生产隔离验证（真实 POSIX 权限，非 root，无 Docker）：
   - FIX06 回归：**45 项，45 通过，0 失败，0 跳过，退出码 0**；
   - FIX07 权限故障注入：**43 项，43 通过，0 失败，0 跳过，退出码 0**。
7. Windows Git Bash/MSYS 复跑：FIX06 45 项 43 通过/0 失败/2 跳过（POSIX mode 不持久）；FIX07 11 项 5 通过/0 失败/6 跳过；退出码均为 0。真实 Linux POSIX 结果以隔离日志为准。
8. **Docker 运行态**：当前执行环境无 Docker 命令，真实 Docker 隔离回滚验证保持 `NOT_RUN`，未伪造 PASS；已提供可复制的隔离验证步骤。
9. **WP-D 原 FIX05 Git 基线**：只读盘点原裸库 `D:\hse-r10-r14-parallel-closure-01\repo.git` 仍缺失，FIX05 工作树 `.git` 指针指向缺失路径；检查的 6 个候选对象库均不含原 commit `7b4c55aa...`、Tree `ea918077...` 或 Parent `6950cdfa...`。原基线**未恢复**，Git 连续性保持 `BLOCKED`；未伪造原 commit/Tree；是否接受重建快照基线由项目负责人独立决定。
10. 生产准入仍为 `BLOCKED`：历史文档 finding、测试账号轮换、生产 PG/角色权限、BASE DDL、生产备份/RPO/RTO、真实 Docker 运行态、DBA/业务确认、用户逐阶段授权及 Git 连续性均无真实关闭证据。

## 2. 代码提交坐标

| 项目 | 值 |
| --- | --- |
| 候选分支 | `integration/hse-r35-fix07-permission-baseline` |
| 候选 HEAD | `68bf66a080ca5021e5188143dceaad9cef2c7d28` |
| 候选 Parent | `94b27c955e0b5be346988ad1694d0b115ca188bc`（FIX06 候选） |
| 候选 Tree | `e4cc614967d22f868a7b657e858521c8250bd327` |
| FIX06 快照 Parent | `bfdfa6c3c525742c522a5d0abee3c291fef24da8` |
| 原 FIX05 请求基线 | commit `7b4c55aaa037c165ccad6d70b7e9db420514bd72` / tree `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` / parent `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97`（对象库缺失，未恢复） |

## 3. 实际修改文件与 diff 统计

`git diff --numstat HEAD^ HEAD`：4 files changed, 272 insertions(+), 8 deletions(-)。

| 文件 | 新增 | 删除 | 说明 |
| --- | ---: | ---: | --- |
| `deploy/rollback.sh` | 15 | 4 | `enforce_private_mode` 失败关闭、chmod 后复验、调用方脱敏错误与停止清理 |
| `scripts/r35/run-r35-validation.sh` | 2 | 0 | 注册 FIX07 专项测试步骤 0g |
| `scripts/r35/test-r35-fix06-rollback-safety.sh` | 4 | 4 | 修复测试 harness 在 Linux 上 env/exec 传递与中断信号定位（未改断言） |
| `scripts/r35/test-r35-fix07-permission-fail-closed.sh` | 251 | 0 | 新增权限故障注入专项测试 |

未修改：`deploy/deploy.sh`、`deploy/docker-compose.production.yml`、`scripts/r35/rollback-gate.sh`、`scripts/ci/secret-scan.mjs`、扫描规则/白名单/灵敏度、业务 Schema/JWT/登录/权限、历史文档 `docs/191副/_index.md`、测试账号、生产配置。

## 4. 文档索引

| 文档 | 内容 |
| --- | --- |
| `PERMISSION-FAIL-CLOSED-ANALYSIS.md` | WP-A 权限失败关闭风险分析与整改 |
| `MINIMAL-CODE-DIFF.md` | 最小代码差异与关键片段 |
| `TEST-REPORT.md` | WP-B 权限故障注入测试与 FIX06 回归结果 |
| `LINUX-ISOLATION-VERIFICATION.md` | WP-C Linux 隔离实测结果、Docker NOT_RUN 说明与复现命令 |
| `GIT-BASELINE-RECOVERY-REPORT.md` | WP-D 原 FIX05 Git 基线只读盘点与恢复失败报告 |
| `FINAL-GATE-BLOCKER-MATRIX.md` | 最终上线阻断矩阵 |
| `EXTERNAL-APPROVAL-REQUESTS.md` | 尚需 DBA、运维、业务负责人和用户授权事项 |
| `EVIDENCE-INDEX.md` | 证据清单与 SHA256 |
| `evidence/` | 原始日志、Git 坐标、diff、扫描与只读盘点证据 |
| `patches/fix07-minimal-code.diff` | 本轮完整补丁 |
| `scripts/r35/` | 公开测试脚本副本 |

## 5. 明确声明

- 本轮没有连接生产数据库，未执行生产 SQL/DDL/迁移/写入、部署、重启、切流或生产回滚。
- 未轮换生产凭据或测试账号；未修改历史文档风险原文；未修改 JWT/登录/权限/业务 Schema；未进入 R36。
- 公开包仅包含脱敏文档、测试代码、静态脚本补丁和证据；不含私有业务源代码、生产数据、真实凭据或敏感日志。
- 代码整改与测试通过不等于生产 READY；生产准入仍为 `BLOCKED`，等待 ChatGPT 独立验收。
# HSE-R35-FIX06 — ROLLBACK-SECRET-SAFETY & FINAL-GATE CLOSURE

- 任务日期：2026-12-29
- 最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产准入状态：`BLOCKED`
- 本轮未进入 R36，未修改 main，未修改/合并 PR #7，未执行任何生产操作。

## 1. 结论摘要

1. `deploy/rollback.sh` 已移除 `docker inspect hse-frontend hse-backend hse-db > pre_rollback_*.json` 全量转储，不再把容器 `.Config.Env` 等环境变量写入普通备份文件。
2. 已移除 `cp "$ENV_FILE" .../env_production_*.bak`，不再将 `.env.production` 明文复制到回滚备份目录。
3. 回滚仍保留非敏感元数据：容器名、镜像引用、镜像摘要、容器状态、回滚目标版本、采集时间戳、schemaVersion。
4. 回滚脚本设置 `umask 077`，目录/元数据文件权限目标为 `700/600`，使用 `mktemp` 临时文件 + 同目录原子 `mv`，失败/中断清理临时文件并输出脱敏错误。
5. 未采用“加密备份秘密配置”的可选机制：当前回滚不依赖恢复 `.env.production` 副本，直接移除明文落盘路径，不引入新依赖；因此“加密配置或秘密存储机制恢复”项为 `NOT_APPLICABLE`（未采用），不是 PASS 的生产加密能力。
6. 新增专项测试 `scripts/r35/test-r35-fix06-rollback-safety.sh`（合成测试秘密、fake docker/curl，不接触生产），并在 `scripts/r35/run-r35-validation.sh` 注册为步骤 `0f`。
7. 专项测试：**45 项，43 通过，0 失败，2 跳过，退出码 0**。2 项跳过原因：当前 Windows Git Bash/MSYS 文件系统不会跨进程保留 POSIX 权限位（600/700）；脚本静态包含 `umask 077` 与 `enforce_private_mode`，真实 Linux 权限运行态未在本机验证。
8. 当前主机无 Docker 命令，真实 Docker 隔离回滚验证为 `NOT_RUN`，未伪造运行态 PASS。
9. **Git 基线限制（必须披露）**：任务指定的原私有裸仓库 `D:\hse-r10-r14-parallel-closure-01\repo.git` 在本轮执行时不存在，FIX05 工作树的 `.git` 指针失效。本轮以 FIX05 工作树完整副本重建本地 Git 仓库，计算出的快照 Tree 为 `6775f36fe9feab3e5272709d76b002b505b1c14a`，**不能复现**原始 FIX05 Tree `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2`，也不能重建原始 commit `7b4c55aaa037c165ccad6d70b7e9db420514bd72` 对象链。详见 `GIT-BASELINE-DISCREPANCY.md`。因此本轮候选提交的 Parent 是重建快照基线提交 `bfdfa6c3c525742c522a5d0abee3c291fef24da8`，不是原 FIX05 `7b4c...`。该限制不伪造为已解决。
10. 生产准入仍为 `BLOCKED`：历史文档 finding、测试账号轮换、生产 PG/角色权限、BASE DDL、生产备份/RPO/RTO、Docker 隔离运行态、DBA/业务确认和逐阶段用户授权均无真实关闭证据。

## 2. 代码提交坐标（重建仓库）

| 项目 | 值 |
| --- | --- |
| 候选分支 | `integration/hse-r35-fix06-rollback-secret-safety` |
| 候选 HEAD | `94b27c955e0b5be346988ad1694d0b115ca188bc` |
| 候选 Parent | `bfdfa6c3c525742c522a5d0abee3c291fef24da8`（FIX05 快照基线，非原 `7b4c...`） |
| 候选 Tree | `592bbab15847289c2b46955ea7ce5f0ae6037364` |
| 请求基线（原） | HEAD `7b4c55aaa037c165ccad6d70b7e9db420514bd72` / Tree `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` / Parent `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97`（本地对象库缺失，未能复现） |
| 快照基线分支 | `integration/hse-r35-fix06-baseline` @ `bfdfa6c3c525742c522a5d0abee3c291fef24da8` |
| 快照基线 Tree | `6775f36fe9feab3e5272709d76b002b505b1c14a` |

## 3. 实际修改文件与 diff 统计

`git diff --numstat HEAD^ HEAD`：

| 文件 | 新增 | 删除 | 说明 |
| --- | ---: | ---: | --- |
| `deploy/rollback.sh` | 88 | 16 | 去除明文 inspect/env 副本，改为白名单脱敏元数据、权限/临时文件/失败清理加固 |
| `scripts/r35/run-r35-validation.sh` | 2 | 0 | 接入 FIX06 专项测试为步骤 0f |
| `scripts/r35/test-r35-fix06-rollback-safety.sh` | 238 | 0 | 新增合成秘密专项测试（文件名为避免 `.gitignore` 的 `*secret*` 规则而使用 `rollback-safety`） |

未修改：`deploy/deploy.sh`、`deploy/docker-compose.production.yml`、`scripts/r35/rollback-gate.sh`、`scripts/ci/secret-scan.mjs`、任何扫描规则/白名单/灵敏度、任何业务 Schema/JWT/登录/权限代码、历史文档 `docs/191副/_index.md`、测试账号、生产配置。

完整补丁见 `patches/fix06-minimal-code.diff`，git diff 统计/原始行见 `evidence/fix06-diff-numstat.txt`、`evidence/fix06-diff-raw.txt`。

## 4. 文档索引

| 文档 | 内容 |
| --- | --- |
| `ROLLBACK-SECRET-RISK-ANALYSIS.md` | WP-A 回滚敏感副本风险分析与定点整改 |
| `MINIMAL-CODE-DIFF.md` | 最小代码修改说明与关键 diff |
| `TEST-REPORT.md` | WP-B 专项测试与统一入口验证结果 |
| `BEFORE-AFTER-SECURITY-COMPARISON.md` | 修复前后安全行为对比 |
| `ISOLATION-VERIFICATION.md` | WP-C Docker 隔离验证真实状态（NOT_RUN）与可复现步骤 |
| `FINAL-GATE-BLOCKER-MATRIX.md` | WP-D 最终上线门禁阻断矩阵 |
| `EXTERNAL-APPROVAL-REQUESTS.md` | 尚需 DBA、运维、业务负责人和用户授权/确认事项 |
| `GIT-BASELINE-DISCREPANCY.md` | 原私有 Git 对象库缺失与快照基线限制说明 |
| `EVIDENCE-INDEX.md` | 证据文件路径、SHA256 与用途索引 |
| `evidence/` | 实际日志、Git 坐标、扫描报告、diff、专项测试日志、统一验证摘要等 |

## 5. 明确声明

- 本轮**没有**连接生产数据库、执行生产 SQL/DDL/迁移/数据写入、部署、重启、切流、生产回滚、轮换生产凭据或测试账号。
- 本轮**没有**修改 main、PR #7、任何历史文档风险原文、任何生产配置或真实凭据。
- 公开包仅包含脱敏文档、静态脚本副本/补丁、测试代码与证据；不含私有业务源代码、生产数据、真实凭据。
- 代码整改与测试通过不等于生产 READY；生产准入仍为 `BLOCKED`，最终等待 ChatGPT 独立验收。
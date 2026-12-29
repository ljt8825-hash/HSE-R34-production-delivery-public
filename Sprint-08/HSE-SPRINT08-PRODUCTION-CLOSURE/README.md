# HSE 主体重构 Sprint-08 生产上线关键项集中收口 — 交付包

- 候选分支：`integration/hse-sprint08-production-closure`
- HEAD：`ffc18173aedfd73a5518cda8969eae74e06e4185`
- Tree：`2700d163310d00408e10dc0f117333106d7b5e35`
- Parent：`69d1bfc10a0234c0df5f4021c9e970f543839fd4`
- 代码状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 生产准入：`BLOCKED` / `PRODUCTION_NOT_READY`

## 文档导航

| 文件 | 内容 |
| --- | --- |
| `SPRINT08-EXECUTIVE-SUMMARY.md` | 执行摘要、最终门禁表、7 个最终问题回答 |
| `SPRINT08-CODE-CHANGE-REPORT.md` | 代码变更、文件哈希、Git 坐标、关键修复说明 |
| `SPRINT08-ARCHITECTURE-AND-MODULE-MATRIX.md` | 三端/统一 Express/模块矩阵/角色权限/双底座边界 |
| `SPRINT08-TEST-RESULTS.md` | 全量 Jest、010 隔离 PG、Linux 回滚/权限故障注入、NOT_RUN 项 |
| `SPRINT08-PRODUCTION-BLOCKERS.md` | 生产上线阻断矩阵 B-01 至 B-15 |
| `SPRINT08-EXTERNAL-DEPENDENCIES.md` | 外部依赖、接口不匹配与责任边界 |
| `SPRINT08-POST-LAUNCH-BACKLOG.md` | 上线后优化清单 |
| `SPRINT08-RELEASE-CHECKLIST.md` | 生产发布准备、停止条件与回滚步骤 |
| `NATIVE-RUNTIME-SMOKE-ADDENDUM.md` | 原生 Node + 隔离 PostgreSQL 部分运行态冒烟补充记录（不改变候选提交，完整 E2E 仍 `NOT_RUN`） |
| `patches/sprint08-minimal-code.diff` | 最小代码补丁（仅候选分支；未合入 main/PR #7） |
| `evidence/` | 最终测试日志、Git 坐标与变更清单 |
| `scripts/` | 可复制的专项测试脚本（010 隔离 PG 测试、FIX06/FIX07 shell 测试） |

## 关键结果

- 全量 Jest：**162 suites / 2738 tests 全通过，exit 0**。
- 010 迁移隔离 PG：**13/13 PASS**（本地隔离 PostgreSQL 17.10，非生产）。
- Linux 非生产隔离回滚测试：FIX06 **45/45 PASS**、FIX07 权限故障注入 **43/43 PASS**。
- 生产配置 + Worker 定向回归：**3 suites / 42 tests PASS**。
- 新增修复：`deploy/nginx.conf` 上游 `backend:3000` → `hse-backend:3000`（与 compose 服务名一致），并加入静态回归测试。
- Docker Compose/容器运行态、真实浏览器/小程序联调、完整业务 E2E：如实标记 `NOT_RUN`（无 Docker/测试账号/预置隔离业务 schema）。

## Git 基线连续性说明（FIX05 历史事项）

既有 R35-FIX07 报告的结论保留：原 FIX05 原始对象链缺失，快照基线 `bfdfa6c3c525742c522a5d0abee3c291fef24da8` 限制仍为 `BLOCKED`；本轮未恢复原 FIX05 commit/tree/parent，也未伪造对象或改写历史。本轮 Sprint-08 候选基于 `69d1bfc10a0234c0df5f4021c9e970f543839fd4` 的完整本地父链，可追溯，但**不等同于原 FIX05**；是否接受快照基线仍属项目负责人独立决策事项。

## 边界声明

本轮未修改 `main`、未修改/合并 PR #7、未连接生产数据库、未执行生产 SQL/DDL/迁移/写入、未部署/重启/切流/生产回滚、未修改生产配置/凭据/测试账号、未引入新依赖、未修改 Vben 核心、未覆盖 D 盘既有小程序项目、未建设双底座 Schema/Outbox/Worker/飞书同步实现、未降低扫描器灵敏度、未进入 R36。公开证据包不包含真实生产秘密、生产数据或业务源代码全量；仅包含脱敏文档、测试日志摘要、最小补丁审查材料与测试脚本。
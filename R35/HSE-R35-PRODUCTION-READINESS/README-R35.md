# HSE-R35-PRODUCTION-READINESS

**任务：** HSE-R35 生产上线前准备、缺陷修复、验证体系建设、受控发布准备。  
**最终状态：** `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`  
**生产准入：** `NOT_READY`（未获得任何生产操作授权；技术准备不等于生产授权）  
**技术目标口径：** `READY_FOR_AUTHORIZED_CONTROLLED_RELEASE` 仅表示在批准与外部前置条件满足后可申请受控发布，不代表允许操作生产。

## 基线

- 起点（R34-FIX01 代码分支 `integration/hse-r34-fix01-acceptance`）：`0d38235fd8740107b8765e20ecec4cc12e338e12`（Tree `01708b6c70bfe1948dfe9b680d3e6adcbdd751d3`）
- R35 代码分支：`integration/hse-r35-production-readiness`
- R35 代码提交：`21911898b35eee8e45a079f6744ef06868f3d656`（Tree `9db83d601455e8b51d11b642b09964d28cd06c19`）
- R35 文档分支：`docs/hse-r35-production-readiness`（本目录）
- 保留未改：`integration/hse-r34-production-candidate`、`integration/hse-r34-fix01-acceptance`、`docs/hse-r34-fix01-acceptance`、main、PR #7。

## 交付目录

本目录含 13 份 R35 文档、验证日志索引与 SHA256SUMS；自动化脚本位于代码分支 `scripts/r35/` 与 `scripts/ci/secret-scan.mjs`，公开包内附同版本工具副本 `scripts/r35/` 与使用说明。

- `R35-EXECUTIVE-SUMMARY.md`：执行摘要与最终回答
- `R35-R34-GAP-CLOSURE.md`：R34 已知缺陷关闭证据
- `R35-PRECHECK-PLAN.md`：生产只读预检体系（14 项）
- `R35-DATABASE-READINESS.md`：数据库迁移与双重保护
- `R35-BACKUP-RESTORE-PLAN.md`：备份、恢复与回滚体系
- `R35-DEPLOYMENT-RUNBOOK.md`：十阶段受控发布手册
- `R35-ROLLBACK-PLAN.md`：停止/回滚决策表
- `R35-AUTHORIZATION-MATRIX.md`：授权矩阵
- `R35-PRODUCTION-GATE-MATRIX.md`：G01–G15 生产准入矩阵
- `R35-VALIDATION-REPORT.md`：完整验证报告
- `R35-RISK-REGISTER.md`：风险登记
- `R35-EXECUTION-ORDER.md`：执行顺序与证据索引

## 统一验证入口

```bash
# 仅静态检查（不连接任何数据库；本地隔离 PG 演练标记为 NOT_RUN）
TMPDIR=/f/hse-r35/tmp bash scripts/r35/run-r35-validation.sh --output-dir=/f/hse-r35/evidence/r35/unified-validation-r35-final3

# 完整本地隔离验证（仅 localhost + test_* 库，授权开关显式开启）
TMPDIR=/f/hse-r35/tmp R35_ALLOW_LOCAL_TEST_DB=YES \
  NODE_PATH=F:/hse-dashboard/server/node_modules \
  PATH="/d/PostgreSQL/17/bin:$PATH" \
  bash scripts/r35/run-r35-validation.sh --output-dir=/f/hse-r35/evidence/r35/unified-validation-r35-final3
```

退出码：`0` PASS/PASS_WITH_GAPS；`1` 验证失败（立即停止后续步骤）；`2` 参数错误；`3` 被安全门禁阻断。  
生产只读预检需要 `R35_ALLOW_PRODUCTION_READONLY=YES`，本地隔离恢复演练需要 `R35_ALLOW_LOCAL_TEST_DB=YES`，均不默认开启。

## 禁止事项声明

本轮未连接生产数据库、未轮换生产凭据、未部署/重启/切流、未执行生产备份恢复、未运行 GitHub Actions 生产工作流、未修改 main/PR #7、未扩大 OAuth/Workflow 权限、未覆盖历史交付包。详见授权矩阵与门禁矩阵。
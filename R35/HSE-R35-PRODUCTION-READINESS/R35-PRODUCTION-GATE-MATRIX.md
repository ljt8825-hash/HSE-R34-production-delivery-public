# R35-PRODUCTION-GATE-MATRIX：生产准入矩阵（G01–G15）

**总体生产准入：** `NOT_READY`（技术准备与外部批准均未完成闭环，未经用户授权禁止任何生产操作）  
**技术交付状态：** `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`  
**状态取值仅限：** PASS / PASS_WITH_GAPS / BLOCKED / NOT_RUN / EXTERNAL_APPROVAL_REQUIRED；NOT_RUN 与 EXTERNAL_APPROVAL_REQUIRED 不等同于 PASS。

| 门禁 | 核查内容 | 状态 | 证据与缺口 |
| --- | --- | --- | --- |
| G01 | 代码候选冻结 | PASS | 分支 `integration/hse-r35-production-readiness`，commit `21911898b35eee8e45a079f6744ef06868f3d656`，Tree `9db83d601455e8b51d11b642b09964d28cd06c19`，clean |
| G02 | 已知缺陷关闭 | PASS | A1/A2/A3 修复与 111 项硬化断言通过；R34-FIX01 备份 env 56/56 保持 |
| G03 | 自动化测试通过 | PASS | 统一入口 11 步骤全 PASS；扫描器 205/205、硬化 111/111、备份 env 56/56 |
| G04 | 配置与凭据安全 | PASS_WITH_GAPS | 候选全量扫描 0 finding；Compose 静态 PASS；生产 env 键名完整性未执行（无授权/未提供），历史文档疑似测试口令风险见风险登记 |
| G05 | Compose 静态验证 | PASS | 4/4 Compose 文件 PyYAML 解析成功（`unified-validation-r35-final3/compose-and-precheck-static.log`） |
| G06 | PostgreSQL 兼容性 | PASS_WITH_GAPS | 本地 PostgreSQL 17.10 隔离迁移/恢复通过；生产实际版本未查，阶段 1 只读预检确认 |
| G07 | Migration 预检 | PASS_WITH_GAPS | 本地空基线 fail-closed、最小 BASE 通过、dry-run/实际/幂等/一致性 PASS；生产 BASE DDL 权威确认与生产前预检 `EXTERNAL_APPROVAL_REQUIRED` |
| G08 | 备份完整性 | PASS_WITH_GAPS | `backup-integrity-check.sh` 有效/损坏/缺失测试通过；配置/应用版本归档 SHA256+tar 检查通过；生产备份未执行、备份存储路径待确认 |
| G09 | 恢复演练 | PASS | 本地隔离真实 `pg_dump/pg_restore` 演练 PASS（250 行 checksum 相等，演练库已清理）；生产恢复演练未执行且禁止 |
| G10 | 部署方案 | PASS | 十阶段 Runbook、部署预检门禁、健康检查与停止条件齐备；未部署 |
| G11 | 回滚方案 | PASS | 10 类停止/回滚决策表；`rollback-gate.sh` 全部条件 JSON 校验通过；不自动恢复数据库 |
| G12 | 监控及健康检查 | PASS_WITH_GAPS | 健康/冒烟/回滚条件已准备；生产运行态监控与告警未验证（依赖阶段 1/7/8） |
| G13 | GitHub 权限与 Actions | EXTERNAL_APPROVAL_REQUIRED | 未修改 workflow/main/PR #7；未扩大 OAuth/Workflow；私有候选 GitHub 推送权限未确认；公开仓库仅按授权上传 R35 公开目录 |
| G14 | 生产操作授权 | EXTERNAL_APPROVAL_REQUIRED | 阶段 1–9 均未授权；需用户逐阶段书面授权，DBA 确认 BASE DDL/角色/恢复策略 |
| G15 | 最终独立验收 | NOT_RUN | 等待 ChatGPT 独立验收；不得提前宣称生产 READY |

## 结论

- 可以提交 ChatGPT 独立验收与申请阶段 1 只读预检；**不得**直接执行生产迁移、部署、恢复或切流。
- 待外部批准/补齐项：DBA 确认 BASE DDL 与生产角色最小权限、生产只读预检（阶段 1）、生产备份与有效性（阶段 2）、迁移/部署/验收授权（阶段 3/5/9）、GitHub 权限确认。
- 技术准备完成 ≠ 生产授权；生产准入保持 `NOT_READY`。
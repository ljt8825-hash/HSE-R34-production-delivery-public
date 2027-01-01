# WP-H 测试证据、缺陷清单与准入判断

## 1. 最终状态填写

| 维度 | 状态 | 依据 |
|---|---|---|
| 小程序状态 | `EXTERNAL_BLOCKED` | 本地 API/权限/业务链路通过；真实微信 AppID/Secret/测试账号/真机编译体验未授权，按任务定义不能给 READY_FOR_INTERNAL_PILOT |
| 双数据底座状态 | `IMPLEMENTED_BUT_NOT_PRODUCTION_VERIFIED` | 真实 Express+本地 PG+Outbox 35/35 PASS；Worker HTTP Mock 16/16 PASS；真实飞书测试租户与生产兼容未验证 |
| 生产准入状态 | `EXTERNAL_APPROVAL_REQUIRED` | 不满足生产发布审批门禁，需外部授权与独立验收；不得宣布生产 READY |
| 本轮最终交付状态 | `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE` | 代码/文档/本地测试/证据包完成，等待独立验收 |

## 2. 自动化测试与退出码

| 测试 | 结果 | 退出码 | 原始日志/报告 |
|---|---|---|---|
| FIX03 Express+PG 小程序发布 E2E | 35/35 PASS | 0 | `logs/fix03-miniprogram-release-e2e.log`；`evidence/fix03-miniprogram-release-e2e-report.json` |
| FIX03 Worker HTTP Mock E2E | 16/16 PASS | 0 | `logs/fix03-outbox-http-e2e.log`；`evidence/fix03-outbox-http-e2e-report.json` |
| 小程序基线 Jest（7 suites） | 81/81 PASS | 0 | `logs/jest-mp-baseline.log` |
| 新增状态映射回归 | 9/9 PASS | 0 | `logs/jest-fix03-status-mapping.log` |
| 人员保险单测（日期敏感修复后） | 163/163 PASS | 0 | `logs/jest-personnel-insurance.log` |
| T3/WPS 定向回归 | 67/67 PASS | 0 | `logs/jest-t3-targeted.log` |
| 全量 Jest（第二轮，含 T3 审计重生成与日期修复） | 173 suites / 2819 tests 全 PASS | 0 | `logs/fix03-jest-full-r2.log`；`logs/fix03-jest-results-r2.json`；`logs/fix03-jest-full-r2.exit.txt` |
| 小程序 `tsc --noEmit` | 项目 TS 0 错；1 条 vendored 微信声明错误 | 2（如实保留） | `logs/miniprogram-tsc.log` |
| 真实微信开发者工具编译/真机 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权资源 |
| 真实飞书测试租户联调 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权凭证/租户 |
| Vben PC 构建/UI 自动化 | NOT_RUN | N/A | 本轮以 PC API 同库查询证据验证互通；未宣称 UI 构建通过 |

> 首轮全量 Jest 曾 3 suites/8 tests 失败：`personnel-insurance` 因硬编码 2027-01-01 “未来日期”在 2027-01-01 失效（已改为相对当前日期动态 fixture，1 个无关用例恢复原始日期）；T3 Schema 审计 JSON 因新增脚本/服务变更过期（已用 `audit-t3-schema-compat.cjs` 重生成）。修复后第二轮全量通过，未删除测试或放宽业务断言。

## 3. P0/P1/P2 缺陷清单

| ID | 级别 | 状态 | 描述 | 证据/修复 |
|---|---|---|---|---|
| FIX03-D-001 | P0 | FIXED（未提交→随候选分支提交） | PC 关闭隐患后小程序仍显示 `待整改`；列表状态筛选不识别标准库存状态 | `mobileV1OpsService.js` 状态归一映射+回归 9 项；E2E PC close→小程序 `已闭环` |
| FIX03-D-002 | P1 | FIXED | `personnel-insurance.unit.test.js` 日期硬编码导致 2027-01-01 测试失败 | 动态日期 fixture，163/163 PASS |
| FIX03-D-003 | P1 | FIXED | 新增脚本/服务修改后 committed T3 schema 审计 JSON 过期 | 重生成 `server/db/audit/t3-schema-compat-audit.json`，定向 67/67、全量 PASS |
| FIX03-D-004 | P1 | EXTERNAL_BLOCKED | 真实微信登录/编译/体验缺授权 AppID/Secret/测试账号 | 见 WP-F；需外部授权，不伪造通过 |
| FIX03-D-005 | P1 | EXTERNAL_BLOCKED | 真实飞书测试租户联调缺授权 | 见 WP-D；仅完成本地 HTTP Mock |
| FIX03-D-006 | P2 | OPEN | `utils/api.ts` 过渡封装与 `utils/request.ts` 旧路径映射未完全收口到 `api/client.ts` | 后续统一封装时移除过渡入口 |
| FIX03-D-007 | P2 | OPEN | 培训提交/审核/到岗/检查、密码修改、任务办理页面级 E2E 未补 | 本地/真机阶段补集成测试 |
| FIX03-D-008 | P2 | OPEN | `hazard/ai-fill` 真实 AI 提供方未配置，返回 503 | 属外部能力未配置；前端需明确提示，不算假成功 |
| FIX03-D-009 | P2 | OPEN | 未执行 Vben PC 构建/UI 自动化 | 后续发布前补 Vben typecheck/build 与浏览器 E2E |

## 4. 内部试用与生产准入判断

- **内部试用：NOT_READY（EXTERNAL_BLOCKED）**。按任务口径，必须同时具备真实微信端、真实测试数据库、真实飞书测试环境及 PC 互通链路证据。目前后两者中的真实微信/真实飞书为外部阻断；本地真实 Express+PG、PC API 互通已 PASS。
- **正式生产上线：PRODUCTION_NOT_READY / EXTERNAL_APPROVAL_REQUIRED**。未做生产 PG 兼容审计、备份恢复、权限收口、历史数据真实迁移、切流与回滚门禁；代码与本地通过不等于生产 READY。
- 本轮不自行批准上线。

## 5. 未完成事项、外部资源与阻断

| 项 | 负责人 | 阻断原因 | 后续动作 | 影响上线 |
|---|---|---|---|---|
| 真实微信 AppID/Secret/测试账号与开发者工具授权 | 项目所有者 | 未授权/未提供测试账号 | 提供授权与测试资源，执行真实编译与真机逐页验收 | 是（阻断内部试用与上线） |
| 真实飞书测试租户与凭证 | 项目所有者 | 未授权测试环境 | 在测试租户验证 Worker 真实同步、限流、附件 | 是 |
| 生产 PG 只读审计与兼容/备份恢复/权限收口 | 平台/项目所有者 | 生产门禁未授权 | 独立审批后另阶段执行 | 是 |
| 历史飞书真实数据迁移与切流回滚门禁 | 项目所有者/DBA | 本轮只演练不执行 | 授权只读导出→dry-run→审批→切流 | 是 |
| 培训/密码等页面级 E2E、Vben 构建/UI 自动化 | 开发 | 本轮范围/外部条件 | 后续候选补测 | 是（上线前） |
| 过渡请求封装收口、Vendored 微信类型错误 | 开发 | 非阻断技术债 | 后续清理/升级 typings | 否（建议上线前） |

## 6. 不再需要项目所有者逐项参与的工作

本地隔离 PG 初始化与迁移验证、Express+PG 隐患主链路、Outbox 幂等/退避/死信/重放 Mock 验证、PC↔小程序 API 同库互通验证、状态映射修复与回归、全量 Jest/审计更新、文档与证据打包校验（除 GitHub 上传授权由执行侧完成）均可由执行方独立完成，无需所有者逐步参与；所有者只需在外部授权、真实环境联调验收、生产变更审批节点决策。

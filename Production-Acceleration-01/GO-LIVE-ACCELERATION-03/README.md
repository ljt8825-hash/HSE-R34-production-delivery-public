# HSE-GO-LIVE-ACCELERATION-03 交付目录说明

本目录为第三轮 HSE PC 主体生产发布加速候选的**本地完整交付**（工作树 `F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`，分支 `integration/hse-go-live-acceleration-03`，最终 HEAD `a622f43a5c79b543365ce56ffa913827f7ab2fd4`）。

## 状态

- 交付状态：`COMPLETED_WITH_GAPS`
- 技术状态（第三轮范围）：`PASS_WITH_GAPS`
- 生产状态：`PRODUCTION_NOT_READY`
- `eligibleForProductionReleaseApproval=false`（仅供 ChatGPT 独立技术审查，不构成生产发布批准）

## 先读文件

1. `FINAL-REPORT.md`：17 项第三轮最终回执、验证结果、剩余缺口与生产阻断项。
2. `SOURCE-BASELINE-VERIFICATION.md`：基线与最终 HEAD/Tree/Parent、分支、工作树干净状态。
3. `PERMISSIONS-AND-HAZARD-AUDIT.md`：P0 权限与 PC 隐患闭环只读静态审计。
4. `DATABASE-MIGRATION-AND-HEALTH-AUDIT.md`：迁移 manifest/账本/健康检查静态审计。
5. `PRODUCTION-READINESS\README.md`：腾讯云 PostgreSQL / TLS / 备份 / 恢复 / Nginx / Linux / 版本健康只读核查材料（全部生产项 `NOT_RUN` / `NOT_VERIFIED`）。
6. `evidence\test-run-manifest.json`、`evidence\tls-test-evidence.json`、`evidence\migration-verification-final.json`、`evidence\ts-baseline-comparison.json`：结构化结果。
7. `TEST-LOGS\`：第三轮原始日志（`final-*` 为最终 HEAD 上运行，首行部分带 `HEAD=a622f43a…`）。
8. `SCREENSHOTS\browser-e2e\`：4/4 通过后的 20 张 Playwright 截图。
9. `PATCHES\`：相对基线 `3b8e90b1…` 的完整 diff、stat、文件清单与坐标。
10. `MANIFEST.json`、`SHA256SUMS`、`HSE-GO-LIVE-ACCELERATION-03.zip`：公开上传包清单与校验值；上传后回读见 `REMOTE-READBACK-VERIFICATION.md/.json`（若存在）。

## 重要证据摘要

- TLS 单元测试：27/27 PASS；真实本地 TLS PostgreSQL 集成：9/9 PASS（仅测试证书/坏 CA 文本夹具，无私钥）。
- API E2E：3/3 PASS；浏览器 E2E：4/4 PASS（20 截图）；角色范围集成：30/30 PASS；移动写入口硬关闭+幂等集成：7/7 PASS。
- D 线迁移：fresh 11 条且 SHA 11/11；二次幂等 appliedCount=0 / ledger=11；失败回滚 rolledBack=true；006 down + reapply 成功。以上均在第三轮最终 HEAD 的新隔离库重跑。
- 全量 Jest：177 套件（175 通过 / 2 失败）、2933 用例（2920 通过 / 13 失败）；失败全部为既有 `personnel-insurance.unit.test.js` 与 `import-personnel-behavior.unit.test.js` 中保险到期日硬编码 `2027-01-01` 在运行日 2027-01-02 过期所致，与本轮 diff 无关；未修改/跳过/排除这些套件，未制造 PASS。
- TypeScript：229 个历史错误、0 新增（归一化后与 01 基线逐一相等）。
- 生产只读核查项（腾讯云 PG TLS/账本/备份/PITR/恢复/Nginx/Linux）全部保留 `NOT_VERIFIED` / `NOT_RUN`；未连接生产数据库、未执行生产部署/迁移/切流/回滚/重启。

## 边界声明

- 未修改 `main`、未合并 PR #7、未改旧 H5、未改小程序旧目录、未改 `G:\hse-dashboard`。
- 未推送 HSE 业务源码仓库；未安装 Docker/WSL；未新增运行时依赖；未使用真实生产凭据/密码/Token。
- `working\` 为本轮辅助脚本目录，不纳入公开上传；公开上传不包含完整源码快照、私钥、生产数据或敏感个人信息。
- 第三轮完成后停止并等待 ChatGPT 独立技术审查；**未开启第四轮**，**未宣布 PRODUCTION_READY**。

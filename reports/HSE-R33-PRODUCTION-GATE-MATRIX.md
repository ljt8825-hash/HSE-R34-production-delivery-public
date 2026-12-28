# HSE-R33 生产准入门禁矩阵

- 生成日期：2026-12-28
- R33 代码候选：`integration/hse-r33-production-candidate` / HEAD `a53bd9c3f6df47f0f1280e180d627d169794d59d` / Tree `132f98059913674b3798339a3338300efbc611af`
- R33 公开交付：`ljt8825-hash/HSE-R33-production-delivery-public` / 最终 HEAD `cda7b7719f25a3333496b2ce7a249860ed4f0251` / 最终 Tree `90c66e7c6dedc04cc3f228054f41a62777ba81bf` / Blob 6013（SHA256SUMS 6009/6009，ZIP 解压 6010/6010 匹配）
- 总体状态：`PASS_WITH_GAPS`
- **生产准入：`NOT_READY`**

| 门禁项 | R33 要求 | 证据 | 结论 | 阻断/缺口 |
|---|---|---|---|---|
| 非 ASCII/Unicode 凭据检出 | 敏感字段 Unicode 值必须检出；普通中文文案不误报 | `evidence/r33/logs/r33-secret-scan-tests.log`（139/139） | PASS | 无 |
| 当前候选树凭据扫描 | 全量扫描 0 findings | `evidence/r33/credentials/r33-candidate-scan.json`（7048 文件 / 72,542,995 bytes / exit 0） | PASS | 无 |
| 公开交付最终远端凭据扫描 | 全量扫描 0 findings 且绑定对象/时间/退出码 | `release/HSE-R33-REMOTE-VERIFICATION.json > publicCredentialScan` | PASS | 无 |
| `docker-entrypoint.sh` 实际源码交付 | 公开 Tree/ZIP/SHA256SUMS 包含真实文件，不只是 diff | `evidence/r33/wp-b/r33-entrypoint-delivery-and-behavior.json`；`release/HSE-R33-REMOTE-VERIFICATION.json` | PASS | 无 |
| 启动脚本隔离行为测试 | 无密码拒绝；测试密码可进入后续流程；生产库名且无密码在任何 DB 访问前拒绝 | `evidence/r33/wp-b/r33-entrypoint-behavior.json`（A/B/C 全部 PASS） | PASS | 仅隔离 PATH 桩，不连接真实 DB |
| 相关调用方默认凭据回退 | 移除直接调用方默认数据库口令/JWT 回退 | `docker-compose.yml`、`docker-compose.vben.yml` 改为 `${VAR:?message}`；证据 JSON | PASS | 仅静态核验；未启动真实 Docker/生产容器 |
| 唯一隐患主表 | `public.hazards` 唯一白名单，`hazard_record` 不进入，空/非法配置 fail-closed | `evidence/r33/wp-c/r33-wp-c-static-recheck.json` | PASS | 仅受本轮影响的静态核验；未重复全量 E2E |
| 业务主干无新增运行时风险 | 不改业务服务/路由/PG fail-closed/AI 人工 `compliance_status` 边界 | `server/services/bizWriteService.js` 与 R32 基线无差异；R33 变更清单 | PASS（静态） | 未影响业务运行时；启动调用方更严格 fail-closed |
| 公开交付完整性 | ZIP 解压结构完整上传；候选/公开/远端/ZIP/SHA256SUMS 逐文件一致 | `release/HSE-R33-REMOTE-VERIFICATION.json`；`evidence/r33/release/r33-public-remote-final-readback.json` | PASS | 仅证明公开快照，不等同私有提交已由 ChatGPT 验证 |
| 私有代码分支 GitHub 推送 | 不伪造、不强推 | `evidence/r33/ci/r33-private-scope-check.log` | EXTERNAL_TECHNICAL_DEPENDENCY | OAuth 缺 `workflow` scope；未修改/删除六个 workflow |
| 生产凭据轮换 | 生产 PostgreSQL/管理员/JWT/Worker/飞书/WPS/COS/微信凭据轮换并验证 | `evidence/r33/credentials/r33-credential-classification.json` | NOT_EXECUTED_EXTERNAL_DEPENDENCY | `rotatedCredentials=0`；未获授权，未修改生产密钥/账号/配置 |
| GitHub Actions 真实成功 + 故意失败阻断 | 真实成功 run 与失败阻断 run | `evidence/r33/ci/r33-workflow-static-check.json` | EXTERNAL_TECHNICAL_DEPENDENCY | `workflow` scope/Actions 计费条件未恢复；未伪造 |
| 小程序真机验证 | 真机业务验证 | 沿用 R30 开发者工具预览证据 | NOT_COMPLETED | 真机/登录态不可用，未伪造 |
| 正式 PostgreSQL schema 与迁移 | 正式 schema/迁移脚本审批与执行 | 隔离环境与既有方案记录 | NOT_READY | 未执行正式迁移；未操作 `safety_dashboard` |
| 正式迁移前备份与回滚 | 正式备份、可验证恢复、回滚演练 | 沿用 R30/R31/R32 隔离环境备份恢复与回滚证据；R33 无备份逻辑改动 | NOT_READY（生产侧） | 未执行生产备份/回滚；禁止操作生产库 |
| 生产身份、角色和属地权限 | 生产账号/角色/属地权限确认 | 既有 R30/R31 证据 | NOT_READY | 未修改生产账号/权限 |
| 正式附件存储与 ACL | 生产附件存储与 ACL | 既有方案 | NOT_READY | 未部署/未验证生产 ACL |
| PC/H5/小程序受控业务验证 | 三端受控环境业务回归 | R30/R31 既有证据；R33 无业务运行时变更 | PARTIAL | 本轮仅差异回归；小程序真机未完成 |
| 备份计划与独立恢复 | 定时备份与独立恢复验证 | 既有隔离环境证据 | PARTIAL | 生产计划/生产恢复未执行 |
| 健康检查、部署和回滚 | 生产部署/健康检查/回滚演练 | 既有方案 | NOT_READY | 未部署生产、未执行正式回滚 |

## 结论

R33 只收口扫描器 Unicode 漏报边界与公开交付启动脚本完整性，不改变生产准入结论。**代码候选与公开快照核验通过不等于生产 READY**；生产状态继续保持 **`NOT_READY`**，等待 ChatGPT 独立源码审核。
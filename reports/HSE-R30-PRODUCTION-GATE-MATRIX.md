# HSE-R30 生产准入门禁表

| 门禁项 | 状态 | 证据/说明 |
|---|---|---|
| R30 统一代码候选基线固定 | PASS | R29 基线 HEAD `70995755c884ec878d6bfdde145368c3e014eff3` / Tree `7b6db1d6a12153998e530ca2dc74865d4900e9b8` / Parent `f4d0d0155f7b6c01ecb318b6b9dd8333a669bab1`；R30 代码分支 `integration/hse-r30-production-candidate` HEAD `f06df07c9b6e2762665f9cf76350ea3ffea42c64` / Tree `0a0ae1613603929582d7e18f0fc9685077572ef8` / Parent `70995755c884ec878d6bfdde145368c3e014eff3`；182 files changed，1515 insertions(+)，406 deletions(-) |
| 代码工作树干净、坐标一致 | PASS | 提交后 `git status` 干净；未修改 main、未触碰历史 PR #7、未强推、未重写 Git 历史 |
| 唯一正式隐患主表锁定 | PASS | `APPROVED_HAZARD_MASTER_TABLES`/`HAZARD_ALLOWED_MASTER_TABLES` 仅 `hazards`；`HAZARD_MASTER_TABLE=hazard_record`/空/非法 → 403 `HAZARD_MASTER_NOT_APPROVED` 且不发 SQL；缺表 503；PG 异常直出；来源标识 `hazards_unified_master`；单测 16/16 通过 |
| 统一写/读/附件/版本/提醒不跨表 | PASS | `scripts/r30/e2e-r30-master-table.cjs` exit 0；hazardId=4447、attachmentId=9，全生命周期关闭、workflow version=5、audit 5 条；`hazard_record` 9 行 digest `95c6bd5aa0cd036b8bf3ba5e673cc308` 前后不变；workflow 非 hazards 行=0；无 `hazard_record` 读写 SQL |
| 非法主表配置 fail-closed | PASS | `scripts/r30/e2e-r30-config-failclosed.cjs`：`hazard_record` 与空配置子服务均 403 `HAZARD_MASTER_NOT_APPROVED`，hazards 写入 0 行、`hazard_record` 不变 |
| 生产模板写入开关保持关闭 | PASS | `.env.example`、`deploy/config/production.env.example`、`deploy/production-r07/env.production.template`：`HAZARD_MASTER_TABLE=hazards`、`HSE_HAZARD_WRITE_ENABLED=false`；R05 env-config 74/74 通过 |
| 全仓库凭据扫描覆盖扩展 | PASS | `scripts/ci/security-scan.sh` 保留七目录 fail-closed 后调用全工作树扫描器 `scripts/ci/secret-scan.mjs`；7048 文件扫描、0 findings、exit 0；不跳过 tests/docs/acceptance；输出脱敏、exit 0/1/2 语义保留；测试 62/62 通过 |
| 当前树有效硬编码凭据清理 | PASS | 脱敏前 324 命中 → 当前树 0；154 文件当前树脱敏（86 文件 121 处旧管理员默认口令、10 处历史文档字面量、148 处测试夹具假值化）及人工修复；不重写 Git 历史；扫描报告不输出明文 |
| 历史遗留字面量披露 | PASS_WITH_GAPS | R29 历史审计：admin_default 36 commits/75 files/243 hits、db_password 20/23/44、cloud_or_generic 1/1/1、provider_token 4/5/13；当前树脱敏，历史提交保留作审计证据 |
| 生产凭据实际轮换 + 旧凭据失效验证 | NOT_EXECUTED_EXTERNAL_DEPENDENCY | rotatedCredentials=0，旧凭据失效未验证；边界禁止操作生产密钥/账户/配置；凭据门禁不得标记关闭 |
| PC 隐患统一核心闭环复核 | PASS | `scripts/r28/e2e-pc-unified.cjs` exit 0：hazardId=4448，上报幂等/列表/详情/统计/指派/整改/复核关闭；workflow 5 transitions、version=4、master closed |
| PC 五项操作回归复核 | PASS | `scripts/r29/e2e-pc-hazard-ops.cjs` exit 0：hazardId=4449、attachmentId=10；编辑/受保护字段 400/worker 与跨属地 403/匿名 401/旧 PUT DELETE 410；附件上传/ACL/软删除；旧附件 legacyId=2 只读、删除 400；版本两类来源；高风险/超期/责任人提醒 PG；软删除保留物理行/二次 404/版本记录 delete |
| R27 新增移动路由复核 | PASS | `scripts/r28/e2e-r27-new-routes.cjs` exit 0：hazardId=4437；assignable/self-list/self 详情 200；跨属地 managerB 403；匿名 401 |
| H5 部署副本与真实入口一致性 | PASS | `predeploy-guard.mjs` 33 通过/0 失败，frontend 与 `_pages_deploy` 19 文件逐字节一致，版本 `2026-12-25.r05` |
| H5 浏览器真实业务 E2E | PASS | `scripts/r28/h5-browser-e2e.cjs` exit 0：hazardId=4451、attachmentId=11；登录/上传/上报/列表/详情/指派/整改/复核关闭/附件读取 SHA256 一致；匿名 401 |
| 微信小程序项目对比与复用 | PASS | D 盘 `D:\WeChatProjects\miniprogram-1` 只读检查 157 文件，与仓库 `miniprogram/` 166 文件对比（仓库独有 9、D 独有 0）；未覆盖 D 盘、未重建 |
| 微信小程序真实构建 | PASS | 修复 `r05BusinessWrite.ts`/`v1PageAdapter.ts` 构建阻断可选链后，仓库 `tsc --noEmit` exit 0；微信开发者工具 `open`、`preview` exit 0，包 426.5 KB/436772 Byte；首次失败日志被成功日志覆盖已披露 |
| 微信小程序真机扫码验证 | EXTERNAL_TECHNICAL_DEPENDENCY | 未执行真机扫码/真机业务验证；不伪造真机通过 |
| 权限、身份与属地隔离 | PASS | 匿名 401、worker/网格巡检 403、跨属地 managerB 403、HSE 管理员 200；PC/H5/E2E 实测 |
| 附件上传/绑定/ACL/软删除/历史兼容 | PASS | `biz_attachments` 绑定、内容 SHA256 一致、越权拒绝、软删除 404 且物理行保留、旧 `hazard_attachments` 只读兼容且禁止删除 |
| AI 不代替人工 compliance_status | PASS（静态复核） | 双轨字段剥离；`standardEvaluationService` 保持 `pending` 仅人工确认修改；报告只读非 pending 且不读 `ai_verdict` |
| PG 断库 fail-closed | PASS | `scripts/r27/pg-fail-closed.cjs`：断库读写 503、写入 0 行，恢复读 200；无飞书/内存回退 |
| 备份 SHA256 与独立恢复验证 | PASS | dump 11,369,381 bytes，SHA256 `ca1d7b89b5b1f6c81789f0d7a01b7c1901c31a05fdca5c39ef40ad7e48158778`；恢复库 `test_hse_r30_restore_01`：public 表 389=389，核心表 hazards 127 / hazard_record 9 / workflow 17 / audit 58 / attachments 11 源恢复完全一致 |
| 六个 workflow 静态核对 | PASS | 六个 workflow SHA256 全部等于 R26 修复后值（`r30-workflow-static-check.json`）；安全扫描、质量门禁调用关系已核对 |
| 私有仓库 R30 候选分支推送 | EXTERNAL_TECHNICAL_DEPENDENCY | `gh` token scopes `gist, read:org, repo` 缺 `workflow`；实际 push 被拒（OAuth App 无 workflow scope），远端无该分支；未强推、未伪造 |
| 独立公开交付仓库源码快照与远端回读 | PASS | 创建并推送 `https://github.com/ljt8825-hash/HSE-R30-production-delivery-public`；应用源码与候选源码逐文件 Blob SHA/大小/SHA256 核对，远端回读验证记录于该仓库 `release/HSE-R30-REMOTE-VERIFICATION.json` |
| GitHub Actions 真实成功 + 故意失败阻断 run | EXTERNAL_TECHNICAL_DEPENDENCY | workflow scope/计费条件未恢复，未执行真实 run；不伪造 CI 成功 |
| 部署脚本语法与静态门禁 | PASS | `deploy/*.sh`、`deploy/scripts/*.sh`、`scripts/ci/*.sh` `bash -n` 通过；`scripts/deploy/*.cjs` `node --check` bad=0；修复 `deploy/deploy.sh` 语法错误与默认 Grafana 凭据展示；备份/回滚/健康检查脚本存在 |
| 文档分支提交与远端交付 | PASS（以远端回读为准） | `docs/hse-r30-closure` 已提交并推送至私有 `ljt8825-hash/HSE`；远端 SHA 通过 `git ls-remote`/GitHub API 核对，不在报告内自引用自身提交 SHA |
| 生产迁移/部署/生产门禁 | NOT_READY | 未部署生产、未操作 `safety_dashboard`、未执行正式迁移、未修改生产配置；正式迁移需迁移方案、DDL、备份与回滚策略及项目所有者明确授权 |

**最终判定：`PASS_WITH_GAPS`；生产准入：`NOT_READY`。由 ChatGPT 独立源码审核，MainAgent 不自行宣布生产 READY。**
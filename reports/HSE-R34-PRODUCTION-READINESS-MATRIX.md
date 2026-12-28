# HSE-R34 生产准入矩阵

- 生成日期：2026-12-28
- R34 统一代码候选：`integration/hse-r34-production-candidate` / HEAD `02d7129d8822f31d470669d9974e9408ad7c26f0` / Tree `685fa794db0c1fb9757d5e7f6fd01df4c3df8f2a` / Parent `a53bd9c3f6df47f0f1280e180d627d169794d59d`
- 生产准入：**`NOT_READY`**
- 结论口径：静态代码门禁通过不等于生产 READY；生产 live 数据库、凭据轮换、正式迁移/ACL、部署/回滚、真实 Actions、小程序真机仍是独立门禁。

| 检查对象 | 代码路径或配置路径 | 实际证据 | 测试结果 | 风险等级 | 是否阻断受控上线 | 责任动作 | 是否需要用户授权 |
|---|---|---|---|---|---|---|---|
| 安全扫描器残余漏报收口（占位符词段、URL 凭据） | `scripts/ci/secret-scan.mjs`、`scripts/ci/test-security-scan.sh` | `evidence/r34/logs/r34-secret-scan-tests.log`；`evidence/r34/credentials/r34-candidate-scan.json` | 168/168 通过（139 既有 + 29 新增）；候选全量 7048 文件 / 72,556,632 bytes / 0 findings / exit 0 | 高 | 否（代码门禁 PASS） | 持续在 CI/本地执行扫描；公开远端最终扫描以 `release/HSE-R34-REMOTE-VERIFICATION.json` 为准 | 否 |
| 生产 Compose 与运行时凭据外部注入 | `docker-compose.yml`、`docker-compose.vben.yml`、`docker-compose.production.yml`、`deploy/docker-compose.production.yml`、`Dockerfile` | `evidence/r34/wp-b/r34-compose-static-check.json`、`r34-wp-b-inventory.json` | 4/4 Compose 静态插值+YAML 解析 PASS；所有 `POSTGRES_PASSWORD/DB_PASSWORD/JWT_SECRET/JWT_REFRESH_SECRET/PGPASSWORD` 必填 `:?`，缺失 fail-closed；本机无 Docker CLI，未启动容器 | 高 | 否（静态配置 PASS；容器运行未验证） | 上线前在受控主机实际执行 `docker compose config` 与健康检查；不得写入默认口令 | 否（仅静态检查）；实际启动需另行授权 |
| 启动脚本默认口令 fail-closed 与交接 | `docker-entrypoint.sh` | `evidence/r34/wp-b/r34-entrypoint-behavior.json`、`evidence/r34/logs/r34-wp-b` 对应日志 | 隔离 PATH 桩 A/B/C 全部 PASS：无密码退出 1 且拒绝默认口令、DB 工具调用 0；测试密码进入启动流程且未泄漏；生产库名无密码在任何 DB 访问前拒绝 | 高 | 否（隔离行为 PASS） | 保留 A/B/C 回归；生产部署前复测目标镜像入口 | 否 |
| 备份/恢复脚本凭据必填 | `deploy/backup-db.sh`、`deploy/cron-backup.sh`、`server/scripts/backup.sh`、`server/scripts/restore.sh`、`deploy/docker-compose.production.yml` backup | WP-B 差异与 `r34-wp-b-inventory.json` | 脚本语法通过；空 `DB_PASSWORD` 均 fail-closed exit 1；`backup` Compose `PGPASSWORD` 必填；未执行生产备份/恢复 | 高 | 是（生产备份/恢复未验证） | 获得授权后执行生产备份前检查、独立恢复验证和回滚演练，记录结果 | **是** |
| 正式 PostgreSQL live schema/迁移/约束/索引 | `scripts/import_schema.sql`、`server/db/migrations/**`、`server/config/dbPoolOptions.js`、`server/config/db.js` | `evidence/r34/wp-c/r34-wp-c-static-recheck.json` | 静态 SQL 存在 `hazards` 表及 8 个 `idx_haz_*` 索引；生产环境缺 `DB_PASSWORD` fail-closed；**未连接生产库，live schema/约束/迁移未验证** | 高 | 是（生产 schema/迁移未完成） | 授权后按审批迁移清单执行正式 PG 迁移、校验表/索引/外键/约束 | **是** |
| 隐患唯一主表 `public.hazards` 与 `hazard_record` 禁止写入 | `server/services/bizWriteService.js` | `r34-wp-c-static-recheck.json`：`HAZARD_ALLOWED_MASTER_TABLES=['hazards']`；`hazard_record` 不在白名单；空/非法配置 fail-closed；写链注释明确绝不写飞书 | 静态核验 PASS；本轮未修改该业务运行时文件 | 高 | 否（代码门禁 PASS） | 保持白名单与配置模板，不对其他表开放隐患写入 | 否 |
| PG 故障不回退飞书写入、写失败不假成功 | `server/services/bizWriteService.js`、`server/config/db.js`、`server/config/dbPoolOptions.js` | 同上；`server/config/db.js` fail-closed、禁用内存降级；`bizWriteService.js` 明确 `NOT_FEISHU` 写底座 | 静态核验 PASS；未重复全量 E2E | 高 | 否（代码门禁 PASS） | 受控环境改前回归写失败/故障注入用例 | 否 |
| 核心业务闭环（检查→上报→指派→整改→复查→关闭） | `server/app.js`、`server/services/hazardService.js`、`hazardRectificationService.js`、`inspectionHazardBridgeService.js`、`server/routes/hazards.js`、`hse-chain.js` | `r34-wp-c-static-recheck.json` routes 全部存在；WP-C 静态检查 | 路由/服务静态存在；本轮未重新执行全量 E2E；需保持既有 R30/R31 受控验证基线 | 高 | 否（代码存在；未新阻断） | 上线前在受控环境按核心闭环做一次最终端到端冒烟（不连生产写库） | 否（隔离执行）；生产切流需授权 |
| 附件上传/访问权限 | `server/routes/files.js`、`mobileV1Attachments.js`、`attachmentService.js`、`mobileV1` 附件路由 | 静态检查：强制认证、角色白名单、归属校验、非所有者下载/删除拒绝；`/api/files` 已挂载 | 静态 PASS；生产附件存储/ACL 未验证 | 高 | 否（代码门禁 PASS）；生产 ACL 见下行 | 保持附件权限测试；生产文件存储与 ACL 另行验证 | 生产 ACL 需**是** |
| 生产附件存储与 ACL | 部署目录/对象存储配置/生产环境 | 仅代码与方案；本轮未部署/未操作生产 | 未验证 | 高 | 是 | 授权后核对生产上传目录、对象存储、访问控制与备份 | **是** |
| 三违/台账/乡镇月度年度考核/培训/周例会/事故/保险/人员/车辆/属地/提醒 | `server/app.js` 路由挂载；`hse-assessment-monthly`、`hse-meeting-records`、`training`、`accidents`、`insurance`、`personnel`、`vehicles`、`alerts`、`notifications`、`reminderService.js` | `r34-wp-c-static-recheck.json`；路由挂载扫描；服务文件存在 | 静态存在；未重复全量业务 E2E；未发现新的硬阻断代码缺陷 | 中 | 否（不将一般完善升级为硬门禁） | 按上线范围安排受控回归；优先处理真实用户验收中发现的问题 | 否 |
| 身份与权限（`hse_manager` 兼容、禁止 `safety_manager`） | `server/middleware/auth.js`、`roles.js`、`app.js`、权限映射文件 | `r34-wp-c-static-recheck.json` roleCheck；`safety_manager` 仅注释/委员会成员类型/拒绝测试；JWT/auth 文件本轮未改 | 静态 PASS；`hse_manager` 存在，错误角色无权限映射 | 高 | 否（代码门禁 PASS） | 不进行 JWT/登录架构改写；生产账号/角色上线前由授权流程核对 | 生产账号变更需**是** |
| AI 建议与人工 `compliance_status` 边界 | `server/controllers/aiAnalysisTaskController.js`、`aiV2Controller.js`、`services/standardEvaluationService.js`、`reportService.js` | `r34-wp-c-static-recheck.json` aiHumanBoundary | 静态 PASS：AI 控制器剥离 `compliance_status/checked_by/checked_at/manual_remark`；评价明细保持 `pending`；报告不读取 AI 判定 | 高 | 否（代码门禁 PASS） | 保持双轨制，禁止 AI 写人工结论 | 否 |
| 生产凭据轮换（PG/管理员/JWT/Worker/飞书/WPS/COS/微信） | 生产环境变量/密钥存储/供应商后台 | 本轮未执行；`rotatedCredentials=0`；`NOT_EXECUTED_EXTERNAL_DEPENDENCY` | 未执行，旧凭据失效未验证，新凭据可用未验证 | 高 | 是 | 由用户授权并按轮换顺序执行、验证旧失效/新可用；不得写入 Git | **是** |
| 正式部署、健康检查与生产回滚 | `deploy/deploy.sh`、`deploy/rollback.sh`、`scripts/deploy/*`、生产主机 | 脚本存在、静态无默认凭据；本轮未部署/未执行回滚 | 未执行 | 高 | 是 | 授权后执行受控部署、健康检查、回滚演练与切流审批 | **是** |
| GitHub Actions 真实成功与故意失败阻断 | `.github/workflows/*`（6 个既有 workflow，未修改） | `evidence/r34/wp-d/r34-wp-d-inventory.json`；`gh run list` 最近 runs 均 failure/0s、jobs=[]；token scopes 缺 `workflow` | 无真实成功 run；无认证的失败阻断 run | 中 | 是（若以 Actions 作为上线 CI 门禁） | 用户执行 `gh auth refresh -h github.com -s workflow` 并确认 Actions 启用/计费；授权后触发验证 | **是** |
| 微信小程序真机验证 | `miniprogram/`、`D:\WeChatProjects\miniprogram-1` | `evidence/r34/wp-d/r34-wp-d-inventory.json`：文件/页面对照完成，真机 `completed=false` | 未完成；仅盘点，无真机/体验版验证 | 中 | 是（若小程序纳入本次受控上线） | 准备开发者工具、真机、体验成员账号、合法域名；按 WP-D 步骤验证 | **是** |
| 公开交付完整性与远端一致性 | 公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public`、ZIP、SHA256SUMS、逐文件核验 | `release/HSE-R34-REMOTE-VERIFICATION.json`（公开仓库）；`evidence/r34/release/r34-public-remote-final-readback.json`（文档分支回读） | 以最终远端核验记录为准；公开快照验证不等同私有候选已被 ChatGPT 独立审核 | 中 | 否（交付证据门禁，不替代生产门禁） | 保留公开仓库/ZIP/SHA256SUMS/逐文件/远端扫描绑定记录 | 否 |

## 硬门禁汇总结论

1. **代码级硬门禁**：扫描器边界、唯一隐患主表、PG fail-closed/不回退飞书、身份角色、AI 人工边界、生产 Compose 必填凭据、entrypoint 隔离行为均 PASS（静态/隔离证据）。
2. **生产侧硬门禁**：生产凭据轮换（0）、正式 PG 迁移/live schema、生产 ACL/附件存储、正式部署与回滚、生产备份恢复验证均**未完成**，直接阻断受控上线；Actions 真实成功 run、小程序真机验证为外部/设备依赖，若作为本次上线门禁亦阻断。
3. 一般性业务功能完善不升级为硬门禁；但生产环境真实数据正确性、身份权限、持久化、异常处理、备份恢复和生产安全事项继续保留硬约束。

**生产准入：`NOT_READY` → 等待用户授权执行生产动作及 ChatGPT 独立验收。**
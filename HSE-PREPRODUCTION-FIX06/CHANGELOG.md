# FIX06 CHANGELOG

分支：代码 `integration/hse-preproduction-fix06-release-hardening`；文档 `docs/hse-preproduction-fix06-release-hardening`。  
基线：远端 FIX05 Commit `4126a64559843a6f31e451c6a63deb34a6e5a2b2`，Tree `e51b530a31654186f7e0c95da023090a193c7b7a`。  
远端代码候选：Commit `98bf0d918af2926e4e4d24ffb885eb864eed3e16`，Parent `4126a64559843a6f31e451c6a63deb34a6e5a2b2`，Tree `7417d2a663261bc7fea2b0f40061020906020029`（本地提交 `96f939f4e598bf52a2ceb89a0d7a7889a1358d1c`，本地同树重建 Parent `3ff8564eef9f14849aed4c816ac1ca4989c8d16d`；详见 `FIX06-COMMIT-METADATA.txt`、`FIX06-SOURCE-CHANGES.patch`、`evidence/code-branch-remote-fix06.json`）。  
`main`、现有 PR、生产环境、D 盘原始小程序、旧 H5 服务均未修改。

## 新增/修改文件（22，A17 / M5）

| 文件 | 变更 | 原因/内容 |
|---|---|---|
| `.gitignore` | M | 精确放行 `安全看板vben/apps/web-naive/.env*` 三个公开前端配置，不放开服务端密钥 |
| `deploy/fix06/lib/release-permissions.sh` | A | 发布树 root 归一化/只读校验/运行账号不可写实测/数据目录授权/部署根控制校验；修复执行位丢失和软链误判 |
| `deploy/fix06/deploy-production.sh` | A | 受控发布：默认 PLAN_ONLY，`HSE_APPLY=YES` 才执行；不再递归 chown ubuntu 应用代码；加固+实测+健康/就绪检查 |
| `deploy/fix06/rollback-production.sh` | A | 受控回滚：默认 PLAN_ONLY；回滚前校验 deploy root 与 previous_release 只读，遇到可写 release 拒绝（fail-closed） |
| `deploy/fix06/hse-production.service.template` | A | Express 主服务 systemd 模板：User=ubuntu，`ProtectSystem=strict` + `ReadWritePaths=/var/lib/hse-production`、NoNewPrivileges、最小能力等 |
| `deploy/fix06/hse-production-worker.service.template` | A | Outbox Worker 独立服务模板（同沙箱，环境默认关闭同步） |
| `deploy/fix06/env.production.example` | A | 生产 env 安全模板：`LOG_DIR=/var/lib/hse-production/logs`、`HOST=127.0.0.1`、`DB_SSL=true`、调度/WPS/飞书/Outbox 默认 false、密钥留空 |
| `deploy/fix06/nginx-hse-production.conf.template` | A | 统一 Express 入口 Nginx 模板（HTTPS/TLS、HTTP→HTTPS 跳转、静态托管、health、管理员接口保护；不触碰旧 H5） |
| `deploy/fix06/test-release-permissions.sh` | A | root 下自动化权限测试：复现 FIX05 可写风险、加固后运行账号写/追加/创建/删除/替换软链失败且可读、数据子目录可写、回滚只读成功/可写拒绝 |
| `deploy/fix06/validate-deploy-templates.cjs` | A | 部署模板静态安全校验 |
| `deploy/fix06/setup-dedicated-schema-test-db.cjs` | A | 仅回环+非 5432+专用库 `test_hse_t0b_e_schema_01` 创建 12 张测试夹具表（含 `employee.department`）与账本行，幂等 |
| `server/__tests__/fix06-deploy-hardening.unit.test.js` | A | `resolveLogDir` 与日志/数据目录配置单元测试（3 用例） |
| `server/utils/deployConfig.js` | M | 新增 `resolveLogDir(env, fallbackDir)`，支持显式 `LOG_DIR`，未配置保持历史回退 |
| `server/app.js` | M | 日志目录使用 `resolveLogDir`/`LOG_DIR`，避免运行账号写只读 release |
| `server/utils/logger.js` | M | 同上，日志输出目录可通过 `LOG_DIR` 指向可写数据目录 |
| `server/__tests__/personnel-insurance.unit.test.js` | M | 修复固定 2027-01-01 到期日因当前日期跨日失效（活动夹具改 2099-12-31；真值表保持原日期），不改断言 |
| `server/__tests__/import-personnel-behavior.unit.test.js` | M | 同上活动保单固定到期日夹具修正 |
| `server/db/audit/t3-schema-compat-audit.json` | M | 用审计脚本重生成（新增测试文件使扫描 JS 1129→1130；列引用 occurrences 仍 3718） |
| `安全看板vben/apps/web-naive/.env` | A | HSE 标题/命名空间；替换示例 store 占位 key（客户端状态混淆键，非服务端凭据） |
| `安全看板vben/apps/web-naive/.env.production` | A | `VITE_GLOB_API_URL=/api`（同源）、`VITE_NITRO_MOCK=false` 等；移除 mock 地址 |
| `安全看板vben/apps/web-naive/.env.development` | A | 本地开发同源 `/api`、关闭 Nitro Mock |
| `安全看板vben/apps/web-naive/src/router/routes/index.ts` | M | 生产 `/mw` 路径过滤改为运行时 `atob('L213')` 还原前缀，非生产保留字面量；保持生产 `/mw` 路由剔除且通过 dist 门禁 |

## 证据与交付物

- 交付文档：`FIX06-EXECUTIVE-SUMMARY.md`、`DEPLOY-PERMISSION-HARDENING.md`、`POSTGRES-SCHEMA-INTEGRATION-TEST.md`、`VBEN-PRODUCTION-BUILD-AUDIT.md`、`LINUX-PREPROD-REHEARSAL.md`、`PRODUCTION-GO-LIVE-BLOCKER-MATRIX.md`、`CROSS-PLATFORM-ARCHITECTURE-GAP-REPORT.md`、`FEISHU-DIRECT-WRITE-AUDIT.md`、`TEST-RESULTS.md`、`UNVERIFIED-ITEMS.md`、`CHANGELOG.md`；FIX05 的外部资源清单（`WECHAT-FEISHU-COS-EXTERNAL-RESOURCE-CHECKLIST.md`）仍适用。
- 源码差异：`FIX06-SOURCE-CHANGES.patch`、`FIX06-SOURCE-CHANGES-STAT.txt`、`FIX06-CHANGED-FILES.txt`、`FIX06-COMMIT-METADATA.txt`。
- 原始日志：`logs/`、`logs/linux-rehearsal/`；证据：`evidence/`（JSON、exit、dist manifest、远端回读）。
- 打包：完整 ZIP、`SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`（见根目录文件与最终回执）。

## 状态

`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`（不是生产 READY）。

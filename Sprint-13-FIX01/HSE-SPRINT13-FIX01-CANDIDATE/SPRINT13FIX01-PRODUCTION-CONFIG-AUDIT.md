# SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT — 生产配置审计要点（FIX01 增补）

> 基线：`F:\hse-sprint13\deliverables\SPRINT13-PRODUCTION-CONFIG-AUDIT.md`（只读参考，未修改）。本文件为 FIX01 轮实测增补；未覆盖项沿用基线报告。

## 1. 范围与方法

- 分支 `fix01/wp-f-runtime`，基线 `53933c1…`，提交 `0eaf9ad0…`。
- 方法：仓库静态审查 + 隔离环境实跑门禁探针与单元测试；未读取任何生产真实秘密，未连生产环境。
- 证据：`F:\hse-sprint13-fix01\evidence\wp-f-runtime\app\config-secret-cos.json`、`app/versions-lockfile-audit.json`、`tests/env-guard-unit.log`、`tests/upload-static-unit.log`。

## 2. 秘密与配置 fail-closed 实测

### 2.1 秘密守卫（探针 26 断言 `allPass=true`，exit 0）

| 场景 | 守卫结论 | 代码判定 |
|------|----------|----------|
| 缺 JWT_SECRET | 拒绝（MISSING） | 启动校验 exit 1，无秘密泄漏 |
| 缺 JWT_REFRESH_SECRET | 拒绝（MISSING） | 同上 |
| 缺 DB_PASSWORD | 拒绝（MISSING） | 同上 |
| 空 DB_PASSWORD / POSTGRES_PASSWORD | 拒绝（EMPTY） | 同上 |
| 占位符 JWT_SECRET | 拒绝（PLACEHOLDER） | 同上 |
| 弱默认 DB_PASSWORD / POSTGRES_PASSWORD | 拒绝（WEAK_DEFAULT） | 同上 |
| 过短 JWT_SECRET | 拒绝（TOO_SHORT） | 同上 |
| POSTGRES_PASSWORD 与 DB_PASSWORD 不一致 | 拒绝（PASSWORD_MISMATCH） | 同上 |
| 合法合成配置 | 通过 | 守卫 `ok=true` |

- 各拒绝用例 `secretLeak=false`；env-guard 单元回归 13 项全过（`tests/env-guard-unit.log`，exit 0）。

### 2.2 COS 附件存储守卫

- 缺 `COS_SECRET_ID/SECRET_KEY/BUCKET/REGION`：构造即抛 `COS 存储凭证未配置`；签名路径同样拒绝。
- 对象键防穿越：`hse/../x`、`/x`、`a\b`、`../secret.png` 全部拒绝（非法对象键，禁止穿越或以 `/` 开头）。
- 预签名 TTL：钳制上限 600s；Authorization 串不泄漏 secretKey；错误信息 `[REDACTED]` 脱敏。
- 生产环境默认禁止启用 mock 附件存储驱动；隔离运行使用 `ATTACHMENT_STORAGE=mock`。

### 2.3 存储权限单测（26 项全过，exit 0）

- 匿名读 `/uploads` 401；孤儿图片普通用户 403、admin 可读；非图片目录强制 attachment + nosniff；活动/非白名单类型（html/svg/json/无扩展名）即使 admin 也 403。
- 防路径穿越/编码斜杠/反斜杠/空字节/dotfiles/目录列表；`st` 令牌绑定路径、≤300s、防篡改、过期拒绝。
- 证据：`tests/upload-static-unit.log`。

## 3. 日志与脱敏审计

- 结构化日志（`server/utils/logger.js` + `middleware/requestLogger.js`）：JSON 字段含 `timestamp/level/message/requestId/method/url/statusCode/responseTimeMs/ip/userAgent/env/service/version`。
- 敏感查询参数 `st/token/access_token/refresh_token/id_token/jwt` 打 `***`；本轮扫描应用日志与服务日志，未发现 DB 密码 / JWT 明文。
- 审计写入：`sys_operation_log(user_id,username,action,module,description,ip_address,status_code,detail jsonb,created_at)`；隔离库抽样 11 条种子记录；审计写失败不阻断主流程。

## 4. 依赖与 lockfile 来源

- Node `v22.23.2`（engines `>=22.18.0`）。
- 已装关键版本：express 4.22.2、pg 8.22.0、jsonwebtoken 9.0.3、bcrypt 6.0.0、bcryptjs 3.0.3、multer 1.4.5-lts.2、winston 3.19.0、ws 8.21.1、dotenv 16.6.1、cors 2.8.6、helmet 8.2.0、compression 1.8.1、express-rate-limit 8.5.2。
- `server/package-lock.json`：616 个 resolved 源 = `registry.npmjs.org`(79) + `registry.npmmirror.com`(537)；**无 git/私有/非 registry 源**。证据 `app/versions-lockfile-audit.json`。

## 5. 未实证 / NOT_RUN / EXTERNAL_BLOCKED（不记 PASS）

| 项 | 状态 | 说明 |
|----|------|------|
| 生产真实秘密注入、`.env` 来源与最小权限核查 | EXTERNAL_BLOCKED | 无生产授权，未读进程环境/配置文件 |
| 生产 COS 桶策略/防盗链/预签名 TTL/服务端加密实核查 | EXTERNAL_BLOCKED | 隔离无凭据 |
| 生产 Nginx 启用配置/TLS/上游、Cloudflare Worker 线上版本与 Secret | EXTERNAL_BLOCKED | 未授权只读核查 |
| 线上告警/APM/日志采集挂接 | NOT_RUN | 未接入观测链路 |
| 生产环境变量与守卫在真实 production NODE_ENV 下的实跑 | NOT_RUN | 本机隔离为 test 模式 |

## 6. 提交回执

- HEAD `0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`，parent `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`，tree `34c61d5a5cee1702b438e72c94ddbdd19fae75c9`。
- 改动：`deploy/tests/sprint13/fp-self-test.cjs` 库名环境适配（1 文件 +2/-2）；未提交 t3 审计 JSON；未 push/合并。

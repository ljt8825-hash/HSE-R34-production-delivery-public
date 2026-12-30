# 06 WP-E 凭据安全只读核验

> 状态：**`CREDENTIAL_AUDIT_STATUS=PARTIAL — EXTERNAL_BLOCKED`**。  
> 未修改任何生产凭据、未扩历史改写授权、未强制推送、未输出任何秘密值。没有生产 PG 认证信息/用户 password_hash 的只读接口，因此生产数据库用户层复用与轮换无法在本轮完全核验，继续按潜在泄露管理。

## 1. 生产腾讯云只读核验

- 读取 `/home/ubuntu/h5-mobile.env` 的**键名列表**（未输出任何值）：`CF_ALLOWED_ORIGINS, FS_APP_ID, FS_APP_SECRET, FS_APP_TOKEN, FS_HAZARD_TABLE_ID, FS_IDENTITY_TABLE_ID, FS_LEDGER_TABLE_ID, FS_PATROL_PRODUCTION_TABLE_ID, FS_ROSTER_TABLE_ID, JWT_VERIFY_SECRET, WORKER_SESSION_SECRET`。
- 未发现 DB 连接键（无 `DB_HOST/DB_PASSWORD/POSTGRES_PASSWORD`）；旧 H5 只含飞书与 Worker/JWT 配置。
- 对 4 个已知历史测试/隔离字符串做只读逐字节匹配（口令、隔离 DB 口令、旧 test JWT、旧 test Refresh JWT）：**4 项均 no match**（仅输出 yes/no，不打印值）。
- 旧 H5 Worker 使用飞书应用凭据与 `JWT_VERIFY_SECRET/WORKER_SESSION_SECRET`，属于高权限凭据入口；本轮未读取其值、未轮换、未关闭，列为生产上线前需要审批的轮换/最小权限对象。
- 未登录生产 PostgreSQL，无法核验：生产数据库用户/角色是否复用历史测试口令、是否存在硬编码/公开日志泄露、旧 H5 账号是否保留不必要高权限。

## 2. 候选仓库静态秘密扫描

工具：`F:\hse-sprint10\evidence-fix03-security\scan-secrets.cjs`（与历史一致），输出 `evidence/credential-scan-server.json`、`evidence/credential-scan-deploy.json`。

- `server/` 扫描：`totalFindings=359`（`SENSITIVE_ASSIGNMENT=330`、`AUTHORIZATION_BEARER=28`、`POSTGRES_URI=1`）；其中绝大多数位于 `__tests__/*.unit.test.js` 和 `test/` 固定夹具（假 token / 测试口令占位），非生产运行路径。
- 非测试文件命中 106 条，集中在：`.env.example`（空值占位）、本地测试 setup（`test/setup.js` 等已知测试 secret）、备份脚本与配置模板中的变量引用（如 `${...}` / 示例占位）；未发现真实格式的生产数据库连接串或真实云密钥。该分类为静态扫描人工初筛，不是对历史提交密钥合法性的证明。
- `deploy/` 扫描：`totalFindings=37`，全部为既有 `deploy/README.md`、`ci/secret-scan.mjs` 规则样例、旧部署模板/备份脚本中的占位/变量引用；**本轮新增 `deploy/fix04/*` 为 0 命中**（已把注释/工具中的误报字面量移除）。
- 历史 6 处旧测试口令文件（`SPRINT10-FIX01/02`、`Sprint-12` 等）继续保留原状，未修改、未扩历史改写授权、未强推；其历史风险见 FIX03 `08_WP-G`.

## 3. 公开证据包扫描

打包后对最终 `Sprint-13-FIX04/` 目录执行同一扫描，结果：`totalFindings=1`（`SENSITIVE_ASSIGNMENT=1`，仅 `logs/jest-full.log` 第 3950 行 Jest 用例标题中的 6 位纯数字占位弱口令赋值测试断言，不属真实凭据）；原始 JSON/日志随包提供（`evidence/credential-scan-release.json`、`logs/credential-scan-release.log`、分析 `evidence/credential-scan-release-analysis.md`）。不删除原始 Jest 日志、不隐瞒命中。所有真实秘密、生产 IP/域名、私有密钥文件、数据库 dump、隔离环境密钥文件均排除在公开包之外。

## 4. 影响范围与轮换方案（需审批，不执行）

| 对象 | 当前判定 | 建议动作（ChatGPT/用户授权后） |
|---|---|---|
| 生产旧 H5 的飞书 App Secret / App Token | 未知是否曾在公开仓库或日志中出现；按潜在泄露处理 | 在飞书开发者后台创建新应用密钥并双钥过渡后吊销旧钥；审计调用来源/权限范围；缩小应用权限到实际所需多维表 |
| `JWT_VERIFY_SECRET` / `WORKER_SESSION_SECRET` | 未发现与已知 FIX01 测试值匹配；生产与候选 `JWT_SECRET/JWT_REFRESH_SECRET` 必须分离 | 候选部署生成独立强随机值；旧 H5 切换后轮换旧值并观察登录/会话影响 |
| 生产 PostgreSQL 用户口令 | 无只读核查入口（EXTERNAL_BLOCKED） | 由 DBA 只读查询 `pg_roles.rolpassword` 哈希（不导出明文）与连接审计，确认是否含历史测试账号；如复用以 `ALTER ROLE ... PASSWORD` 轮换并通知连接方（变更单审批后） |
| 历史测试账号/口令 | 仅隔离/测试夹具范围；生产旧 H5 env 未匹配 | 不扩大历史改写；若生产 DB 存在同名/同口令账号，立即停用/轮换；后续提交继续避免硬编码测试口令字样（用环境变量/夹具生成） |
| 旧 H5 保留的高权限凭据 | 仍在线且具备飞书表写权限 | 切换阶段最小化飞书权限、限制来源、审计访问日志；旧入口关闭后吊销应用凭据 |

## 5. 状态

- `CREDENTIAL_AUDIT_STATUS=PARTIAL — EXTERNAL_BLOCKED`（已知测试字符串生产 env 未命中；生产 DB 用户层复用/硬编码历史泄露无法完全核验）；
- 候选与公开证据包未发现真实凭据泄露；不因扫描/匹配结果而宣称生产秘密全部安全。
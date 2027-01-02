# HSE-FIX07-SECURITY-FIX01 — 发布安全门禁与路径穿越定向补强证据包

## 1. 范围与固定基线
- 仓库：`ljt8825-hash/HSE`
- 固定基线 Commit/Parent：`bdc974286d7094c6077af02dc6d0d12b7ffb590a`
- 固定基线 Tree：`0a1b67b3562bde70b63887b54c431bd8157ff362`
- 原分支：`integration/hse-preproduction-fix07-release-tree-security`
- 新代码分支：`integration/hse-fix07-security-fix01`
- 新文档分支：`docs/hse-fix07-security-fix01`
- 本轮只做安全定向修复：未重写业务模块，未修改 Vben/小程序/生产配置，未合并 main，未部署/重启/写入生产环境。

## 2. 远端代码提交
- Remote Commit：`532f8ae43379481d3922f254c93a61e8a6f8b6de`
- Remote Tree：`f5e032234975401bcacbc5bd38b8061c2603d8d5`
- Remote Parent：`bdc974286d7094c6077af02dc6d0d12b7ffb590a`
- 本地同树候选 Commit：`f355c515ef7af2a7d94a87e43b00fd16ec7258d1`（Parent `85a41a91c3454b8508c467426659db24e466d131`；同树重建说明见 FIX01-COMMIT-METADATA.json）
- 修改文件数：7

## 2.1 远端文档提交
- Docs Branch：`docs/hse-fix07-security-fix01`
- Docs Remote Commit：`1f9c139ad9cd83dfc77b65343250e027028fae84`
- Docs Remote Tree：`5258b00992040c4b459c6245ca38ca46d43bc3fc`
- Docs Remote Parent：`bdc974286d7094c6077af02dc6d0d12b7ffb590a`
- 文档文件数：18（顶层证据说明 + REPORTS/，不含原始 evidence/）
- 文档分支远端回读：`evidence/docs-branch-remote-fix01.json`

## 3. 修复摘要
### P0-1 发布路径穿越（deploy/fix07/deploy-production.sh + lib/release-permissions.sh）
- `HSE_RELEASE_ID` 严格白名单：仅允许 `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`；显式空值、`/`、`\\`、`..`、绝对路径、控制字符、异常长度一律 fail-closed。
- 解析部署根/releases canonical realpath；目标不存在时解析 canonical parent 必须等于 releases 真实目录；目标已存在时拒绝软链接并校验 canonical 目标直接位于 releases/ 下。
- 攻击测试覆盖 `../../etc`、`../outside`、`/tmp/evil`、`a/../../etc`、已存在外部软链接目标、正常 commit SHA 与时间戳；全部证明未在发布根外创建/修改/删除文件。

### P0-2 回滚目标路径校验（deploy/fix07/rollback-production.sh + lib/release-permissions.sh）
- `previous_release` 文件必须非软链接且为 root:root 不可组/其他写；内容必须单行绝对路径。
- 对目标执行 canonical realpath，要求严格为 `$DEPLOY_ROOT/releases/` 的直接真实子目录；拒绝 /tmp、/etc、/var/lib、`releases/../../tmp/...` 及经过软链接跳转外部的目标。
- 校验目标目录、server/web 目录、server/app.js 与 web/index.html 的真实路径、非软链接、root:root 所有权与权限；随后继续执行全树 root 只读、FIX07 symlink 与敏感信息门禁，全部通过后才切换 current。
- 恶意 previous_release 全部拒绝且 current 不变；正常历史 release 允许；最小隔离回滚冒烟实际切回上一历史 release 并通过健康与 DB 就绪检查。

### P0-3 敏感信息扫描器补强（deploy/fix07/release-tree-security.cjs）
- 删除 `.git` 静默跳过；正式 release 发现任何 `.git` 目录/文件、`.git-credentials`、`.gitconfig` 明确以 `FORBIDDEN_GIT_METADATA` 拒绝。
- 不再读取前 2MB 或按二进制扩展名跳过：所有普通文件按 1MiB 块 + 128KiB 重叠扫描，跨块匹配私钥/Token/赋值；最大单文件 32MiB、总预算 1GiB；超限/读取失败/未知执行能力一律拒绝并进入明确的 unscanned 状态，绝不默认 PASS。
- JSON 报告记录文件总数 filesTotalCount、实际扫描字节数 totalBytesScanned、未扫描文件数 unscannedFilesCount、unscannedFiles 原因、rejectionReasons、scanPolicy 等。
- 修复 `val.includes('(')` 过宽放行：改为表达式分析；含非占位符字面量的拼接、字面量+函数调用、模板硬编码、对象属性字面量一律拒绝；保留 `process.env.*`、`String(process.env.X || '')`、`resolveSecret()`、`crypto.randomBytes(...).toString('hex')` 等合法运行时引用不误报；无法解析的复杂表达式默认拒绝。
- 实际候选发布源扫描：1754 文件全部扫描，26,920,346 字节，0 未扫描，0 发现，PASS。

### P1 环境文件与就绪凭据路径安全
- `/etc/hse-production.env` 与 `HSE_READINESS_TOKEN_FILE`：非软链接、realpath 与规范路径一致、root:root、环境文件精确 0600、token 0600/0400、父目录 root 且组/其他不可写、token 字符白名单且非空。
- `create_curl_auth_config` 以 umask 077 + mktemp + chmod 0600 生成临时 curl 配置，stdout 仅输出文件路径，不输出 token/JWT/密码/环境变量值；日志已扫描确认无真实凭据值。
- 部署/回滚在切换 current 前完成 token 文件校验；健康/就绪临时 JSON 改用 mktemp 0600。

## 4. 回归与隔离冒烟结果（WSL2 hse-fix07，root/systemd，隔离测试环境）
- 原 FIX07 40/40 安全攻击测试：PASS（`REPORTS/old-40-security-tests.log`、`evidence/regression-final/fix01-old40-security.log`）。
- 原 FIX07 模板 44/44 校验：PASS（`REPORTS/validate-deploy-templates-44.log`、`evidence/regression-final/fix01-validate44.log`）。
- 权限矩阵测试：PASS（`PERMISSION_TEST_PASS`，`REPORTS/permission-matrix.log`）。
- FIX01 路径穿越/回滚/P1 定向测试：57/57 PASS（`REPORTS/path-traversal-report.json`、`REPORTS/rollback-path-report.json`、`REPORTS/p1-secret-path-report.json`）。
- FIX01 扫描器补强测试：34/34 PASS（`REPORTS/scanner-test-report.json`；含超大文件拒绝未扫描字段验证、`.git` 拒绝、函数调用绕过、跨块边界）。
- 最小隔离部署冒烟：PASS，发布 `fix07sec01-smoke2-20270102`，current 切换并重启 hse-production.service，匿名健康与管理员 JWT /api/postgres/status online=true 均通过（`evidence/smoke-deploy-final.log`）。
- 最小隔离回滚冒烟：PASS，回滚至 `fix07sec01-smoke-20270102`，健康与 DB 就绪检查通过（`evidence/smoke-rollback-final.log`）。
- 首轮/中间失败日志均保留：`evidence/smoke-deploy-attempt1-failure.log`（首次部署因既有测试 token 过期 401）、`evidence/scanner-test-attempt1.log`（跨块测试夹具未以换行形成词边界）、`evidence/path-test-attempt2-failure.log` / `path-test-rerun.log`（回滚目标子目录权限检查补强前失败）。后续复跑日志亦保留。
- 未在腾讯云生产服务器执行任何命令；未连接生产 PostgreSQL；未合并 main；未修改生产 Nginx/TLS/systemd/旧 H5/Cloudflare/D 盘小程序；未删除历史 worktree/Git/证据。

## 5. 证据目录
- `REPORTS/`：路径穿越、回滚路径、P1 凭据路径、扫描器、真实候选扫描、旧 40/44、权限矩阵报告与日志。
- `evidence/regression-final/`：最终回归原始日志、退出码文件、每次路径/扫描测试 raw-logs 及 case JSON。
- `evidence/smoke-*.log`：隔离部署/回滚冒烟日志（含首轮失败日志）。
- `FIX01-SOURCE-CHANGES.patch` / `FIX01-SOURCE-CHANGES-STAT.txt` / `FIX01-CHANGED-FILES.txt`：代码差异证据。
- `SHA256SUMS`、`FILE_SIZES`：包内文件校验清单（不含 SHA256SUMS/FILE_SIZES/REMOTE_VERIFY.json 与顶层 ZIP）。
- `REMOTE_VERIFY.json`：公开证据仓库上传后逐文件回读核验结果（单独提交并回读自引用文件）。

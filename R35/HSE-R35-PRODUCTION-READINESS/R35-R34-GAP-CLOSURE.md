# R35-R34-GAP-CLOSURE：R34 已知缺陷关闭

## A1 凭据占位符识别

- **原始问题证据：** R34 扫描器占位符规则中存在任意位置 `xxx` / `***` / `...` / `<...>` / `{{...}}` 匹配，真实凭据内嵌这些字符会被误豁免；无引号赋值在所有文件把含标点值当代码表达式跳过，导致非源码配置文件中的 URL/凭据被跳过。
- **修复文件与位置：** `scripts/ci/secret-scan.mjs`
  - `isPlaceholder()`：掩码字符与尖括号/花括号模板改为整值匹配 `^(?:x{3,}|\*{3,}|\.{3}|<[^>]+>|\{\{[^}]+\}\})$`；`TEST_ONLY_`、`CHANGE_ME_`、`REDACTED_`、`DO_NOT_USE_` 等仅允许整值或字段开头前缀；不恢复 SAMPLE/FAKE/MOCK/DUMMY/EXAMPLE 宽泛豁免。
  - 无引号赋值扫描：仅应用源码后缀（`js/ts/vue/wxml/html/py/go/rs/java/php/rb`）按代码表达式跳过；`.env/YAML/compose/shell` 中的 URL、带标点凭据继续扫描；文档伪代码表达式按非执行代码识别，不扩大文件/目录/Markdown 文件排除范围。
  - 精确补充：`xai-xxx` 这类整值 provider 占位符、末尾 `...` 截断示例、`***REDACTED***` 脱敏掩码仅在整值时视为占位符；嵌入词段不豁免。
- **修复方案：** 先整值/显式锚定前缀，再做环境变量引用与代码变量判定；URL userinfo/query 全局独立扫描。
- **自动化测试：**
  - 正向：字段 `DB_PASSWORD` 值 `REAL_DB_PASSWORD_TEST_ONLY_SUFFIX`、字段 `JWT_SECRET` 值 `MY_REAL_SECRET_CHANGE_ME_ABCDEF`、字段 `API_KEY` 值 `REAL_KEY_PLACEHOLDER_SUFFIX`、Unicode 混合凭据内嵌 `TEST_ONLY`、嵌 `REDACTED`/`DO_NOT_USE`、嵌入 `xxx`/`***`/`...`/`<tag>`/`{{tpl}}`；均确认发现且输出脱敏。
  - 反向：空值、整值占位符、`TEST_ONLY_` 起始夹具、环境变量引用、普通中文与 UI 文案；确认无误报。
- **修复前后对照：** 修复前内嵌 `TEST_ONLY`/`xxx`/`...` 可绕过；修复后 111/111 硬化断言通过、扫描器 205/205 通过、候选全量扫描 7059 文件 0 finding。
- **独立复验：** `unified-validation-r35-final3/r34-known-defects-regression.log` 与 `credential-security-scan-tests.log`。

## A2 敏感字段 URL 判断

- **原始问题证据：** 敏感字段名带 `_URL`/`_URI`/`_ENDPOINT` 时曾受 URL 后缀跳过规则影响，可能导致 `DB_PASSWORD_URL`、`API_KEY_URI`、`JWT_SECRET_ENDPOINT` 的值不被检查。
- **修复文件与位置：** `scripts/ci/secret-scan.mjs` `shouldSkipValue()`：先判断 `isSensitiveKey`，仅非敏感 URL 字段（如 `API_BASE_URL`、`SERVICE_URL`）及明确白名单 `WPS_TOKEN_URL` 的普通 URL 按 URL 配置跳过；敏感字段 URL 继续检查 userinfo、敏感 query 参数及凭据赋值。
- **自动化测试：** 正向 `DB_PASSWORD_URL=https://...`、`API_KEY_URI=https://...`、`JWT_SECRET_ENDPOINT=https://...`、敏感 URL query、URL userinfo；反向普通 URL 字段、模板变量 `${ACCESS_TOKEN}`、环境变量 `$APP_TOKEN`、PostgreSQL URI 既有测试；全部通过。
- **修复前后对照：** 修复前敏感 `_URL` 值可能被跳过；修复后三组正向均 exit 1 且输出脱敏，普通 URL/模板/环境变量零误报。
- **独立复验：** 硬化测试 A2 与扫描 205 项回归通过。

## A3 DB_PASSWORD 环境变量保护

- **原始问题证据：** R34 四个备份/恢复脚本存在从 `.env`/`.env-production` 读取时覆盖已注入 `DB_PASSWORD` 的风险；R34-FIX01 已修复为 `${DB_PASSWORD:-}` 并记录 56 项隔离测试，本轮复验保留。
- **涉及文件：** `server/scripts/backup.sh`、`server/scripts/restore.sh`、`deploy/backup-db.sh`、`deploy/cron-backup.sh`。
- **修复约束验证：** 非空运行环境变量优先；无运行环境变量时回退环境文件；两处均空时 fail-closed 退出 1；数据库工具调用次数 0；不打印密码；`PGPASSWORD` 仅子进程环境传递。
- **自动化测试：** `scripts/ci/test-backup-script-env.sh` 56/56 PASS（场景 A–G 覆盖四脚本，PATH stub 隔离）；日志 `F:/hse-r35/evidence/r35/unified-validation-r35-final3/backup-env-protection-tests.log`。
- **独立复验：** R35 未修改业务脚本，仅以静态语法与行为回归确认关闭；diff 不涉及业务服务、路由、JWT、登录、权限、schema。

## 本轮代码差异汇总

相对 `0d38235fd8740107b8765e20ecec4cc12e338e12`，R35 代码提交 `21911898b35eee8e45a079f6744ef06868f3d656` 仅修改：
- `scripts/ci/secret-scan.mjs`
- 新增 `scripts/r35/*.sh`（10 个门禁/验证脚本）

未修改 `server/` 业务逻辑、`deploy/deploy.sh`、`deploy/rollback.sh`、数据库 schema/migration 文件、JWT/认证/权限代码。
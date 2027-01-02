# FIX07-SECURITY-FIX01 执行摘要

| 项目 | 结果 |
| --- | --- |
| 代码分支 | `integration/hse-fix07-security-fix01` |
| 远端 Commit / Tree / Parent | `532f8ae43379481d3922f254c93a61e8a6f8b6de` / `f5e032234975401bcacbc5bd38b8061c2603d8d5` / `bdc974286d7094c6077af02dc6d0d12b7ffb590a` |
| 文档分支 / 远端 Commit | `docs/hse-fix07-security-fix01` / `1f9c139ad9cd83dfc77b65343250e027028fae84` |
| 固定基线 Tree | `0a1b67b3562bde70b63887b54c431bd8157ff362` |
| 修改文件 | 7 个（4 修改 + 3 新增测试/回归脚本） |
| 新路径穿越/回滚/P1 测试 | 57/57 PASS |
| 扫描器补强测试 | 34/34 PASS |
| FIX07 原 40/40 安全测试 | PASS |
| FIX07 原 44 项模板校验 | 44/44 PASS |
| 权限矩阵测试 | PERMISSION_TEST_PASS |
| 实际候选源扫描 | 1754/1754 文件，26,920,346 字节，0 findings，0 unscanned，PASS |
| 隔离部署冒烟 | PASS（fix07sec01-smoke2-20270102） |
| 隔离回滚冒烟 | PASS（回滚至 fix07sec01-smoke-20270102） |
| 生产边界 | 未触碰腾讯云生产、未合并 main、未修改生产配置 |

## 每文件修改说明
1. `deploy/fix07/deploy-production.sh`：RELEASE_ID 显式空值/白名单校验；创建部署根前拒绝软链接根；canonical 解析 releases 与目标；已有 target 拒绝软链接并验证 canonical direct child；环境文件/就绪 token 严格校验（不再 chmod/chown 放宽）；previous_release 写入前校验现有 current 目标安全；健康/就绪临时文件使用 mktemp 0600 + create_curl_auth_config，不输出 token。
2. `deploy/fix07/rollback-production.sh`：previous_release 文件非软链/root 权限/控制字符检查；verify_rollback_target 严格 canonical containment 到 releases 真实直接子目录；拒绝 /tmp、/etc、../、外部软链接；校验 server/web 目录与 server/app.js、web/index.html；token 校验提前到切换 current 前；临时 curl 配置 0600 且不输出 token。
3. `deploy/fix07/lib/release-permissions.sh`：新增 validate_release_id、path_is_strictly_within、verify_root_owned_object、resolve_safe_release_target、verify_rollback_target、verify_controlled_secret_file、verify_readiness_token_file、create_curl_auth_config。
4. `deploy/fix07/release-tree-security.cjs`：walk 不再跳过 .git；禁止 .git/.git-credentials/.gitconfig；分块扫描 + 重叠跨块匹配 + 所有普通文件字节扫描；32MiB 单文件/1GiB 总预算超限或读失败 fail-closed 并记入 unscanned；修复括号/|| 绕过为严格赋值表达式分析（字面量拼接/模板/对象属性拒绝，合法 env/函数/变量/随机生成引用放行）；JSON 报告新增文件总数、实际扫描字节、未扫描文件数与拒绝原因字段。
5. `deploy/fix07/test-release-path-security.sh`（新增）：57 项路径穿越、回滚恶意 previous_release、目录/文件权限、环境/token 软链/所有权/权限、curl 临时配置 0600 与无 token 输出测试；生成路径穿越/回滚/P1 JSON 报告与原始日志。
6. `deploy/fix07/test-release-scanner-fix01.sh`（新增）：34 项私钥开头/中间/末尾、2MB 后 token、3MB 尾部 DB_PASSWORD、跨 1MiB 块边界（私钥与赋值键）、超大二进制/未知格式拒绝或未扫描、函数调用绕过正反例、.git 拒绝及报告字段测试。
7. `deploy/fix07/run-fix01-regression.sh`（新增）：隔离 WSL2 统一回归运行器，记录 44/40/权限矩阵/路径/扫描各步骤日志与退出码。

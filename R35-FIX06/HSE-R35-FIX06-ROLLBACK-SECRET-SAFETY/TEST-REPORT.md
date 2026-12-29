# WP-B：专项安全测试与验证报告

## 1. 测试脚本与执行环境

- 脚本：`scripts/r35/test-r35-fix06-rollback-safety.sh`
- 入口注册：`scripts/r35/run-r35-validation.sh` 步骤 `0f`，名称 `r35-fix06-rollback-safety-tests`
- 环境：Windows 本地 Git Bash/MSYS + Node.js + Python；无 Docker；不连接生产、不操作真实容器。
- 测试秘密：动态拼接的合成值，源码中不含完整合成凭据字面量，不使用任何生产真实凭据。
- 测试对象：工作树中已提交的 FIX06 候选版本（HEAD `94b27c955e0b5be346988ad1694d0b115ca188bc`）。

## 2. 语法与静态检查

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `bash -n deploy/rollback.sh` | PASS | 0 |
| `bash -n scripts/r35/run-r35-validation.sh` | PASS | 0 |
| `bash -n scripts/r35/test-r35-fix06-rollback-safety.sh` | PASS | 0 |
| `node --check scripts/ci/secret-scan.mjs` | PASS | 0 |

## 3. 专项测试结果

命令：

```bash
bash scripts/r35/test-r35-fix06-rollback-safety.sh
```

结果：**tests: 45, passed: 43, failed: 0, skipped: 2；退出码 0**。  
完整日志：`evidence/fix06-dedicated-test.log`；统一入口步骤日志：`evidence/r35-fix06-rollback-secret-safety-tests.log`。

### 3.1 覆盖清单（每项均为实际输出断言）

| 类别 | 覆盖断言 | 数量/结果 |
| --- | --- | --- |
| 静态安全约束 | `bash -n`；无 `down -v/--volumes`；无原始 `docker inspect ... >` 全量转储；无直接 `cp "$ENV_FILE"`；`umask 077`；备份目录 700 加固调用；元数据文件 600 加固调用 | 7 PASS |
| dry-run | dry-run exit 0；不生成备份文件；输出/日志不含合成秘密 | 3 PASS |
| 正常回滚 | exit 0；生成 `rollback_metadata_*.json`；无 `env_production_*.bak`；无 `pre_rollback_*.json`；合成秘密不在 backups/logs/stdout/stderr；JSON schema/3 容器字段有效且无 Env/Config；无临时文件残留 | 9 PASS + 2 SKIP（运行态权限） |
| 卷保护与执行顺序 | 所有 compose 调用无 `-v/--volumes`；stub 观察 down/up 均执行 | 2 PASS |
| 元数据读取失败 | 非零退出；无最终 metadata；清理临时文件；无 env 备份；logs/stdout/stderr 不泄原始 inspect 合成秘密；输出脱敏错误；失败发生在 compose down 之前 | 7 PASS |
| 回滚中断（TERM） | 观察到临时 metadata 后半途终止；非零退出；清理临时文件；无最终 metadata；无 env 备份；logs/stdout/stderr 无合成秘密 | 6 PASS |
| 健康检查失败 | 非零退出；stdout/stderr/logs 无合成秘密；auto-recover 调用无 `-v/--volumes` | 4 PASS |
| 扫描器验证 | 正控：原始合成凭据被检测 exit 1；清理 `.env.production` 后 fake repo 扫描 exit 0；No findings | 3 PASS |
| 合计 |  | **45（43 PASS / 0 FAIL / 2 SKIP）** |

### 3.2 2 项 SKIP 说明（不伪造 PASS）

- `metadata file mode 600 runtime check`
- `backup directory mode 700 runtime check`

原因：当前 Windows Git Bash/MSYS 文件系统不会跨进程持久化 POSIX 600/700 权限位。测试脚本先用探针 `supports_posix_mode()` 判断文件系统能力；当前环境返回不支持，故显式记为 `skip`，而不是伪造通过。脚本静态已确认 `umask 077` 与 `enforce_private_mode "$ROLLBACK_BACKUP_DIR" 700`、`enforce_private_mode "$ROLLBACK_METADATA_TMP" 600`。在 Linux/POSIX 文件系统上运行同一脚本时，这两项会执行实际运行态断言。

## 4. R35 统一入口验证结果

命令：

```bash
bash scripts/r35/run-r35-validation.sh --output-dir=/f/hse-r35-fix06/evidence/validation-final
```

结果：**整体 `FAIL`，exit 1**（不是本轮代码失败，原因为历史文档风险持续导致静态 precheck 的 secret_scan FAIL，与 FIX05 基线统一验证结果一致，未修改历史文档或降低扫描灵敏度）。

执行到失败前的步骤：

| 步骤 | 状态 | 退出码 |
| --- | --- | ---: |
| `r35-fix01-scanner-tests` | PASS | 0 |
| `r35-fix02-scanner-tests` | PASS | 0 |
| `r35-fix03-scanner-tests` | PASS | 0 |
| `r35-fix04-scanner-tests` | PASS | 0 |
| `r35-fix05-scanner-tests` | PASS | 0 |
| `r35-fix06-rollback-secret-safety-tests`（本轮新增） | PASS | 0 |
| `r34-known-defects-regression` | PASS | 0 |
| `credential-security-scan-tests` | PASS | 0 |
| `backup-env-protection-tests` | PASS | 0 |
| `url-sensitive-info` | PASS | 0 |
| `backup-scripts-static` | PASS | 0 |
| `compose-and-precheck-static` | FAIL | 1 |

`compose-and-precheck-static` 日志关键项：

- `git_baseline`：PASS（候选分支 HEAD `94b27c9...`，工作树 clean）
- `secret_scan`：FAIL（`FINDINGS_COUNT=1`，唯一 finding `docs/191副/_index.md:29`，即历史已知 OPEN finding）
- `compose_static`：PASS（4/4 文件解析通过）
- `deploy_file_consistency`：PASS（10 files hashes generated）
- `disk_space`：PASS
- `docker_runtime`：NOT_RUN（`docker command not installed in this environment`）
- 生产数据库/服务/授权各项：NOT_RUN（static 模式未触达生产）

由于 fail-fast，后续 PG 隔离/恢复/preflight/rollback-gate 步骤本轮未继续执行；其历史证据与残余风险保留在最终门禁矩阵中，不视为本轮重新 PASS。

证据：`evidence/validation-summary.json`、`evidence/steps.tsv`、`evidence/fix06-unified-validation.log`、`evidence/precheck-static-summary.json`、`evidence/precheck-static-secret-scan.txt`。

## 5. 敏感信息落盘专项扫描

### 5.1 候选工作树全量扫描

命令：

```bash
node scripts/ci/secret-scan.mjs --workspace . \
  --out /f/hse-r35-fix06/evidence/fix06-worktree-scan.txt \
  --report /f/hse-r35-fix06/evidence/fix06-worktree-scan.json
```

结果：exit 1，`FINDINGS_COUNT=1`，扫描 7,065 个文件/72,680,828 bytes（排除依赖/二进制等既有规则）；唯一 finding：

```text
docs/191副/_index.md:29: [hardcoded_credential_assignment] category=documentation severity=medium preview=1[密码*** (len=21)
```

即既有历史文档风险，未新增任何来自 FIX06 修改文件/测试脚本/日志的 finding。本轮未修改扫描规则或白名单，未删除/隐藏/排除文件掩盖问题。

### 5.2 专项测试内日志/备份扫描

- 正控：原始合成凭据样本被扫描器检测，exit 1。
- 清洁样本：fake repo 清理 `.env.production` 后（含脱敏 `rollback_metadata_*.json`、`logs/rollback.log`、备份目录）扫描 exit 0，输出 `No findings`。
- 合成秘密值未出现在 backups、logs、stdout/stderr。

### 5.3 公开交付包扫描

对 `release/HSE-R35-FIX06-ROLLBACK-SECRET-SAFETY` 全部公开交付文本执行：

```bash
node scripts/ci/secret-scan.mjs --workspace <release-dir> \
  --out /f/hse-r35-fix06/evidence/fix06-public-package-scan.txt \
  --report /f/hse-r35-fix06/evidence/fix06-public-package-scan.json
```

结果：**exit 0，输出 `No findings` / `OK: no hardcoded secrets detected (full workspace text scan)`**。  
证据：`evidence/fix06-public-package-scan.txt`、`.json`、`.log`。最终生成 `SHA256SUMS.txt` 与 ZIP 后再次执行公开包扫描，结果仍为 exit 0 / No findings（见最终回执与本地 `F:\hse-r35-fix06\evidence\final-public-package-scan.*`）。
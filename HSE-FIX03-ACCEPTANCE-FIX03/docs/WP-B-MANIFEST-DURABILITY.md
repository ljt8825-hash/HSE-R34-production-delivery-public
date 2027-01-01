# WP-B：运行清单持久性与恢复安全性（P0）

## 1. 清单原子写与持久性实现

`server/scripts/lib/fix03-run-manifest.cjs`：

- `writeManifestAtomic(file, manifest, {fs?})` 顺序：`openSync(temp,'wx')` → `writeFileSync` → `fsyncSync(temp fd)` → `closeSync` → `renameSync(temp, final)` → `fsyncDirectory(parent)`。
- 任一步失败抛出明确错误码，不静默成功：`MANIFEST_WRITE_FAILED`、`MANIFEST_FSYNC_FILE_FAILED`、`MANIFEST_RENAME_FAILED`、`MANIFEST_FSYNC_DIR_FAILED`；失败时清理临时文件。
- Linux 上目录 fsync 真实执行 `openSync(dir,'r') + fsyncSync(dirfd) + closeSync`。
- Windows Node v22.23.2 对目录 fsync 返回 `EPERM`（实测）。代码仅在真实 fs 且平台为 win32 的特定“不支持”errno 时返回 `{supported:false, synced:false, reason:'windows_directory_fsync_unsupported'}`，不宣称 Windows 目录项具备断电持久性；其他错误（含注入 EIO）正常失败。
- 结论边界：**有 Linux 真实目录 fsync 成功证据；Windows 目录项断电持久性未验证，不以原子重命名冒充断电持久性。**

## 2. 清单内容校验与 fail-closed

- `validateManifest` 校验 `schemaVersion`（支持 FIX02 `...1.0.0` 与 FIX03 `HSE-FIX03-ACCEPTANCE-FIX03-RUN-MANIFEST-1.1.0`）、`runTag`、`status`（`active|pending_commit|cleaned|recovered|manual_review`）、`database`、`appid`、非空 `phones/employeeCodes/openids`、`records` 六类数组及正整数 id、`attempts`、`cleanupHistory`、`legacy`。
- `readManifest` 对读取失败、JSON 非法、字段缺失、版本不支持、文件名与 runTag 不一致分别抛出：`MANIFEST_READ_FAILED`、`MANIFEST_JSON_INVALID`、`MANIFEST_SCHEMA_INVALID`、`MANIFEST_SCHEMA_VERSION_UNSUPPORTED`、`MANIFEST_RUN_TAG_MISMATCH`。
- 损坏/截断/缺字段清单不会触发任何清理 SQL；批量恢复报告 `inputErrors` 且 CLI exit 2，数据库行数与输入文件保持不变。

## 3. 数据库提交与清单写入交错窗口补偿

FIX02 问题：先 COMMIT 再写清单，若 COMMIT 后立即崩溃则清单没有相关 ID。FIX03 处理：

1. **写前清单**：`fix03-safety-cleanup-child.cjs` 在事务内插入并收集记录 ID 后，先把清单以 `status='pending_commit'` 原子持久化（含 fsync），再 `COMMIT`；COMMIT 后更新为 `active` + `committedAt` 并再次持久化；如果提交前持久化失败则事务回滚。
2. **提交前崩溃（exit 86）**：`crash_before_commit` 预写清单后进程退出，PostgreSQL 回滚未提交事务。恢复时清单记录的 ID 在库中不存在，`cleanupRunStrict` 计入 `skippedAbsent`，不误删其他数据，最终标记 `recovered`，exit 0。
3. **提交后崩溃（exit 87）**：`crash_after_commit` COMMIT 后、最终清单写入前退出。清单已含 `pending_commit` 与记录 ID；恢复按记录 ID + 归属证明清理全部 10 类数据，exit 0。
4. **COMMIT 后清单缺失/无 ID**：`cleanupRunStrict` 基于唯一运行身份执行 run-scoped discovery，可发现 DB 已提交但清单未记录 ID 的行：employee（phone + employee_code）、user（username + phone）、binding（appid + openid）、hazard（description 前缀 = runTag）、patrol（submitter_employee_id ∈ 本轮 employee）、attachment（uploader_user_id ∈ 本轮 user）。已有清单记录优先保留原 proof 严格校验；发现项写入 `discoveredUnrecorded` 与 history。
5. E2E seed 事务同样在 COMMIT 前写 `pending_commit` 清单，COMMIT 后写 active；其余 API 创建记录在响应后立即持久化，discovery 可兜底。

## 4. 并发、幂等与人工复核

- 恢复前重新执行 `safety.validateTargetConfig` 与 `verifyDatabaseIdentity`（current_database、inet_server_addr、inet_server_port、current_user、PG17 版本、in_recovery）。
- `pg_try_advisory_lock(hashtext('FIX03-RECOVER:'+runTag))` 防并发；持锁后重读清单。
- 终态 `cleaned/recovered/manual_review` 跳过；`manual_review` 跳过但计入 `manualReviewRequired`，CLI exit 3。
- 不同 runTag 并发恢复不跨任务删除；旁观任务数据保持，由其自身恢复清理。
- 清理单事务内按 ID + 归属证明匹配后删除，无法证明的留 `preservedUncertain`、不删、进入人工复核；失败回滚保持 active。

## 5. Linux 真实证据

Linux 云主机（Node v22.24.0、PostgreSQL 17.12，`test_hse_fix03_safety` @ 127.0.0.1:55433，最小 fixture schema 10 类表，非完整迁移 schema）：

- `evidence/fix03-unix-signal-report.json`（exit 0，allPass=true）：真实 `process.kill(child.pid, SIGINT/SIGTERM)`，子进程 handlerInvoked=true，退出 code 0/signal null，清理前 10 类各 1、清理后全 0，manifest `cleaned`；传输到 VM 的 `fix03-run-manifest.cjs` 与 `fix03-safety-cleanup-child.cjs` SHA256 与 Windows 源文件一致（`43d7e5f7...` / `7f5e98a6...`）。
- `evidence/fix03-linux-durability-report.json`（exit 0，allPass=true）：真实文件系统上记录到 `open(wx)→write→fsync→close→rename→open(dir,'r')→fsync→close`，无异常，目录 fsync 成功执行，回读 runTag 一致，无 `.tmp` 残留。

## 6. 明确未验证事项

- 真实机器断电/掉电/系统重启后的持久性：**NOT_RUN / UNVERIFIED**；本包仅以进程强制终止与 Linux fsync 系统调用成功作为间接证据，不宣称已证明掉电恢复。
- Windows 目录 fsync/目录项断电持久性：平台不支持（EPERM），**UNVERIFIED**。
- 7 类以外的业务表 discovery/cleanup：本轮仅覆盖已定义 10 类 fixture/业务表；其它表需后续扩展显式证明规则，未知数据不自动删除。

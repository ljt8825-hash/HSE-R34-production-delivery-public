# SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK — 备份 / 恢复 / 回滚隔离验证（HSE-Sprint-13-FIX01 WP-F）

## 1. 范围与基线

- 分支 `fix01/wp-f-runtime`，基线 `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；本轮提交 `0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`。
- 隔离 PG `127.0.0.1:55432`（PG17, trust）；源库 `test_hse_fix01_fgate`（166 表 / 553 行），恢复目标库 `test_hse_fix01_fgate_restore`。
- 指纹自测专用库：`test_hse_fix01_fp`、`test_hse_fix01_fp2`（由 `fp-self-test.cjs` 自建自删，600 行宽表）。
- 备份工具：`D:\PostgreSQL\17\bin\pg_dump` / `pg_restore` / `psql`。

## 2. 全量备份

### 2.1 命令
```
pg_dump -h 127.0.0.1 -p 55432 -U postgres -d test_hse_fix01_fgate -Fc -f F:\hse-sprint13-fix01\evidence\wp-f-runtime\db\test_hse_fix01_fgate.dump
```
- 退出码：0。
- 备份文件：`db/test_hse_fix01_fgate.dump`，**1,053,804 字节**。
- SHA256：`E01CACD9F8A7E2799736BCF1EAFB9B7ABA1DA9816B3F5048AB1A21ABE4001B43`（记录于 `db/03-pgdump-fgate.sha256`，与现文件哈希一致）。

### 2.2 备份基线指纹
```
node deploy/tests/sprint13/db-fingerprint.cjs --out …/db/fingerprint-fgate.json
```
- 退出码 0；166 表 / 553 行。

## 3. 恢复到独立库

### 3.1 命令
```
psql -h 127.0.0.1 -p 55432 -U postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS "test_hse_fix01_fgate_restore";'
psql -h 127.0.0.1 -p 55432 -U postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE "test_hse_fix01_fgate_restore";'
pg_restore -h 127.0.0.1 -p 55432 -U postgres --dbname=test_hse_fix01_fgate_restore --no-owner --no-privileges --exit-on-error F:\hse-sprint13-fix01\evidence\wp-f-runtime\db\test_hse_fix01_fgate.dump
```
- `pg_restore` 退出码 0，无错误输出。

### 3.2 恢复库指纹与逐表比对
```
node deploy/tests/sprint13/db-fingerprint.cjs --out …/db/fingerprint-fgate-restore.json
node deploy/tests/sprint11/db-compare.cjs --source …/db/fingerprint-fgate.json --target …/db/fingerprint-fgate-restore.json
```
- 比对退出码 0；结果（`db/06-compare-fgate-restore.json`）：
  - source / target 均 166 表 / 553 行；
  - `onlyInSource: []`、`onlyInTarget: []`、`rowDiff: []`、`checksumDiff: []`；
  - **`identical: true`**。

## 4. 指纹自测（A / B / C）

### 4.1 命令
```
$env:FP_DB_A='test_hse_fix01_fp'; $env:FP_DB_B='test_hse_fix01_fp2'
$env:FP_EVID_DIR='F:\hse-sprint13-fix01\evidence\wp-f-runtime\fp'
node deploy/tests/sprint13/fp-self-test.cjs --out …/fp/fp-self-test.json
```
- 退出码 0，`allPass: true`。

### 4.2 断言结果

| 断言 | 含义 | 结果 |
|------|------|------|
| A-new-fingerprint-stable-after-ctid-change | 同内容仅 ctid 变化，宽表指纹稳定（identical=true） | pass |
| A-legacy-ctid-method-changed-on-same-content | 旧 ctid 方法在同内容下会误判变化（对照保护） | pass |
| B-dump-restore-identical | dump→restore 后指纹一致（identical=true） | pass |
| C-content-change-detected | 内容变更后指纹可检出（identical=false） | pass |

- 宽表 600 行，checksum `84bd10638db76c678596dde67fa75717`；证据 `fp/fp-self-test.json`、`fp/fp-baseline.dump`、`fp/fp-restored.json`、`fp/fp-after-content-change.json`、`fp/fp-after-clean-restore.json`。

## 5. 发布失败 → 回滚 → 重启一致性

### 5.1 时间线（隔离原生 Node，端口 15844/15845/15846）

| 阶段 | 进程/端口 | 结果 | 退出码 | 证据 |
|------|-----------|------|--------|------|
| release-a 正常 | pid `50080` :15844 | `/api/health` 200 `ok` | 健康探针 0 | `app/release-a.health.json`、`app/release-a.stdout.log` |
| 坏版本 baddb | pid `43252` :15845 | 不存在库，身份校验失败退出，未监听 | **1** | `app/release-b-baddb.stderr.log` |
| 坏版本 badport | pid `43668` :15846 | `ECONNREFUSED 127.0.0.1:55999`，身份校验失败退出，未监听 | **1** | `app/release-c-badport.stderr.log` |
| 回滚 release-a | pid `50080` :15844 | `/api/health` 200 `ok`（坏版本前后均健康） | 健康探针 0 | `app/release-a-rollback.health.json` |
| 重启 release-a-restart | pid `47684` :15844 | 停止旧进程后重新启动，`/api/health` 200 `ok` | 健康探针 0 | `app/release-a-restart.health.json`、`app/release-a-restart.stdout.log` |
| 重启后指纹比对 | 库 `test_hse_fix01_fgate` | 与基线指纹 `identical=true`（166/553） | compare 0 | `db/11-compare-fgate-after-restart.json`、`db/fingerprint-fgate-after-restart.json` |

### 5.2 重启后比对
```
node deploy/tests/sprint13/db-fingerprint.cjs --out …/db/fingerprint-fgate-after-restart.json
node deploy/tests/sprint11/db-compare.cjs --source …/db/fingerprint-fgate.json --target …/db/fingerprint-fgate-after-restart.json
```
- 结果：`onlyInSource/onlyInTarget/rowDiff/checksumDiff` 均空，**`identical: true`**。

## 6. 未覆盖 / NOT_RUN 项（沿用 Sprint-13，不记 PASS）

| 项 | 状态 | 说明 |
|----|------|------|
| PITR（时间点恢复） | NOT_RUN | 隔离环境无 WAL 归档 / 恢复演练条件 |
| 备份加密 / 异地副本 | NOT_RUN | 隔离环境未配置加密与异地存储 |
| Compose 备份服务（`backup` profile）运行态 | NOT_RUN | 本机无 Docker |
| 生产库备份 / 恢复实跑 | EXTERNAL_BLOCKED | 无生产授权，未连接生产 |
| 真实 COS 备份 / 附件异地 | NOT_RUN | 隔离 mock，无凭据 |

## 7. 进程与端口清理（收尾核验）

- 本轮自起：release-a `50080`（已停）、release-a-restart `47684`（收尾时停止）、baddb `43252`（已自行退出）、badport `43668`（已自行退出）。
- 收尾动作：仅停止本轮自起的 node/Express 进程；核验 15844–15849 全部无监听；不杀其他进程。
- 释放证明：`app/process-cleanup-receipt.json`（PID/端口/退出码/最终状态；15844–15849 均无监听）。

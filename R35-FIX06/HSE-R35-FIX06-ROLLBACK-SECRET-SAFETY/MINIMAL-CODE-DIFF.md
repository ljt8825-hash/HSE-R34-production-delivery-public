# 最小代码差异说明

## 1. 变更范围

仅修改/新增 3 个文件（Git diff `HEAD^..HEAD`）：

| 状态 | 文件 | +行 | -行 |
| --- | --- | ---: | ---: |
| M | `deploy/rollback.sh` | 88 | 16 |
| M | `scripts/r35/run-r35-validation.sh` | 2 | 0 |
| A | `scripts/r35/test-r35-fix06-rollback-safety.sh` | 238 | 0 |
| 合计 | 3 files | 328 | 16 |

未改动任何扫描规则、依赖、Compose、部署主流程、JWT/登录/权限/Schema 或历史文档。

## 2. `deploy/rollback.sh` 关键修改

### 2.1 全局保护与临时文件清理

```bash
set -euo pipefail
umask 077
```

新增 `ROLLBACK_METADATA_TMP` 与 `cleanup_rollback_metadata_tmp`，并注册：

```bash
trap cleanup_rollback_metadata_tmp EXIT
trap 'cleanup_rollback_metadata_tmp; exit 130' INT
trap 'cleanup_rollback_metadata_tmp; exit 143' TERM
```

### 2.2 白名单字段采集函数

```bash
collect_container_metadata() {
  local container="$1"
  local meta
  meta=$(docker inspect \
    --format='{"containerName":{{json .Name}},"imageReference":{{json .Config.Image}},"imageDigest":{{json .Image}},"status":{{json .State.Status}}}' \
    "$container" 2>/dev/null) || return 1
  [ -n "$meta" ] || return 1
  printf '%s' "$meta"
}
```

仅采集容器名、镜像引用、镜像摘要、状态。原始 `docker inspect` 输出不再落盘。

### 2.3 `backup_current_config()` 替换

- 删除：`docker inspect ... > pre_rollback_*.json`
- 删除：`cp "$ENV_FILE" env_production_*.bak`
- 新增：`rollback_metadata_${TIMESTAMP}.json`
- 目录与临时文件私有创建：`(umask 077; mkdir -p ...)`、`(umask 077; mktemp ...)`
- 权限加固：`enforce_private_mode "$ROLLBACK_BACKUP_DIR" 700`、`enforce_private_mode "$ROLLBACK_METADATA_TMP" 600`
- 读取失败即停止、清理临时文件并返回非零，脱敏错误：
  `无法读取容器配置元数据（$container）；已停止回滚，未执行任何容器变更`
- 写入成功后 `mv -- "$ROLLBACK_METADATA_TMP" "$config_backup"` 原子落位，并清空临时路径变量。
- 输出：`未复制 .env.production；未导出容器环境变量`

### 2.4 界面文案

- 头部安全措施与确认提示更新为“保存脱敏容器元数据（不含容器环境变量或 .env.production 副本）”，不改变实际回滚参数解析和确认流程。

## 3. `scripts/r35/run-r35-validation.sh`

在 FIX05 专项后、hardening 前加入：

```bash
# 0f. R35-FIX06 rollback secret-safety dedicated regression tests.
[ "$FAILED" = "0" ] && { run_step "r35-fix06-rollback-safety-tests" bash "$ROOT/scripts/r35/test-r35-fix06-rollback-safety.sh" || true; }
```

## 4. `scripts/r35/test-r35-fix06-rollback-safety.sh`

- 文件命名避开 `.gitignore` 的 `*secret*` 规则；测试内容仍完整覆盖 secret safety。
- 仅使用动态拼接合成测试值，不包含真实生产凭据。
- 使用 fake `docker`/`curl` stub 和临时 fake project；不连接生产、不操作真实 Docker。
- 覆盖静态约束、正常/失败/中断/健康失败回滚、元数据 schema、秘密不落盘、权限静态与条件运行态断言、卷保护、扫描器正控/清洁扫描。
- 全量补丁见 `patches/fix06-minimal-code.diff`（SHA256 见 `SHA256SUMS.txt`）。
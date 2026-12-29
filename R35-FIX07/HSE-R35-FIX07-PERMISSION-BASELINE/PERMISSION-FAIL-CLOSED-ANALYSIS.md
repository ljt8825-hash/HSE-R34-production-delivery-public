# WP-A：权限失败关闭风险分析与整改

## 1. 修复前风险

FIX06 已移除 `.env.production` 明文复制和 `docker inspect` 全量环境变量转储，但 `deploy/rollback.sh` 中：

```bash
enforce_private_mode() {
  local path="$1" want="$2" current
  current="$(stat -c '%a' "$path" 2>/dev/null | tr -d '\r\n' || true)"
  [ "$current" = "$want" ] && return 0
  chmod "$want" "$path" 2>/dev/null || true
}
```

存在失败开放风险：

1. `chmod` 失败被 `|| true` 掩盖，函数最终以 `chmod` 的退出状态或后续状态继续，调用方无法感知权限未生效。
2. `chmod` 后没有重新 `stat` 验证实际权限，存在 chmod 成功返回但实际模式不达标的窗口。
3. 目录权限未达到 `700` 或临时元数据文件未达到 `600` 时，回滚仍可能继续执行 `docker compose down`、容器停止等变更。
4. 权限失败时临时元数据文件清理没有由权限校验失败路径显式保证。

## 2. 最小整改

### 2.1 失败关闭的权限函数

```bash
enforce_private_mode() {
  local path="$1" want="$2" current
  current="$(stat -c '%a' "$path" 2>/dev/null | tr -d '\r\n' || true)"
  if [ "$current" != "$want" ]; then
    chmod "$want" "$path" 2>/dev/null || return 1
    current="$(stat -c '%a' "$path" 2>/dev/null | tr -d '\r\n' || true)"
  fi
  [ "$current" = "$want" ]
}
```

- 当前权限已等于目标值：返回 0（仍由最终 `[ "$current" = "$want" ]` 复核）。
- 权限不符：执行 `chmod`；失败立即 `return 1`，不存在 `|| true`。
- `chmod` 后重新 `stat`；stat 失败得到空值，最终比较失败返回非零。
- 只有最终实际权限严格等于目标值（`700`/`600`）才返回 0。

### 2.2 调用方失败即停止并清理

备份目录：

```bash
if ! enforce_private_mode "$ROLLBACK_BACKUP_DIR" 700; then
  error "回滚备份目录权限校验失败（要求 700）；已停止回滚，未执行任何容器变更"
  cleanup_rollback_metadata_tmp
  return 1
fi
```

临时元数据文件：

```bash
if ! enforce_private_mode "$ROLLBACK_METADATA_TMP" 600; then
  error "回滚元数据临时文件权限校验失败（要求 600）；已停止回滚，未执行任何容器变更"
  cleanup_rollback_metadata_tmp
  return 1
fi
```

- `backup_current_config` 返回非零后，主流程在容器停止/compose down 之前终止。
- 错误信息只包含固定中文说明和权限目标，不输出路径内容、环境变量或秘密。
- 失败前后均调用 `cleanup_rollback_metadata_tmp`，并受脚本 EXIT/INT/TERM trap 兜底。

## 3. 保留的 FIX06 安全属性

- 不复制 `.env.production`，不生成 `env_production_*.bak`。
- 不执行 `docker inspect` 全量输出；只采集容器名、镜像引用、镜像摘要、状态、目标版本和时间戳。
- 保留 `umask 077`、`mktemp` 同目录临时文件、`mv` 原子落盘、最终元数据 `600`、备份目录 `700`。
- 保留卷保护：不存在 `docker compose down -v/--volumes`，失败回滚与自动恢复调用均不带卷删除参数。

## 4. 未采用方案

未引入加密配置备份或外部秘密存储：当前回滚不依赖恢复 `.env.production` 副本，明文落盘路径已移除，无需增加新依赖或维护密钥恢复流程。该可选项保持 `NOT_APPLICABLE`，不得表述为已实现加密恢复能力。
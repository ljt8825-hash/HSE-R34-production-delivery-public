# 最小代码差异说明

- 代码提交：`68bf66a080ca5021e5188143dceaad9cef2c7d28`
- Parent：`94b27c955e0b5be346988ad1694d0b115ca188bc`
- Tree：`e4cc614967d22f868a7b657e858521c8250bd327`
- 统计：4 files changed, 272 insertions(+), 8 deletions(-)

| 文件 | + | - | 目的 |
| --- | ---: | ---: | --- |
| `deploy/rollback.sh` | 15 | 4 | 权限失败关闭 + chmod 后复验 + 调用方停止/清理/脱敏错误 |
| `scripts/r35/run-r35-validation.sh` | 2 | 0 | 注册 FIX07 测试步骤 `0g` |
| `scripts/r35/test-r35-fix06-rollback-safety.sh` | 4 | 4 | 测试 harness Linux 可移植性（`exec env` 与信号直达） |
| `scripts/r35/test-r35-fix07-permission-fail-closed.sh` | 251 | 0 | 权限故障注入测试 |

## 关键生产脚本 diff

```diff
 enforce_private_mode() {
   local path="$1" want="$2" current
   current="$(stat -c '%a' "$path" 2>/dev/null | tr -d '\r\n' || true)"
-  [ "$current" = "$want" ] && return 0
-  chmod "$want" "$path" 2>/dev/null || true
+  if [ "$current" != "$want" ]; then
+    chmod "$want" "$path" 2>/dev/null || return 1
+    current="$(stat -c '%a' "$path" 2>/dev/null | tr -d '\r\n' || true)"
+  fi
+  [ "$current" = "$want" ]
 }
```

```diff
-  enforce_private_mode "$ROLLBACK_BACKUP_DIR" 700
+  if ! enforce_private_mode "$ROLLBACK_BACKUP_DIR" 700; then
+    error "回滚备份目录权限校验失败（要求 700）；已停止回滚，未执行任何容器变更"
+    cleanup_rollback_metadata_tmp
+    return 1
+  fi
```

```diff
-  enforce_private_mode "$ROLLBACK_METADATA_TMP" 600
+  if ! enforce_private_mode "$ROLLBACK_METADATA_TMP" 600; then
+    error "回滚元数据临时文件权限校验失败（要求 600）；已停止回滚，未执行任何容器变更"
+    cleanup_rollback_metadata_tmp
+    return 1
+  fi
```

完整补丁见 `patches/fix07-minimal-code.diff` 与 `evidence/fix07-minimal-code.diff`。
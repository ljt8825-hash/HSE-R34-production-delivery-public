#!/usr/bin/env bash
# FIX07 发布目录权限收敛公共函数。
# 约束：应用代码目录 root:root 所有，运行账号只读/可执行，不得写代码目录；运行数据目录单独授权给运行账号。
# 本文件只应由 root 发布流程 source；所有失败均 fail-closed。

hse_perm_fail() { printf '[fix07-perm][FAIL] %s\n' "$*" >&2; return 1; }

# 将 release 目录收敛为 root:root 所有、运行账号只读（目录 0755，文件 0644/0755）。
harden_release_tree() {
  local target="$1"
  [[ -d "$target" ]] || { hse_perm_fail "release 目录不存在: $target"; return 1; }
  [[ "$(id -u)" -eq 0 ]] || { hse_perm_fail "收敛 release 权限需要 root"; return 1; }
  chown -R root:root "$target"
  find "$target" -xdev -type d -exec chmod 0755 {} +
  # 保留已有可执行文件的执行位（先识别再归一化权限，禁止组/其他写）。
  find "$target" -xdev -type f -perm /111 -exec chmod 0755 {} +
  find "$target" -xdev -type f ! -perm /111 -exec chmod 0644 {} +
  chmod 0755 "$target"
}

# 校验 release 目录全树 root:root 所有，且无 group/other 写权限；任何偏差直接失败，不自动放宽。
verify_release_tree_root_owned() {
  local target="$1"
  [[ -d "$target" ]] || { hse_perm_fail "release 目录不存在: $target"; return 1; }
  local bad badlink
  bad="$(find "$target" -xdev ! -type l \( ! -user root -o ! -group root -o -perm /022 \) -print -quit 2>/dev/null || true)"
  badlink="$(find "$target" -xdev -type l \( ! -user root -o ! -group root \) -print -quit 2>/dev/null || true)"
  if [[ -n "$bad" ]]; then
    hse_perm_fail "release 目录存在非 root 所有或组/其他可写对象: $bad"
    return 1
  fi
  if [[ -n "$badlink" ]]; then
    hse_perm_fail "release 目录存在非 root 持有的软链接: $badlink"
    return 1
  fi
}

# 校验运行账号不能修改/替换 release 内应用代码（实际以运行账号尝试写测试，不可写才通过）。
verify_runtime_cannot_modify_release() {
  local target="$1" run_user="${2:-ubuntu}"
  [[ -d "$target" ]] || { hse_perm_fail "release 目录不存在: $target"; return 1; }
  id -u "$run_user" >/dev/null 2>&1 || { hse_perm_fail "运行账号不存在: $run_user"; return 1; }
  command -v runuser >/dev/null 2>&1 || { hse_perm_fail "缺少 runuser，无法进行运行账号写权限实测"; return 1; }
  if runuser -u "$run_user" -- test -w "$target" 2>/dev/null; then
    hse_perm_fail "运行账号 $run_user 可写 release 根目录: $target"
    return 1
  fi
  if runuser -u "$run_user" -- test -w "$target/server/app.js" 2>/dev/null; then
    hse_perm_fail "运行账号 $run_user 可写应用入口 server/app.js"
    return 1
  fi
  # 实际尝试写文件与替换入口；必须全部失败。
  if runuser -u "$run_user" -- sh -c 'printf x >> "$1/server/app.js"' sh "$target" 2>/dev/null; then
    hse_perm_fail "运行账号 $run_user 实际写入 app.js 成功"
    return 1
  fi
  if runuser -u "$run_user" -- sh -c 'touch "$1/server/.hse-writable-probe"' sh "$target" 2>/dev/null; then
    rm -f "$target/server/.hse-writable-probe"
    hse_perm_fail "运行账号 $run_user 实际在应用目录创建文件成功"
    return 1
  fi
  if runuser -u "$run_user" -- sh -c 'rm -f "$1/server/app.js"' sh "$target" 2>/dev/null; then
    hse_perm_fail "运行账号 $run_user 实际删除 app.js 成功"
    return 1
  fi
  # 运行账号必须仍然可读取代码。
  runuser -u "$run_user" -- test -r "$target/server/app.js" || { hse_perm_fail "运行账号 $run_user 无法读取 app.js"; return 1; }
}

# 创建/收敛运行数据目录：DATA_ROOT root 所有只读遍历；uploads/attachments/logs 单独授权运行账号可写。
ensure_runtime_data_dirs() {
  local data_root="$1" run_user="${2:-ubuntu}" run_group="${3:-ubuntu}"
  install -d -o root -g root -m 0755 "$data_root"
  local d
  for d in uploads attachments logs; do
    install -d -o "$run_user" -g "$run_group" -m 0750 "$data_root/$d"
    chown -R "$run_user:$run_group" "$data_root/$d"
  done
}

# 校验 current/previous 软链接及部署根目录由 root 持有，运行账号不可替换。
verify_deploy_root_control() {
  local deploy_root="$1"
  [[ -d "$deploy_root" ]] || { hse_perm_fail "部署根目录不存在: $deploy_root"; return 1; }
  local bad badlink
  bad="$(find "$deploy_root" -maxdepth 1 ! -type l \( ! -user root -o ! -group root -o -perm /022 \) -print -quit 2>/dev/null || true)"
  badlink="$(find "$deploy_root" -maxdepth 1 -type l \( ! -user root -o ! -group root \) -print -quit 2>/dev/null || true)"
  if [[ -n "$bad" ]]; then
    hse_perm_fail "部署根目录存在非 root 或组/其他可写对象: $bad"
    return 1
  fi
  if [[ -n "$badlink" ]]; then
    hse_perm_fail "部署根目录存在非 root 持有的软链接: $badlink"
    return 1
  fi
}

# ===================== FIX07 发布树安全校验 =====================

# 调用只读 Node 验证器执行软链接逃逸/断链/循环/外部链接拒绝校验；失败一律拒绝发布。
verify_release_symlinks_safe() {
  local target="$1" node_bin="${2:-node}" report="${3:-}"
  local script="${SCRIPT_DIR}/release-tree-security.cjs"
  [[ -d "$target" ]] || { hse_perm_fail "release 目录不存在: $target"; return 1; }
  [[ -f "$script" ]] || { hse_perm_fail "缺少发布树安全验证器: $script"; return 1; }
  command -v "$node_bin" >/dev/null 2>&1 || [[ -x "$node_bin" ]] || { hse_perm_fail "缺少 Node 运行时: $node_bin"; return 1; }
  local args=(symlinks --root "$target")
  [[ -n "$report" ]] && args+=(--json "$report")
  if ! "$node_bin" "$script" "${args[@]}" >/dev/null; then
    hse_perm_fail "release 软链接安全校验失败（外部链接/断链/循环/非 root 所有/组或其他可写均拒绝）: $target"
    return 1
  fi
}

# 调用只读 Node 验证器执行文件名+权限+内容三重敏感信息扫描；发现敏感文件/密钥/口令字面量即拒绝发布。
verify_release_sensitive_files() {
  local target="$1" node_bin="${2:-node}" report="${3:-}"
  local script="${SCRIPT_DIR}/release-tree-security.cjs"
  [[ -d "$target" ]] || { hse_perm_fail "release 目录不存在: $target"; return 1; }
  [[ -f "$script" ]] || { hse_perm_fail "缺少发布树安全验证器: $script"; return 1; }
  command -v "$node_bin" >/dev/null 2>&1 || [[ -x "$node_bin" ]] || { hse_perm_fail "缺少 Node 运行时: $node_bin"; return 1; }
  local args=(secrets --root "$target")
  [[ -n "$report" ]] && args+=(--json "$report")
  if ! "$node_bin" "$script" "${args[@]}" >/dev/null; then
    hse_perm_fail "release 敏感文件扫描未通过（.env/私钥/云密钥/Token/数据库口令/凭据文件/危险权限均拒绝）: $target"
    return 1
  fi
}

# 发布前统一安全门禁：不修改任何文件，仅校验；输出报告路径由 HSE_SECURITY_REPORT_DIR 控制（可选）。
verify_release_tree_security() {
  local target="$1" node_bin="${2:-node}" report_dir="${3:-}"
  local s_args=() r_args=()
  if [[ -n "$report_dir" ]]; then
    install -d -o root -g root -m 0755 "$report_dir"
    s_args=(--json "$report_dir/release-symlink-security.json")
  fi
  verify_release_symlinks_safe "$target" "$node_bin" "${s_args[1]:-}" || return 1
  verify_release_sensitive_files "$target" "$node_bin" || return 1
}
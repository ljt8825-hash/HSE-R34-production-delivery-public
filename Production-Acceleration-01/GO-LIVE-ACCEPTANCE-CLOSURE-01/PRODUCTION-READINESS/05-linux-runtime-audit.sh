#!/usr/bin/env bash
# =============================================================================
# 05-linux-runtime-audit.sh
# 用途：Linux 生产宿主只读运行态核查脚本（HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 F）
# 基线：a622f43a5c79b543365ce56ffa913827f7ab2fd4（wt-f / fix/ac-01-f-readiness）
# 部署形态：原生 Node.js + systemd（hse-api / hse-outbox-worker），Nginx 反代 127.0.0.1:3000
# 状态：NOT_RUN / NOT_VERIFIED —— 本脚本尚未在生产宿主执行；本轮仅完成脚本准备与语法检查。
#
# 只读安全声明（READ-ONLY CONTRACT）
#   1. 仅使用只读命令：uname / cat / ls / stat / df / ss / netstat / systemctl
#      (is-active/is-enabled/status) / node --version / npm --version /
#      nginx -t（配置语法测试）/ curl（仅探测本地健康接口，不携带凭据头）。
#   2. 不 sudo、不提权、不安装/卸载软件、不写文件、不改配置、不重启服务。
#   3. 环境文件只检查「是否存在 / 权限 / 属主」，绝不打印文件内容；
#      环境变量只报告 SET / UNSET，绝不输出取值。
#   4. 不输出密码、Token、密钥、个人信息；示例地址使用 127.0.0.1 占位。
#   5. 命令不存在时容错跳过并标注 NOT_VERIFIED，不报错退出。
#
# 用法：
#   bash 05-linux-runtime-audit.sh [--help] [--version]
# =============================================================================

set -u
set -o pipefail

SCRIPT_NAME="$(basename "${0}")"
VERSION="1.1.0"

# 探测目标：默认仅回环；可由环境变量覆盖，脚本内不硬编码生产地址。
PROBE_HOST="${HSE_PROBE_HOST:-127.0.0.1}"
PROBE_PORT="${HSE_PROBE_PORT:-3000}"
HEALTH_PATH="${HSE_HEALTH_PATH:-/api/health}"
HEALTH_READY_PATH="${HSE_HEALTH_READY_PATH:-/api/health/ready}"

# 候选环境文件（只做存在性/权限核查，绝不读取内容）
# 基线部署：/etc/hse/hse-api.env（API）、/etc/hse/hse-outbox-worker.env（Worker）
ENV_FILE_CANDIDATES=(
  "/etc/hse/hse-api.env"
  "/etc/hse/hse-outbox-worker.env"
  "./.env"
  "./.env.production"
)

# 仅核查「是否已设置」的关键环境变量名（不打印取值）
ENV_VAR_NAMES=(
  "NODE_ENV"
  "PORT"
  "DB_HOST"
  "DB_PORT"
  "DB_NAME"
  "DB_USER"
  "DB_PASSWORD"
  "DB_SSLMODE"
  "DB_SSLROOTCERT"
  "DB_SSL_CA_PATH"
  "DB_SSL_CA"
  "JWT_SECRET"
  "JWT_REFRESH_SECRET"
  "DATA_ENCRYPTION_KEY"
  "FEISHU_SYNC_ENABLED"
  "OUTBOX_IN_PROCESS_WORKER_ENABLED"
  "HSE_AUTO_ASSESSMENT_ENABLED"
)

print_help() {
  cat <<'EOF'
只读 Linux 运行态核查脚本（HSE 生产发布准备）

用法:
  bash 05-linux-runtime-audit.sh [选项]

选项:
  --help      显示本帮助
  --version   输出版本号

环境变量（可选，脚本内不硬编码生产地址）:
  HSE_PROBE_HOST        健康探测主机，默认 127.0.0.1
  HSE_PROBE_PORT        健康探测端口，默认 3000
  HSE_HEALTH_PATH       健康检查路径，默认 /api/health
  HSE_HEALTH_READY_PATH 就绪检查路径，默认 /api/health/ready

安全边界:
  - 只读命令；不 sudo、不写系统、不改配置、不重启服务
  - 环境文件只查存在性/权限/属主；环境变量只报 SET/UNSET，不输出取值
  - 缺失命令容错跳过，标注 NOT_VERIFIED
EOF
}

if [ "${#}" -gt 0 ]; then
  case "${1}" in
    --help|-h)
      print_help
      exit 0
      ;;
    --version|-V)
      echo "${SCRIPT_NAME} ${VERSION}"
      exit 0
      ;;
    *)
      echo "未知参数: ${1}" >&2
      print_help >&2
      exit 2
      ;;
  esac
fi

# -----------------------------------------------------------------------------
# 通用辅助
# -----------------------------------------------------------------------------
have() { command -v "${1}" >/dev/null 2>&1; }

section() {
  echo
  echo "=================================================================="
  echo "== ${1}"
  echo "=================================================================="
}

note_skip() { echo "  [NOT_VERIFIED] ${1} 不存在或不可用，跳过"; }

# 只报告环境变量 SET / UNSET，绝不展开取值
env_var_state() {
  local name="${1}"
  if [ -n "${!name:-}" ]; then
    echo "  ${name}=SET"
  else
    echo "  ${name}=UNSET"
  fi
}

# -----------------------------------------------------------------------------
# 1. 操作系统 / 内核
# -----------------------------------------------------------------------------
section "1. 操作系统与内核（只读）"

if have uname; then
  echo "  kernel: $(uname -srm)"
else
  note_skip "uname"
fi

if [ -r /etc/os-release ]; then
  echo "  --- /etc/os-release（仅读取名称/版本字段）---"
  grep -E '^(NAME|VERSION|ID|PRETTY_NAME)=' /etc/os-release 2>/dev/null || echo "  [NOT_VERIFIED] 无法解析 os-release"
else
  note_skip "/etc/os-release"
fi

if have uptime; then
  echo "  uptime: $(uptime -p 2>/dev/null || uptime)"
else
  note_skip "uptime"
fi

# -----------------------------------------------------------------------------
# 2. systemd 状态（只读；非 systemd 宿主容错）
#    基线单元：hse-api.service / hse-outbox-worker.service / nginx.service
# -----------------------------------------------------------------------------
section "2. systemd 与服务状态（只读）"

if have systemctl; then
  echo "  systemd 是否为 PID1: $(ps -p 1 -o comm= 2>/dev/null || echo unknown)"
  for svc in hse-api hse-outbox-worker nginx; do
    if systemctl list-unit-files "${svc}.service" >/dev/null 2>&1; then
      echo "  --- service: ${svc} ---"
      echo "  active: $(systemctl is-active "${svc}.service" 2>/dev/null || echo NOT_VERIFIED)"
      echo "  enabled: $(systemctl is-enabled "${svc}.service" 2>/dev/null || echo NOT_VERIFIED)"
      systemctl status "${svc}.service" --no-pager -l 2>/dev/null | head -n 12 || echo "  [NOT_VERIFIED] status 读取失败"
    else
      echo "  [NOT_VERIFIED] unit ${svc}.service 不存在，跳过"
    fi
  done
else
  note_skip "systemctl"
fi

# -----------------------------------------------------------------------------
# 3. Node / 运行时版本（只读）
# -----------------------------------------------------------------------------
section "3. Node.js / 运行时版本（只读）"

if have node; then
  echo "  node: $(node --version 2>/dev/null || echo NOT_VERIFIED)"
else
  note_skip "node"
fi

if have npm; then
  echo "  npm: $(npm --version 2>/dev/null || echo NOT_VERIFIED)"
else
  note_skip "npm"
fi

# -----------------------------------------------------------------------------
# 4. 进程概览（只读；不打印命令行中的敏感参数）
# -----------------------------------------------------------------------------
section "4. 相关进程概览（只读，不回显敏感命令行参数）"

if have ps; then
  ps -eo pid,user,comm,etime --no-headers 2>/dev/null \
    | grep -E 'node|nginx|postgres' \
    | grep -v grep \
    | head -n 30 \
    || echo "  [NOT_VERIFIED] 未发现相关进程"
else
  note_skip "ps"
fi

# -----------------------------------------------------------------------------
# 5. 监听端口（只读）
# -----------------------------------------------------------------------------
section "5. 监听端口（只读）"

if have ss; then
  ss -tlnp 2>/dev/null || echo "  [NOT_VERIFIED] ss 读取失败"
elif have netstat; then
  netstat -tlnp 2>/dev/null || echo "  [NOT_VERIFIED] netstat 读取失败"
else
  note_skip "ss / netstat"
fi

echo "  说明：生产后端应仅监听 127.0.0.1:3000，公网入口由 Nginx 反代；"
echo "        0.0.0.0 直暴露后端端口需人工复核。"

# -----------------------------------------------------------------------------
# 6. 环境文件存在性 / 权限 / 属主（绝不读取内容）
# -----------------------------------------------------------------------------
section "6. 环境文件核查（只查存在性/权限/属主，不打印内容）"

for f in "${ENV_FILE_CANDIDATES[@]}"; do
  if [ -e "${f}" ]; then
    if have stat; then
      echo "  ${f}: mode=$(stat -c '%a' "${f}" 2>/dev/null) owner=$(stat -c '%U' "${f}" 2>/dev/null) size=$(stat -c '%s' "${f}" 2>/dev/null)"
    else
      ls -ld "${f}" 2>/dev/null || echo "  [NOT_VERIFIED] ${f} 状态读取失败"
    fi
    echo "  权限复核：不应为 644/777；建议 0640 root:hse（仅提示，不修改）。"
  else
    echo "  [NOT_VERIFIED] ${f} 不存在"
  fi
done

echo "  --- 关键环境变量状态（仅 SET/UNSET，不输出取值）---"
for v in "${ENV_VAR_NAMES[@]}"; do
  env_var_state "${v}"
done

# -----------------------------------------------------------------------------
# 7. 日志目录（只读列示，不回显日志内容）
# -----------------------------------------------------------------------------
section "7. 日志目录（只读列示，不打印日志正文）"

LOG_DIR_CANDIDATES=("/var/log/hse" "./logs" "../logs")
for d in "${LOG_DIR_CANDIDATES[@]}"; do
  if [ -d "${d}" ]; then
    echo "  ${d}:"
    ls -ld "${d}" 2>/dev/null
    ls -l "${d}" 2>/dev/null | head -n 10
    if have du; then
      du -sh "${d}" 2>/dev/null
    fi
  else
    echo "  [NOT_VERIFIED] ${d} 不存在"
  fi
done

# -----------------------------------------------------------------------------
# 8. 磁盘 / 空间（只读）
# -----------------------------------------------------------------------------
section "8. 磁盘空间（只读）"

if have df; then
  df -h 2>/dev/null || echo "  [NOT_VERIFIED] df 读取失败"
else
  note_skip "df"
fi

# -----------------------------------------------------------------------------
# 9. Nginx 配置语法测试（只读；不 reload、不重启）
# -----------------------------------------------------------------------------
section "9. Nginx 配置语法检查（只读）"

if have nginx; then
  NGINX_CONF="${NGINX_CONF:-}"
  if [ -n "${NGINX_CONF}" ] && [ -f "${NGINX_CONF}" ]; then
    echo "  nginx -t -c ${NGINX_CONF}（语法测试，不改动系统）"
    nginx -t -c "${NGINX_CONF}" 2>&1 | head -n 20 || echo "  [NOT_VERIFIED] nginx -t 未通过或配置缺失"
  else
    echo "  nginx -t（默认配置语法测试，不改动系统）"
    nginx -t 2>&1 | head -n 20 || echo "  [NOT_VERIFIED] nginx -t 未通过"
  fi
else
  note_skip "nginx（如反向代理在其他宿主，此处跳过属预期）"
fi

# -----------------------------------------------------------------------------
# 10. 本地健康接口探测（仅回环；不携带 Authorization 等敏感头）
# -----------------------------------------------------------------------------
section "10. 本地健康接口探测（不携带凭据头）"

build_url() {
  local path="${1}"
  if [ -n "${PROBE_PORT}" ]; then
    echo "http://${PROBE_HOST}:${PROBE_PORT}${path}"
  else
    echo "http://${PROBE_HOST}${path}"
  fi
}

if have curl; then
  for path in "${HEALTH_PATH}" "${HEALTH_READY_PATH}"; do
    url="$(build_url "${path}")"
    echo "  GET ${url}"
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 \
      -H 'Accept: application/json' "${url}" 2>/dev/null || echo 000)"
    echo "  HTTP status: ${code}（000 = 连接失败/未就绪；不展示响应头与响应体）"
  done
else
  note_skip "curl"
fi

# -----------------------------------------------------------------------------
# 11. 结论与边界
# -----------------------------------------------------------------------------
section "11. 核查结论与边界"

cat <<'EOF'
  - 本脚本全部为只读核查；未执行任何写操作、未 sudo、未修改系统配置。
  - 生产宿主上的实测结果需由授权人员在目标环境执行后回填：
      PASS / FAIL / NOT_VERIFIED / NOT_RUN。
  - 本脚本未连接生产网络、未读取生产环境变量取值、未读取生产日志正文。
  - 远端/云侧配置（TLS、备份、PITR、Nginx 证书链）不在本脚本范围内，
    对应清单：02-TLS / 03-BACKUP-PITR / 04-RESTORE-DRILL / 06-NGINX-TLS。
EOF

echo
echo "[完成] ${SCRIPT_NAME} ${VERSION} 只读核查结束。"
exit 0

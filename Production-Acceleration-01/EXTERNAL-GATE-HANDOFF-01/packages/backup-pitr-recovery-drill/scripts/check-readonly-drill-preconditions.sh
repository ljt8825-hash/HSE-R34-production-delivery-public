#!/usr/bin/env bash
# =============================================================================
# HSE 备份/PITR/恢复演练 · 演练前只读前置检查脚本（模板）
#
# 用途：在【已授权】的隔离实例恢复演练开始前，做静态/本地只读前置检查：
#   - 输出/日志目录存在性与可写性（本地工作目录，不连接数据库）
#   - 工具版本存在性（psql / pg_dump / pg_restore / pg_isready 等，仅 --version）
#   - 目标隔离实例参数安全门禁：无生产 host 默认值；必须显式声明隔离环境；
#     命中生产/非隔离特征即拒绝；不执行恢复、不连接数据库、不调用云 API。
#
# 安全约束（硬性）：
#   * 本脚本【不执行】pg_dump / pg_restore / 恢复命令 / 云控制台操作；
#   * 本脚本【不连接】任何数据库；版本检查仅调用工具自身 --version；
#   * 不接受命令行密码；密码只允许经受保护凭据文件/环境变量，本脚本不读取密码明文；
#   * 不含真实账号、密码、连接串、实例 ID、域名；敏感字段留空；
#   * 必须显式传入 --i-understand-isolated-drill 才继续；否则 exit 2 拒绝。
#
# 退出码：0 前置检查通过（仅代表本地静态门禁通过，不等于演练 PASS）；
#         2 安全门禁拒绝（未创建任何对象、未连接任何实例）；
#         1 其他检查失败。
#
# 注意：本脚本为模板，参数与生产特征清单需在授权窗口由 DBA/运维按实际环境填写。
# =============================================================================

set -euo pipefail

# -----------------------------------------------------------------------------
# 参数解析
# -----------------------------------------------------------------------------
usage() {
  cat <<'USAGE'
Usage:
  check-readonly-drill-preconditions.sh \
    --i-understand-isolated-drill \
    --target-host <isolated-host-or-ip> \
    --target-port <port> \
    --target-db <isolated-db-name> \
    --environment isolated \
    [--work-dir <local-dir>] [--pg-bin-dir <dir>]

Flags:
  --i-understand-isolated-drill   显式确认本次为隔离实例演练；缺失即拒绝 (exit 2)。
  --target-host <host>            隔离实例主机/IP；无默认值；禁止填写生产主机。
  --target-port <port>            隔离实例端口；无默认值。
  --target-db <db>                隔离库名；无默认值。
  --environment isolated         必须为 isolated；其他取值（prod/staging-shared 等）拒绝。
  --work-dir <dir>                本地检查/日志目录（默认当前目录）。
  --pg-bin-dir <dir>              PG 客户端工具所在目录（可选）。

本脚本不连接数据库、不执行恢复、不读取密码明文。
USAGE
}

ACK_ISOLATED=0
TARGET_HOST=""
TARGET_PORT=""
TARGET_DB=""
ENVIRONMENT=""
WORK_DIR="$(pwd)"
PG_BIN_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --i-understand-isolated-drill) ACK_ISOLATED=1; shift ;;
    --target-host) TARGET_HOST="${2:-}"; shift 2 ;;
    --target-port) TARGET_PORT="${2:-}"; shift 2 ;;
    --target-db) TARGET_DB="${2:-}"; shift 2 ;;
    --environment) ENVIRONMENT="${2:-}"; shift 2 ;;
    --work-dir) WORK_DIR="${2:-}"; shift 2 ;;
    --pg-bin-dir) PG_BIN_DIR="${2:-}"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "UNKNOWN_OR_FORBIDDEN_ARG: $1" >&2; usage; exit 2 ;;
  esac
done

report() { echo "[precondition] $*"; }
fail_gate() { echo "SAFETY_GATE_REJECTED: $*" >&2; exit 2; }

# -----------------------------------------------------------------------------
# 门禁 1：显式隔离确认
# -----------------------------------------------------------------------------
if [[ "${ACK_ISOLATED}" -ne 1 ]]; then
  fail_gate "缺少 --i-understand-isolated-drill；未确认隔离演练，停止。"
fi

# -----------------------------------------------------------------------------
# 门禁 2：环境必须为 isolated（无默认值）
# -----------------------------------------------------------------------------
if [[ -z "${ENVIRONMENT}" ]]; then
  fail_gate "缺少 --environment；必须显式声明 isolated。"
fi
if [[ "${ENVIRONMENT}" != "isolated" ]]; then
  fail_gate "environment='${ENVIRONMENT}' 非 isolated；仅允许隔离实例演练。"
fi

# -----------------------------------------------------------------------------
# 门禁 3：目标实例参数必须显式提供，且不得为生产/共享特征
# 说明：下列生产特征清单为模板占位，授权窗口由 DBA/运维按真实环境补全；
#       在清单留空时，脚本仍拒绝空值、拒绝共享库名前缀、拒绝回写生产的常见标记。
# -----------------------------------------------------------------------------
if [[ -z "${TARGET_HOST}" ]]; then
  fail_gate "缺少 --target-host；本脚本不提供生产/默认主机，禁止猜填。"
fi
if [[ -z "${TARGET_PORT}" ]]; then
  fail_gate "缺少 --target-port；请显式提供隔离实例端口。"
fi
if [[ -z "${TARGET_DB}" ]]; then
  fail_gate "缺少 --target-db；请显式提供隔离库名。"
fi

# 端口合法性（仅格式校验，不连接）
if ! [[ "${TARGET_PORT}" =~ ^[0-9]+$ ]] || [[ "${TARGET_PORT}" -lt 1 || "${TARGET_PORT}" -gt 65535 ]]; then
  fail_gate "target-port 非法: '${TARGET_PORT}'"
fi

# 模板占位：生产主机/实例标识清单（授权后由 DBA 填写，禁止写入真实域名/IP 到本模板）
# 匹配到任一非空条目即拒绝。当前清单为空，仅保留校验结构。
PROD_HOST_PATTERNS=(
  # "prod.example.internal"
  # "10.0.0.0/8"
)
for pat in "${PROD_HOST_PATTERNS[@]}"; do
  if [[ -n "${pat}" && "${TARGET_HOST}" == *"${pat}"* ]]; then
    fail_gate "target-host 命中生产特征清单: '${pat}'；拒绝。"
  fi
done

# 共享/生产库名常见标记（模板）：隔离演练库应使用独立演练库名。
case "${TARGET_DB}" in
  prod*|*_prod|production*|*_production|hse_prod|postgres|template0|template1)
    fail_gate "target-db='${TARGET_DB}' 疑似生产/共享库；拒绝。" ;;
esac

# 禁止把本地合成库标记为隔离云端演练目标（避免冒充）
# 说明：本机合成库仅用于本机验证；云端隔离演练目标必须是受控新建实例。
if [[ "${TARGET_HOST}" == "127.0.0.1" || "${TARGET_HOST}" == "localhost" || "${TARGET_HOST}" == "::1" ]]; then
  report "提示：target-host 为 loopback；仅适用于本机合成库自检，不构成云端隔离演练证据。"
fi

# -----------------------------------------------------------------------------
# 门禁 4：本地工作目录只读/可写性检查（不接触数据库）
# -----------------------------------------------------------------------------
if [[ ! -d "${WORK_DIR}" ]]; then
  fail_gate "work-dir 不存在: '${WORK_DIR}'；请先创建本地日志/证据目录。"
fi
if [[ ! -w "${WORK_DIR}" ]]; then
  fail_gate "work-dir 不可写: '${WORK_DIR}'"
fi
report "work-dir OK: ${WORK_DIR}"

# -----------------------------------------------------------------------------
# 门禁 5：PG 客户端工具版本存在性（仅 --version，不连接）
# -----------------------------------------------------------------------------
pg_tool() {
  local tool="$1"
  if [[ -n "${PG_BIN_DIR}" ]]; then
    echo "${PG_BIN_DIR}/${tool}"
  else
    echo "${tool}"
  fi
}

for tool in psql pg_dump pg_restore pg_isready; do
  bin="$(pg_tool "${tool}")"
  if command -v "${bin}" >/dev/null 2>&1; then
    ver="$("${bin}" --version 2>/dev/null || echo "version-unavailable")"
    report "tool OK: ${tool} -> ${ver}"
  else
    report "tool MISSING: ${tool}（授权演练时由 DBA/运维确认工具版本；本轮不安装）"
  fi
done

# -----------------------------------------------------------------------------
# 门禁 6：凭据通道检查（不读取密码明文）
# 仅确认是否提供受保护凭据文件/环境变量；本脚本不解析、不打印、不回显密码。
# -----------------------------------------------------------------------------
if [[ -n "${PGPASSFILE:-}" ]]; then
  report "凭据通道: PGPASSFILE 已设置（内容不读取、不打印）"
elif [[ -n "${PGPASSWORD:-}" ]]; then
  report "凭据通道: PGPASSWORD 环境变量已设置（内容不读取、不打印）"
else
  report "凭据通道: 未检测到 PGPASSWORD/PGPASSFILE；隔离核对账号需在授权窗口准备。"
fi

# -----------------------------------------------------------------------------
# 汇总：本地静态门禁通过（不等于演练 PASS，不等于生产 READY）
# -----------------------------------------------------------------------------
cat <<REPORT_SUMMARY
{
  "status": "PRECONDITIONS_LOCAL_PASS",
  "note": "仅本地静态门禁通过；未连接数据库、未执行恢复、未调用云控制台。",
  "environment": "${ENVIRONMENT}",
  "targetHost": "<redacted>",
  "targetPort": "${TARGET_PORT}",
  "targetDb": "<redacted>",
  "workDir": "${WORK_DIR}",
  "productionState": "PRODUCTION_NOT_READY",
  "drillState": "NOT_RUN"
}
REPORT_SUMMARY

exit 0

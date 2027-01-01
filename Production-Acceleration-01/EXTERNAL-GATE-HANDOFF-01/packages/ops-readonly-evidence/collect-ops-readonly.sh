#!/usr/bin/env bash
# =============================================================================
# READ ONLY · HSE 生产环境只读证据采集脚本（HSE-EXTERNAL-GATE-HANDOFF-01 任务 C）
#
# 硬性约束（与 README.md §5 一致）：
#   * 本脚本只执行只读命令；所有采集输出只写入 OUTDIR 指定的本地证据目录。
#   * 不连接生产控制台；不读取/导出私钥、Token、连接串、业务明细。
#   * 脚本内不含任何真实生产 IP / 域名 / 账号 / 密码 / Token / 连接串；
#     目标地址均由执行人在授权窗口通过环境变量或清单文件提供。
#   * 本脚本编制阶段未访问任何生产环境；生产状态保持 PRODUCTION_NOT_READY。
#
# 用法（授权只读窗口内，在受控工作机/目标主机上执行）：
#   OUTDIR=/path/to/local/evidence \
#   DOMAIN_LIST=/path/to/domains.list \
#   HSE_API_BASE_URL=http://127.0.0.1:3000 \
#   bash collect-ops-readonly.sh
#
#   OUTDIR          必填，执行人本地受控证据目录（脚本拒绝系统目录）
#   DOMAIN_LIST    可选，一行一个域名（占位或实际授权域名），用于 TLS 只读采集
#   HSE_API_BASE_URL 可选，本机/目标主机只读健康检查基础地址（仅 GET 只读端点）
# =============================================================================

set -u

# -----------------------------------------------------------------------------
# 0. 前置校验：输出目录、基础环境
# -----------------------------------------------------------------------------

: "${OUTDIR:?[REFUSE] 请先设置 OUTDIR 为执行人本地受控证据目录}"

# 拒绝把证据写到系统目录；证据目录必须由执行人显式指定并受控。
case "$OUTDIR" in
  /etc/*|/usr/*|/var/*|/root/*|/home/*|/boot/*|/dev/*|/proc/*|/sys/*)
    echo "[REFUSE] OUTDIR 不得为系统目录: $OUTDIR" >&2
    exit 2
    ;;
esac

mkdir -p "$OUTDIR" || { echo "[REFUSE] 无法创建 OUTDIR: $OUTDIR" >&2; exit 2; }

DOMAIN_LIST="${DOMAIN_LIST:-}"
HSE_API_BASE_URL="${HSE_API_BASE_URL:-http://127.0.0.1:3000}"
HEALTH_TIMEOUT_SEC="${HEALTH_TIMEOUT_SEC:-5}"

EVIDENCE_TAG="$(date -u +%Y%m%dT%H%M%SZ)"
echo "[INFO] 证据目录: $OUTDIR"
echo "[INFO] 采集时间(UTC): $EVIDENCE_TAG"
echo "[INFO] 本脚本为只读采集；如某命令不存在或无权限，对应文件记录 NOT_RUN/无权限，不视为失败变更。"

# 只读执行助手：ro <输出文件> <命令...>
# 记录命令、UTC 时间与原始输出；不修改目标系统。
ro() {
  local out="$1"
  shift
  {
    echo "# === collected at $(date -u +%FT%TZ) ==="
    echo "# === cmd: $*"
    "$@" 2>&1
    echo "# === exit: $? ==="
  } >> "$OUTDIR/$out"
}

# 基础脱敏流：在写入网关/配置类证据前替换密钥类行与连接串为 [REDACTED]。
# 注意：IP/域名/账号占位化由执行人归档前人工复核完成（见 README §3）。
redact_stream() {
  sed -E \
    -e 's#(ssl_certificate_key[[:space:]]+)[^;]+#\1[REDACTED]#Ig' \
    -e 's#(ssl_client_certificate[[:space:]]+)[^;]+#\1\1[REDACTED]#Ig' \
    -e 's#(password|passwd|secret|appsecret|token|cookie|authorization|api[_-]?key|access[_-]?key|secret[_-]?key)([[:space:]]*[:=][[:space:]]*)[^[:space:];,]+#\1\2[REDACTED]#Ig' \
    -e 's#(postgres(ql)?://)[^/@[:space:]]+@#\1[REDACTED]@#Ig'
}

# 环境变量键名采集：只输出键名，绝不输出值。
env_keys_only() {
  local file="$1"
  if [ -r "$file" ]; then
    grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$file" 2>/dev/null | cut -d= -f1
  else
    echo "[NOT_RUN] 环境文件不可读: <redacted-path>"
  fi
}

# -----------------------------------------------------------------------------
# a) Ubuntu 版本 / 内核 / uptime / 时区；Node 版本 / 路径 / 包管理器
#    关联：B-10；P1-3、P1-4、P1-7；TASK-E E-10、E-11
# -----------------------------------------------------------------------------
echo "[INFO] a) OS / 运行时基线"

ro "01-os-release.txt"      cat /etc/os-release
ro "01-uname.txt"          uname -a
ro "01-architecture.txt"   dpkg --print-architecture
ro "01-uptime.txt"          uptime
ro "01-timezone.txt"        timedatectl
ro "01-node-path.txt"       bash -c 'command -v node || echo "[NOT_RUN] node not found"'
ro "01-node-version.txt"    bash -c 'command -v node >/dev/null 2>&1 && node -v || echo "[NOT_RUN] node not found"'
ro "01-npm-version.txt"    bash -c 'command -v npm >/dev/null 2>&1 && npm -v || echo "[NOT_RUN] npm not found"'
ro "01-pnpm-version.txt"   bash -c 'command -v pnpm >/dev/null 2>&1 && pnpm -v || echo "[NOT_RUN] pnpm not found"'

# -----------------------------------------------------------------------------
# b) 磁盘 / 内存 / CPU / 挂载 / inode；关键目录权限/属主/安全模块（只读）
#    关联：B-10；P1-4；TASK-E E-13
#    关键目录路径由执行人按目标主机实际只读填写到下面 DIR_LIST，不得硬编码。
# -----------------------------------------------------------------------------
echo "[INFO] b) 资源 / 目录权限基线"

ro "02-df-h.txt"            df -h
ro "02-df-inode.txt"        df -i
ro "02-memory.txt"          free -h
ro "02-cpu.txt"             lscpu
ro "02-mount.txt"           mount
ro "02-top-summary.txt"      top -bn1 | head -n 20

# 关键目录：部署目录 / 日志目录 / 上传或对象存储挂载目录 / 数据目录。
# 路径占位由执行人在授权窗口替换为实际只读路径；此处不硬编码生产路径。
DIR_LIST="${DIR_LIST:-/opt/hse /var/log/hse /run/hse-worker}"
{
  echo "# === collected at $(date -u +%FT%TZ) ==="
  for d in $DIR_LIST; do
    echo "# --- $d"
    if [ -e "$d" ]; then
      ls -ld "$d" 2>&1
      stat "$d" 2>&1
      getfacl "$d" 2>&1 || true
    else
      echo "[NOT_FOUND] $d"
    fi
  done
} >> "$OUTDIR/02-key-dirs.txt"

ro "02-apparmor.txt"        bash -c 'command -v apparmor_status >/dev/null 2>&1 && apparmor_status || echo "[NOT_RUN] apparmor_status not available"'
ro "02-selinux.txt"         bash -c 'command -v sestatus >/dev/null 2>&1 && sestatus || echo "[NOT_RUN] sestatus not available"'

# -----------------------------------------------------------------------------
# c) Nginx 脱敏配置 / include 结构 / server_name / listen / location→proxy_pass /
#    upstream / 超时 / 缓冲 / 转发头 / WebSocket（只读）
#    关联：B-04、B-10；P1-4；TASK-E E-14、E-15、E-17
# -----------------------------------------------------------------------------
echo "[INFO] c) Nginx 配置只读盘点（脱敏）"

ro "03-nginx-version.txt"   bash -c 'command -v nginx >/dev/null 2>&1 && nginx -v 2>&1 || echo "[NOT_RUN] nginx not found"'

# nginx -T 全量配置经脱敏流落盘；执行人复核 IP/域名占位化。
if command -v nginx >/dev/null 2>&1; then
  {
    echo "# === collected at $(date -u +%FT%TZ) ==="
    echo "# === cmd: nginx -T (redacted stream)"
    nginx -T 2>&1 | redact_stream
    echo "# === exit: ${PIPESTATUS[0]} ==="
  } >> "$OUTDIR/03-nginx-T-redacted.txt"
fi

# 关系抽取（只读，基于脱敏后的配置文本；不修改配置）。
if [ -r "$OUTDIR/03-nginx-T-redacted.txt" ]; then
  {
    echo "# === listen / server_name / location / proxy_pass / upstream 抽取 ==="
    grep -nE '^\s*(listen|server_name|location|proxy_pass|upstream|proxy_set_header|proxy_read_timeout|proxy_buffering|proxy_http_version|Upgrade|Connection)\b' \
      "$OUTDIR/03-nginx-T-redacted.txt" || true
  } >> "$OUTDIR/03-nginx-relations.txt"
fi

# -----------------------------------------------------------------------------
# d) TLS 证书链 / 有效期 / 主体 / 签发者 / 序列号 / 指纹 / 协议 / 身份验证
#    关联：B-04；P1-4；TASK-E E-16
#    只读握手；不读取私钥；多域名逐个采集；超时由执行人控制。
# -----------------------------------------------------------------------------
echo "[INFO] d) TLS 证书元数据只读采集"

TLS_TIMEOUT_SEC="${TLS_TIMEOUT_SEC:-8}"

if [ -n "$DOMAIN_LIST" ] && [ -r "$DOMAIN_LIST" ]; then
  while IFS= read -r domain; do
    [ -z "$domain" ] && continue
    case "$domain" in \#*) continue ;; esac
    safe_tag="$(echo "$domain" | sed -E 's/[^A-Za-z0-9.-]/_/g')"
    out="04-tls-${safe_tag}.txt"
    {
      echo "# === collected at $(date -u +%FT%TZ) ==="
      echo "# === domain: <redacted-$safe_tag> ==="
      echo "# --- certificate metadata (no private key material)"
      echo | timeout "$TLS_TIMEOUT_SEC" openssl s_client \
        -servername "$domain" -connect "$domain:443" 2>/dev/null \
        | openssl x509 -noout -subject -issuer -dates -serial -fingerprint -sha256 2>&1
      echo "# --- protocol / cipher (brief handshake)"
      echo | timeout "$TLS_TIMEOUT_SEC" openssl s_client \
        -servername "$domain" -connect "$domain:443" -brief 2>&1
    } >> "$OUTDIR/$out"
  done < "$DOMAIN_LIST"
else
  echo "[NOT_RUN] DOMAIN_LIST 未提供或不可读；TLS 证书项保持 NOT_CONFIRMED。" \
    >> "$OUTDIR/04-tls-not-run.txt"
fi

# -----------------------------------------------------------------------------
# e) 当前旧服务 / 新服务 / Feishu Worker / 定时任务 / systemd units / 进程清单
#    关联：B-06、B-10；P1-4；TASK-E E-12、E-17、E-19
# -----------------------------------------------------------------------------
echo "[INFO] e) 服务 / 进程 / 定时任务只读盘点"

ro "05-processes.txt"       ps -ef
ro "05-systemd-units.txt"  bash -c 'command -v systemctl >/dev/null 2>&1 && systemctl list-units --type=service --all --no-pager || echo "[NOT_RUN] systemctl not available"'
ro "05-systemd-timers.txt"  bash -c 'command -v systemctl >/dev/null 2>&1 && systemctl list-timers --all --no-pager || echo "[NOT_RUN] systemctl not available"'
ro "05-crontab-current.txt" bash -c 'crontab -l 2>&1 || echo "[NOT_RUN] no crontab for current user"'
ro "05-cron-dirs.txt"       bash -c 'ls -la /etc/cron.d /etc/cron.daily /etc/cron.hourly 2>&1 || true'

# 与 HSE 相关的 unit 名（占位关键词，执行人按实际 unit 名复核）。
ro "05-hse-units.txt"       bash -c 'command -v systemctl >/dev/null 2>&1 && systemctl list-units --type=service --all --no-pager | grep -Ei "hse|node|pm2|worker" || echo "[NOT_FOUND] no matching unit"'

# -----------------------------------------------------------------------------
# f) systemd 状态 / 启动命令 / 环境变量键名 / 日志轮转 / 健康检查端点 /
#    端口监听 / 防火墙（只读；不重启、不改配置、不输出环境变量值）
#    关联：B-10、B-11；P1-3、P1-4、P2-2、P2-6；TASK-E E-12、E-13、E-17
# -----------------------------------------------------------------------------
echo "[INFO] f) systemd / 健康检查 / 端口 / 防火墙只读盘点"

# 候选 unit 名（来自部署模板，执行人按目标主机实际 unit 名核对）。
UNIT_LIST="${UNIT_LIST:-hse-api.service hse-outbox-worker.service hse-api-readiness.timer hse-outbox-worker-healthcheck.timer}"

if command -v systemctl >/dev/null 2>&1; then
  {
    echo "# === collected at $(date -u +%FT%TZ) ==="
    for u in $UNIT_LIST; do
      echo "########## $u"
      echo "--- status ---"
      systemctl status "$u" --no-pager 2>&1 || echo "[NOT_FOUND] $u"
      echo "--- cat (unit 指令；EnvironmentFile 路径仅记录路径占位) ---"
      systemctl cat "$u" --no-pager 2>&1 || true
      echo "--- show: 仅记录键名级属性，不展开环境变量值 ---"
      systemctl show "$u" -p Id -p FragmentPath -p ExecStart -p Restart -p RestartSec -p User -p Group -p WorkingDirectory -p EnvironmentFiles 2>&1 || true
      echo
    done
  } >> "$OUTDIR/06-systemd-units.txt"
fi

# 环境变量键名清单（不采集值）；env 文件路径来自 unit 模板占位，执行人复核。
ENV_FILES="${ENV_FILES:-/etc/hse/hse-api.env /etc/hse/hse-outbox-worker.env}"
{
  echo "# === collected at $(date -u +%FT%TZ) ==="
  for f in $ENV_FILES; do
    echo "--- env keys only: <redacted-path>"
    env_keys_only "$f"
  done
} >> "$OUTDIR/06-env-keys-only.txt"

# 日志轮转配置（只读查看；不执行轮转、不改配置）。
ro "06-logrotate-conf.txt"  bash -c 'ls -la /etc/logrotate.d/ 2>&1 || true'
ro "06-logrotate-hse.txt"    bash -c 'cat /etc/logrotate.d/hse-native 2>&1 || echo "[NOT_FOUND] hse-native logrotate conf"'

# 健康检查：仅 GET 只读端点；记录状态码与响应时间，不记录主机/库名/错误细节。
{
  echo "# === collected at $(date -u +%FT%TZ) ==="
  for ep in /api/health /api/health/ready; do
    echo "--- GET $ep"
    curl -fsS -m "$HEALTH_TIMEOUT_SEC" -o /dev/null \
      -w 'http_code=%{http_code} time_total=%{time_total}s\n' \
      "${HSE_API_BASE_URL}${ep}" 2>&1 || echo "[NOT_RUN] $ep 不可达或无权限"
  done
} >> "$OUTDIR/06-health-endpoints.txt"

ro "06-ss-listen.txt"       bash -c 'command -v ss >/dev/null 2>&1 && ss -ltnp || echo "[NOT_RUN] ss not available"'
ro "06-ufw-status.txt"      bash -c 'command -v ufw >/dev/null 2>&1 && ufw status verbose || echo "[NOT_RUN] ufw not available"'

# -----------------------------------------------------------------------------
# g) 部署 / 回滚 / 值班 / 升级 / 回退决策人：本脚本不采集个人信息，
#    联系人由执行人按 OPS-RESPONSIBILITY-TEMPLATE.md 留空填写。
#    关联：B-10、B-12；PA01 OPS 组
# -----------------------------------------------------------------------------
echo "[INFO] g) 责任交接信息见 OPS-RESPONSIBILITY-TEMPLATE.md（留空待填）"

# -----------------------------------------------------------------------------
# h) 旧 H5 入口（域名/CDN/托管路径/版本/静态文件校验）与旧 Feishu Worker
#    写入路径（进程/调度/配置键/目标 base/table/脚本版本）只读盘点。
#    关联：B-06；P0-3、P1-6；TASK-D §2；TASK-E E-18、E-19、E-20
#    注意：飞书 appToken/tableId 明文不得落盘；记录“目标标识占位 + 来源配置键名”。
# -----------------------------------------------------------------------------
echo "[INFO] h) 旧 H5 / 旧 Worker 写入路径只读盘点"

{
  echo "# === collected at $(date -u +%FT%TZ) ==="
  echo "# 旧 H5 托管方式 / 入口 / 版本：控制台只读查看结果由执行人脱敏后填入记录表。"
  echo "# 旧 Worker 进程/调度："
  ps -ef 2>/dev/null | grep -Ei 'worker|grid|h5|feishu' | grep -v grep || echo "[NOT_FOUND] no matching worker process"
  echo "# 旧 Worker 相关 unit / timer："
  command -v systemctl >/dev/null 2>&1 && \
    systemctl list-units --type=service --all --no-pager 2>/dev/null | grep -Ei 'worker|h5|grid' || \
    echo "[NOT_FOUND] no matching unit"
  echo "# 配置键名清单（值不落盘；目标 base/table 以占位记录，见记录表）："
  echo "[待执行人按旧 Worker 配置键名填写，例如目标标识对应的配置键名，不填明文 ID]"
} >> "$OUTDIR/08-legacy-h5-worker.txt"

# -----------------------------------------------------------------------------
# 收尾：生成证据目录清单与 SHA256（执行人归档前复核脱敏后再计算/登记）。
# -----------------------------------------------------------------------------
echo "[INFO] 采集完成。证据文件清单："
ls -1 "$OUTDIR" > "$OUTDIR/00-evidence-file-list.txt"
cat "$OUTDIR/00-evidence-file-list.txt"

echo "[NEXT] 归档前：1) 人工复核脱敏（IP/域名/账号占位化）；2) 计算 SHA256 并登记记录表；3) 运维签字。"

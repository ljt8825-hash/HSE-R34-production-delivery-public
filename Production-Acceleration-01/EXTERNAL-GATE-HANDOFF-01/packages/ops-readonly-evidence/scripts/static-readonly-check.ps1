# =============================================================================
# 静态只读 / 禁用命令 / 敏感信息扫描（本机执行，不连接任何环境）
# 用途：在不访问生产的前提下，核对 collect-ops-readonly.sh 满足：
#   1) 无可执行的变更类命令（启停/重载/写文件/权限变更/环境变更/Worker 启停）；
#   2) 无硬编码真实 IP / 域名 / 账号 / 密码 / Token / 连接串；
#   3) 若 bash 可用，执行 `bash -n` 语法检查。
# 输出：../logs/static-readonly-check.log
# =============================================================================

$ErrorActionPreference = 'Stop'
$pkgDir = Split-Path -Parent $PSScriptRoot
$shFile = Join-Path $pkgDir 'collect-ops-readonly.sh'
$logDir = Join-Path $pkgDir 'logs'
$logFile = Join-Path $logDir 'static-readonly-check.log'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$log = New-Object System.Collections.Generic.List[string]
function Add-Line([string]$line) { $log.Add($line) }

Add-Line "=== static readonly check · $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') local ==="
Add-Line "package: $pkgDir"
Add-Line "scope: executable shell script only; markdown checklists/templates reviewed manually"
Add-Line ""

# --- 1. 语法检查：bash -n（若可用） -----------------------------------------
$bash = Get-Command bash -ErrorAction SilentlyContinue
$winHost = [Environment]::OSVersion.Platform -eq 'Win32NT'
if ($bash -and -not $winHost) {
    Add-Line "[bash] found: $($bash.Source)"
    $sn = (& bash -n $shFile 2>&1 | Out-String)
    if ($LASTEXITCODE -eq 0) {
        Add-Line "[bash -n] PASS: syntax OK"
    } else {
        Add-Line "[bash -n] FAIL: $sn"
    }
} else {
    $reason = if ($winHost) { 'Windows host: bundled bash.exe is a WSL stub without an installed distro; bash -n not executable' } else { 'bash not available' }
    Add-Line "[bash -n] NOT_RUN: $reason; fallback to static token scan"
}
Add-Line ""

# --- 2. 禁用命令扫描（可执行位置） ------------------------------------------
# 注意：清单/文档中的禁止性说明不纳入本扫描；仅扫描 .sh 脚本本体。
$forbidden = @(
    'systemctl\s+(start|stop|restart|reload|enable|disable|daemon-reload)',
    'service\s+\S+\s+(start|stop|restart|reload)',
    'nginx\s+-s\s+reload',
    '\bsed\s+-i\b',
    '\brm\s+(-\S+\s+)*\S+',
    '\bkill( -|$|all)',
    '\bpkill\b',
    '\bchmod\b',
    '\bchown\b',
    '>\s*/etc/',
    '>\s*/usr/',
    '\bexport\s+[A-Z_]+=',
    'crontab\s+-r',
    'ufw\s+(allow|deny|delete|insert|reload)',
    'openssl\s+.*(genrsa|req\s+-new|pkcs12|rsa\s+-\s*in)'
)

$content = Get-Content -LiteralPath $shFile -Raw
$hits = New-Object System.Collections.Generic.List[string]
foreach ($pat in $forbidden) {
    $m = [regex]::Matches($content, $pat, 'IgnoreCase')
    foreach ($x in $m) { $hits.Add($x.Value) }
}

if ($hits.Count -eq 0) {
    Add-Line "[forbidden-commands] PASS: no mutation verb found in script"
} else {
    Add-Line "[forbidden-commands] FAIL: hits:"
    $hits | Sort-Object -Unique | ForEach-Object { Add-Line "  - $_" }
}
Add-Line ""

# --- 3. 敏感信息硬编码扫描 ---------------------------------------------------
# 真实公网/内网 IPv4（排除回环 127.0.0.1 与占位 0.0.0.0）。
$ipMatches = [regex]::Matches($content, '\b(?:\d{1,3}\.){3}\d{1,3}\b') |
    ForEach-Object { $_.Value } |
    Where-Object { $_ -notmatch '^(127\.0\.0\.1|0\.0\.0\.0)$' } |
    Sort-Object -Unique

$secretPatterns = @(
    '(?i)(password|passwd|secret|appsecret|token|api[_-]?key|access[_-]?key|secret[_-]?key)\s*=\s*[^\s"\'']+',
    'postgres(ql)?://[^\s/@:]+:[^\s/@]+@',
    '-----BEGIN [A-Z ]*PRIVATE KEY-----'
)
$secretHits = New-Object System.Collections.Generic.List[string]
foreach ($p in $secretPatterns) {
    [regex]::Matches($content, $p) | ForEach-Object { $secretHits.Add($_.Value) }
}

if ($ipMatches.Count -eq 0) {
    Add-Line "[hardcoded-ip] PASS: no non-loopback IPv4 literal"
} else {
    Add-Line "[hardcoded-ip] FAIL: IP literals:"
    $ipMatches | ForEach-Object { Add-Line "  - $_" }
}

if ($secretHits.Count -eq 0) {
    Add-Line "[secrets] PASS: no plaintext secret/connection-string/private-key material"
} else {
    Add-Line "[secrets] FAIL: hits:"
    $secretHits | Sort-Object -Unique | ForEach-Object { Add-Line "  - $_" }
}
Add-Line ""

# --- 4. 脚本只读边界自检 ----------------------------------------------------
$writesOut = [regex]::Matches($content, '>>?\s*"\$OUTDIR')
Add-Line ("[write-boundary] INFO: writes targeted at `$OUTDIR: {0} redirections" -f $writesOut.Count)
$sysWrites = [regex]::Matches($content, '>\s*/(etc|usr|var|root|boot|proc|sys)/')
if ($sysWrites.Count -eq 0) {
    Add-Line "[write-boundary] PASS: no redirection to system directories"
} else {
    Add-Line "[write-boundary] FAIL: system-dir writes:"
    $sysWrites | ForEach-Object { Add-Line "  - $($_.Value)" }
}
Add-Line ""

Add-Line "=== check finished ==="
$log | Out-File -LiteralPath $logFile -Encoding utf8
$log | ForEach-Object { Write-Output $_ }

$failed = ($log | Where-Object { $_ -match '\[FAIL\]' }).Count
if ($failed -gt 0) { exit 1 } else { exit 0 }

# WP-D FIX01 基线探测：登录 + 关键端点 HTTP 状态（基线修复前）
$ErrorActionPreference = 'Continue'
$Base = 'http://127.0.0.1:15842'
$Ev = 'F:\hse-sprint13-fix01\evidence\wp-d-permissions'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Save-Json($obj, $name) {
  $safe = ($name -replace '[\\/:*?"<>|]', '-')
  $path = Join-Path $Ev $safe
  $obj | ConvertTo-Json -Depth 12 | Out-File -Encoding utf8 $path
}

function Invoke-Api {
  param([string]$Method, [string]$Path, [string]$Token, [object]$Body, [string]$Label)
  $headers = @{ 'Content-Type' = 'application/json; charset=utf-8' }
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $bodyBytes = $null
  if ($Body) { $bodyBytes = $Utf8.GetBytes(($Body | ConvertTo-Json -Depth 12)) }
  $out = [ordered]@{ label = $Label; method = $Method; path = $Path; timestamp = (Get-Date).ToString('s') }
  try {
    $params = @{ Uri = "$Base$Path"; Method = $Method; Headers = $headers; UseBasicParsing = $true; TimeoutSec = 30 }
    if ($bodyBytes) { $params.Body = $bodyBytes }
    $resp = Invoke-WebRequest @params
    $out.httpStatus = $resp.StatusCode
    try { $out.body = $resp.Content | ConvertFrom-Json } catch { $out.body = $resp.Content }
  } catch {
    $resp = $_.Exception.Response
    if ($resp) {
      $out.httpStatus = [int]$resp.StatusCode
      $errTxt = $_.ErrorDetails.Message
      try { $out.body = $errTxt | ConvertFrom-Json } catch { $out.body = $errTxt }
    } else { $out.httpStatus = 'NO_RESPONSE'; $out.error = $_.Exception.Message }
  }
  return [pscustomobject]$out
}

function Login {
  param([string]$Username, [string]$Password = 'IsoTest#2026')
  $r = Invoke-Api -Method POST -Path '/api/auth/login' -Body @{ username = $Username; password = $Password } -Label "login:$Username"
  $token = $null; $role = $null; $emp = $null
  if ($r.body -and $r.body.data -and $r.body.data.token) { $token = $r.body.data.token; $role = $r.body.data.user.role; $emp = $r.body.data.user.id }
  return [pscustomobject]@{ username = $Username; httpStatus = $r.httpStatus; token = $token; role = $role; userId = $emp; body = $r.body }
}

$accounts = @('wpd01_admin','wpd01_manager','wpd01_inspector','wpd01_orgA_admin','wpd01_orgA_emp','wpd01_orgB_admin','wpd01_orgB_emp','wpd01_nobind','wpd01_noorg','wpd01_resigned')
$tokens = @{}
foreach ($a in $accounts) {
  $l = Login $a
  $tokens[$a] = $l.token
  Write-Host ("{0,-18} login={1} role={2} token={3}" -f $a, $l.httpStatus, $l.role, ($(if($l.token){'yes'}else{'no'})))
  Save-Json $l ("login-$a.json")
}

# 探测端点
$probes = @(
  @{ p='/api/site-mgmt/grid-records'; label='pc-grid-records' },
  @{ p='/api/hse/employee/employees'; label='pc-employees' },
  @{ p='/api/hazards'; label='pc-hazards' },
  @{ p='/api/accidents'; label='pc-accidents' },
  @{ p='/api/violations'; label='pc-violations' },
  @{ p='/api/training/records'; label='pc-training-records' },
  @{ p='/api/mobile/v1/hazard/todos'; label='mobile-todos' },
  @{ p='/api/mobile/v1/patrol/records'; label='mobile-patrol' },
  @{ p='/api/mobile/v1/dispatched'; label='mobile-dispatched' },
  @{ p='/api/mobile/v1/inbox'; label='mobile-inbox' }
)

$results = @()
foreach ($a in $accounts) {
  $tok = $tokens[$a]
  if (-not $tok) { continue }
  foreach ($pr in $probes) {
    $r = Invoke-Api -Method GET -Path $pr.p -Token $tok -Label "$a-$($pr.label)"
    $total = $null
    if ($r.body -and $r.body.data -and $r.body.data.total -ne $null) { $total = $r.body.data.total }
    elseif ($r.body -and $r.body.data -and $r.body.data.list) { $total = @($r.body.data.list).Count }
    $row = [ordered]@{ account=$a; endpoint=$pr.label; http=$r.httpStatus; total=$total; code=($r.body.code); msg=($r.body.message) }
    $results += [pscustomobject]$row
    Write-Host ("{0,-18} {1,-22} HTTP={2} total={3} code={4}" -f $a, $pr.label, $r.httpStatus, $total, $r.body.code)
  }
}
$results | ConvertTo-Json -Depth 8 | Out-File -Encoding utf8 (Join-Path $Ev 'baseline-probe-matrix.json')
Save-Json $results 'baseline-probe-matrix.json'

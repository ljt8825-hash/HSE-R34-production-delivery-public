# FIX01-WPD G-3/G-5 核验：PC grid-records 列表/详情 HTTP + DB 双验证
$ErrorActionPreference = 'Continue'
$Base = 'http://127.0.0.1:15842'
$Ev = 'F:\hse-sprint13-fix01\evidence\wp-d-permissions'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Save-Json($obj, $name) {
  $safe = ($name -replace '[\\/:*?"<>|]', '-')
  $obj | ConvertTo-Json -Depth 12 | Out-File -Encoding utf8 (Join-Path $Ev $safe)
}

function Invoke-Api {
  param([string]$Method, [string]$Path, [string]$Token, [object]$Body)
  $headers = @{ 'Content-Type' = 'application/json; charset=utf-8' }
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $bodyBytes = $null
  if ($Body) { $bodyBytes = $Utf8.GetBytes(($Body | ConvertTo-Json -Depth 12)) }
  $out = [ordered]@{ method = $Method; path = $Path; timestamp = (Get-Date).ToString('s') }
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
  $r = Invoke-Api -Method POST -Path '/api/auth/login' -Body @{ username = $Username; password = $Password }
  $token = $null; $role = $null
  if ($r.body -and $r.body.data -and $r.body.data.token) { $token = $r.body.data.token; $role = $r.body.data.user.role }
  return [pscustomobject]@{ username = $Username; token = $token; role = $role; httpStatus = $r.httpStatus }
}

$accounts = @('wpd01_admin','wpd01_manager','wpd01_inspector','wpd01_orgA_admin','wpd01_orgA_emp','wpd01_orgB_admin','wpd01_orgB_emp','wpd01_nobind','wpd01_noorg','wpd01_resigned')
$tokens = @{}
foreach ($a in $accounts) { $l = Login $a; $tokens[$a] = $l.token; Write-Host ("login {0,-18} {1} role={2}" -f $a, $l.httpStatus, $l.role) }

# 记录 ID 由 admin 列表动态取得（种子重跑后自增）
$adminList = Invoke-Api -Method GET -Path '/api/site-mgmt/grid-records' -Token $tokens['wpd01_admin']
$recordIds = @()
if ($adminList.body -and $adminList.body.data -and $adminList.body.data.list) { $recordIds = @($adminList.body.data.list | ForEach-Object { $_.id }) }
Write-Host "recordIds = $($recordIds -join ',')"
$results = @()
foreach ($a in $accounts) {
  $tok = $tokens[$a]
  if (-not $tok) { continue }
  # 列表
  $list = Invoke-Api -Method GET -Path '/api/site-mgmt/grid-records' -Token $tok
  $listIds = @()
  if ($list.body -and $list.body.data -and $list.body.data.list) { $listIds = @($list.body.data.list | ForEach-Object { $_.id }) }
  $results += [pscustomobject]@{ account=$a; endpoint='grid-records'; http=$list.httpStatus; code=($list.body.code); visibleIds=$listIds; msg=($list.body.message) }
  Write-Host ("{0,-18} LIST  HTTP={1} code={2} visible={3}" -f $a, $list.httpStatus, $list.body.code, ($listIds -join ','))
  # 详情
  foreach ($rid in $recordIds) {
    $d = Invoke-Api -Method GET -Path "/api/site-mgmt/grid-records/$rid" -Token $tok
    $results += [pscustomobject]@{ account=$a; endpoint="grid-records/$rid"; http=$d.httpStatus; code=($d.body.code); detailId=($d.body.data.id); msg=($d.body.message) }
    Write-Host ("{0,-18} DETAIL /{1} HTTP={2} code={3} id={4}" -f $a, $rid, $d.httpStatus, $d.body.code, $d.body.data.id)
  }
}
Save-Json $results 'verify-grid-detail-matrix.json'
Write-Host "saved verify-grid-detail-matrix.json"

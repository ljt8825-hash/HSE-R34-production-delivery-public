# Shared E2E helpers for Sprint-13 WP-E isolation (UTF-8 safe JSON body)
$ErrorActionPreference = 'Continue'
$Base = 'http://127.0.0.1:15834'
$Ev = 'F:\hse-sprint13\evidence\wp-e-isolation'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Save-Json($obj, $name) {
  $safe = ($name -replace '[\\/:*?"<>|]', '-')
  $path = Join-Path $Ev $safe
  $obj | ConvertTo-Json -Depth 12 | Out-File -Encoding utf8 $path
}

function Invoke-Api {
  param(
    [string]$Method, [string]$Path, [string]$Token, [object]$Body, [string]$Label,
    [hashtable]$ExtraHeaders
  )
  $headers = @{ 'Content-Type' = 'application/json; charset=utf-8' }
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  if ($ExtraHeaders) { foreach ($k in $ExtraHeaders.Keys) { $headers[$k] = $ExtraHeaders[$k] } }
  $bodyBytes = $null
  if ($Body) {
    $json = $Body | ConvertTo-Json -Depth 12
    $bodyBytes = $Utf8.GetBytes($json)
  }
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
    } else {
      $out.httpStatus = 'NO_RESPONSE'
      $out.error = $_.Exception.Message
    }
  }
  return [pscustomobject]$out
}

function Login {
  param([string]$Username, [string]$Password = '[REDACTED_SYNTHETIC_TEST_VALUE]')
  $r = Invoke-Api -Method POST -Path '/api/auth/login' -Body @{ username = $Username; password = $Password } -Label "login:$Username"
  $token = $null; $role = $null; $emp = $null
  if ($r.body -and $r.body.data -and $r.body.data.token) { $token = $r.body.data.token; $role = $r.body.data.user.role; $emp = $r.body.data.user.id }
  return [pscustomobject]@{ username = $Username; httpStatus = $r.httpStatus; token = $token; role = $role; userId = $emp; body = $r.body }
}

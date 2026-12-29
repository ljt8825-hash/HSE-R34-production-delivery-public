# Shared E2E helpers for Sprint-11 WP-D
$ErrorActionPreference = 'Continue'
$Base = 'http://127.0.0.1:15813'
$Ev = 'F:\hse-sprint11\evidence\wp-d-org-miniprogram'

function Save-Json($obj, $name) {
  $path = Join-Path $Ev $name
  $obj | ConvertTo-Json -Depth 12 | Out-File -Encoding utf8 $path
}

function Invoke-Api {
  param(
    [string]$Method, [string]$Path, [string]$Token, [object]$Body, [string]$Label
  )
  $headers = @{ 'Content-Type' = 'application/json' }
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $payload = if ($Body) { $Body | ConvertTo-Json -Depth 12 } else { $null }
  $out = [ordered]@{ label = $Label; method = $Method; path = $Path; timestamp = (Get-Date).ToString('s') }
  try {
    $params = @{ Uri = "$Base$Path"; Method = $Method; Headers = $headers; UseBasicParsing = $true; TimeoutSec = 8 }
    if ($payload) { $params.Body = $payload }
    $resp = Invoke-WebRequest @params
    $out.httpStatus = $resp.StatusCode
    $out.body = $resp.Content | ConvertFrom-Json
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
  param([string]$Username, [string]$Password = 'IsoTest#2026')
  $r = Invoke-Api -Method POST -Path '/api/auth/login' -Body @{ username = $Username; password = $Password } -Label "login:$Username"
  $token = $null
  if ($r.body -and $r.body.data -and $r.body.data.token) { $token = $r.body.data.token }
  return [pscustomobject]@{ username = $Username; httpStatus = $r.httpStatus; token = $token; role = $r.body.data.user.role; body = $r.body }
}

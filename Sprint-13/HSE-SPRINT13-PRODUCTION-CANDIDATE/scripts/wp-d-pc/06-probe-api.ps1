$ErrorActionPreference = 'Continue'
$base = 'http://127.0.0.1:15833'
$ev = 'F:\hse-sprint13\evidence\wp-d-pc\net'
function Login($u, $p) {
  $b = @{ username=$u; password=$p } | ConvertTo-Json
  $r = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body $b
  return $r.data
}
function Call($tok, $method, $path) {
  try {
    $resp = Invoke-WebRequest -Uri "$base$path" -Method $method -Headers @{ Authorization = "Bearer $tok" } -TimeoutSec 10
    return @{ status = $resp.StatusCode; body = $resp.Content }
  } catch {
    $code = $null
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    $body = $null
    if ($_.ErrorDetails) { $body = $_.ErrorDetails.Message }
    return @{ status = $code; body = $body }
  }
}

# 1) unauthenticated 401 check
$pub = Invoke-WebRequest -Uri "$base/api/core/menus" -Method Get -TimeoutSec 8 -SkipHttpErrorCheck
"anon menus status=$($pub.StatusCode)"

$admin = Login 'admin' 'admin123'
"admin user=$($admin.user.username) role=$($admin.user.role)"
$tok = $admin.accessToken
$menus = Call $tok 'GET' '/api/core/menus'
"admin menus status=$($menus.status)"
$menus.body | Set-Content "$ev\menus-admin.json" -Encoding UTF8
$users = Call $tok 'GET' '/api/core/users'
"admin users status=$($users.status)"
$users.body | Set-Content "$ev\users-admin.json" -Encoding UTF8
$me = Call $tok 'GET' '/api/auth/me'
"admin /auth/me status=$($me.status)"
$me.body | Set-Content "$ev\me-admin.json" -Encoding UTF8

$mgr = Login 'sprint10_manager' 'admin123'
"manager user=$($mgr.user.username) role=$($mgr.user.role)"
$mtok = $mgr.accessToken
$mmenus = Call $mtok 'GET' '/api/core/menus'
"manager menus status=$($mmenus.status)"
$mmenus.body | Set-Content "$ev\menus-manager.json" -Encoding UTF8
$musers = Call $mtok 'GET' '/api/core/users'
"manager users status=$($musers.status)"
$musers.body | Set-Content "$ev\users-manager.json" -Encoding UTF8

# wrong password failure branch
try {
  $bad = Login 'admin' 'wrong-pass-xyz'
  "login bad-password: code=$($bad.code)"
} catch {
  $code = $null; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
  "login bad-password status=$code msg=$($_.Exception.Message)"
}

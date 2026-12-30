$ErrorActionPreference = 'Continue'
$base = 'http://127.0.0.1:15843'
$ev = 'F:\hse-sprint13-fix01\evidence\wp-e-pc\net'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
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

$results = [ordered]@{}

# 1) anonymous 401
try {
  $pub = Invoke-WebRequest -Uri "$base/api/core/menus" -Method Get -TimeoutSec 8 -SkipHttpErrorCheck
  $results.anonMenus = $pub.StatusCode
  "anon menus status=$($pub.StatusCode)"
} catch {
  $code = $null; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
  $results.anonMenus = $code; "anon menus status=$code"
}

# wrong password 401
try {
  $bad = Login 'admin' 'wrong-pass-xyz'
  $results.loginBad = "code=$($bad.code)"
  "login bad-password: code=$($bad.code)"
} catch {
  $code = $null; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
  $results.loginBad = $code; "login bad-password status=$code"
}

$admin = Login 'admin' 'admin123'
$results.adminUser = $admin.user.username; $results.adminRole = $admin.user.role
"admin user=$($admin.user.username) role=$($admin.user.role)"
$tok = $admin.accessToken
$menus = Call $tok 'GET' '/api/core/menus'
$results.adminMenus = $menus.status; $menus.body | Set-Content "$ev\menus-admin.json" -Encoding UTF8
$users = Call $tok 'GET' '/api/core/users'
$results.adminUsers = $users.status; $users.body | Set-Content "$ev\users-admin.json" -Encoding UTF8
$me = Call $tok 'GET' '/api/auth/current-user'
$results.adminMe = $me.status; $me.body | Set-Content "$ev\me-admin.json" -Encoding UTF8
"admin menus=$($menus.status) users=$($users.status) me=$($me.status)"

$mgr = Login 'sprint10_manager' 'admin123'
$results.managerUser = $mgr.user.username; $results.managerRole = $mgr.user.role
"manager user=$($mgr.user.username) role=$($mgr.user.role)"
$mtok = $mgr.accessToken
$mmenus = Call $mtok 'GET' '/api/core/menus'
$results.managerMenus = $mmenus.status; $mmenus.body | Set-Content "$ev\menus-manager.json" -Encoding UTF8
$musers = Call $mtok 'GET' '/api/core/users'
$results.managerUsers = $musers.status; $musers.body | Set-Content "$ev\users-manager.json" -Encoding UTF8
"manager menus=$($mmenus.status) users=$($musers.status)"

# business lists as admin
$haz = Call $tok 'GET' '/api/hazards'
$results.adminHazards = $haz.status; $haz.body | Set-Content "$ev\hazards-list-admin.json" -Encoding UTF8
$viol = Call $tok 'GET' '/api/violations'
$results.adminViolations = $viol.status; $viol.body | Set-Content "$ev\violations-list-admin.json" -Encoding UTF8
$acc = Call $tok 'GET' '/api/accidents'
$results.adminAccidents = $acc.status; $acc.body | Set-Content "$ev\accidents-list-admin.json" -Encoding UTF8
"admin hazards=$($haz.status) violations=$($viol.status) accidents=$($acc.status)"

$results | ConvertTo-Json -Depth 5 | Set-Content "$ev\probe-api-summary.json" -Encoding UTF8

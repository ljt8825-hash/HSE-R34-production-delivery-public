. "$PSScriptRoot\e2e-helpers.ps1"
$accounts = 'wpd12_admin','wpd12_manager','wpd12_inspector','wpd12_orgA_admin','wpd12_orgA_emp','wpd12_orgB_admin','wpd12_orgB_emp','wpd12_nobind','wpd12_nobind_wx'
$tokens = [ordered]@{}
foreach ($u in $accounts) {
  $r = Login -Username $u
  $tokens[$u] = [pscustomobject]@{ httpStatus = $r.httpStatus; role = $r.role; hasToken = [bool]$r.token; token = $r.token }
  Save-Json $r.body "login-$u.json"
  Write-Host "$u -> $($r.httpStatus) role=$($r.role) token=$([bool]$r.token)"
}
$tokens | ConvertTo-Json -Depth 10 | Out-File -Encoding utf8 (Join-Path $Ev 'tokens.json')

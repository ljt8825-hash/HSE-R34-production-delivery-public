. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }
$roles = 'wpd12_admin','wpd12_manager','wpd12_inspector','wpd12_orgA_admin','wpd12_orgA_emp','wpd12_orgB_admin','wpd12_orgB_emp','wpd12_nobind','wpd12_nobind_wx'
foreach ($u in $roles) {
  $r = Invoke-Api -Method GET -Path '/api/core/menus' -Token (T $u) -Label "menus-$u"
  Save-Json $r.body "matrix-$u-core-menus.json"
  Write-Host "menus $u HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"
}

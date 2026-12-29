. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }
$roles = 'wpd12_inspector','wpd12_orgA_emp','wpd12_orgB_emp','wpd12_admin','wpd12_manager'
foreach ($u in $roles) {
  $r = Invoke-Api -Method GET -Path '/api/site-mgmt/grid-records' -Token (T $u) -Label "grid-$u"
  Save-Json $r.body "matrix-$u-grid-records.json"
  $ids = ($r.body.data.list | ForEach-Object { $_.id }) -join ','
  Write-Host "grid-records $u HTTP=$($r.httpStatus) total=$($r.body.data.total) ids=$ids"
}

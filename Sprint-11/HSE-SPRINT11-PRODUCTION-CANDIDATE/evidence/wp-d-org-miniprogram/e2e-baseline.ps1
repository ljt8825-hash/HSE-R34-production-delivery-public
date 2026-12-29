. "$PSScriptRoot\e2e-helpers.ps1"
$tok = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)
$accounts = 'wpd11_admin','wpd11_manager','wpd11_inspector','wpd11_orgA','wpd11_orgB','wpd11_nobind'
foreach ($u in $accounts) {
  $t = $tok.$u.token
  $r = Invoke-Api -Method GET -Path '/api/hazards?page=1&pageSize=50' -Token $t -Label "list:$u"
  Save-Json $r.body "list-baseline-$u.json"
  $total = $r.body.data.total
  $ids = ($r.body.data.list | ForEach-Object { $_.id }) -join ','
  Write-Host "$u http=$($r.httpStatus) total=$total ids=[$ids]"
}

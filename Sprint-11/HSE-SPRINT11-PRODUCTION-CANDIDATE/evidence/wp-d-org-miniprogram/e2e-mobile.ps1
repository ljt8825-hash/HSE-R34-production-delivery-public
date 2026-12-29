. "$PSScriptRoot\e2e-helpers.ps1"
$tok = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)

# Bound accounts: orgA, orgB, inspector (active wechat binding + employee_id)
foreach ($u in 'wpd11_orgA','wpd11_orgB','wpd11_inspector') {
  $r = Invoke-Api -Method GET -Path '/api/mobile/v1/hazard/todos' -Token $tok.$u.token -Label "todos:$u"
  Save-Json $r.body "mobile-todos-$u.json"
  $total = $r.body.data.total
  $ids = if ($r.body.data.items) { ($r.body.data.items | ForEach-Object { $_.id }) -join ',' } else { '' }
  Write-Host "$u todos http=$($r.httpStatus) code=$($r.body.code) total=$total ids=[$ids]"
}

# Unbound employee (users.employee_id NULL) -> 403 EMPLOYEE_NOT_BOUND
$nb = Invoke-Api -Method GET -Path '/api/mobile/v1/hazard/todos' -Token $tok.wpd11_nobind.token -Label 'todos:nobind'
Save-Json $nb.body 'mobile-todos-nobind.json'
Write-Host "nobind todos http=$($nb.httpStatus) code=$($nb.body.code) errorCode=$($nb.body.errorCode) msg=$($nb.body.message)"

# Profile /me snapshot for bound orgA
$me = Invoke-Api -Method GET -Path '/api/mobile/v1/me' -Token $tok.wpd11_orgA.token -Label 'me:orgA'
Save-Json $me.body 'mobile-me-orgA.json'
Write-Host "orgA me http=$($me.httpStatus) code=$($me.body.code)"

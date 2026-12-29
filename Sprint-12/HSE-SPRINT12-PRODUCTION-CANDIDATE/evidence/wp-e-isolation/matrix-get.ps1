. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
$accounts = 'wpd12_admin','wpd12_manager','wpd12_inspector','wpd12_orgA_admin','wpd12_orgA_emp','wpd12_orgB_admin','wpd12_orgB_emp','wpd12_nobind','wpd12_nobind_wx'

# GET endpoints: slug -> path
$getEndpoints = [ordered]@{
  'hazards-list'   = '/api/hazards'
  'hazards-stats'  = '/api/hazards/stats'
  'hazard-detail-A'= '/api/hazards/2'
  'hazard-detail-B'= '/api/hazards/3'
  'accidents'      = '/api/accidents'
  'violations'     = '/api/violations'
  'mobile-todos'   = '/api/mobile/v1/hazard/todos'
  'grid-records'   = '/api/site-mgmt/grid-records'
  'core-users'     = '/api/core/users'
  'core-menus'     = '/api/core/menus'
}

$summary = [ordered]@{}
foreach ($u in $accounts) {
  $tok = $tokens.$u.token
  $summary[$u] = [ordered]@{}
  foreach ($slug in $getEndpoints.Keys) {
    $path = $getEndpoints[$slug]
    $r = Invoke-Api -Method GET -Path $path -Token $tok -Label "$u $slug"
    Save-Json $r.body "matrix-$u-$slug.json"
    $code = if ($r.body) { $r.body.code } else { $null }
    $msg  = if ($r.body) { $r.body.message } else { $null }
    $summary[$u][$slug] = [pscustomobject]@{ http = $r.httpStatus; code = $code; message = $msg }
    Write-Host ("{0,-18} {0,-16} HTTP={1,-12} code={2} msg={3}" -f $u, $slug, $r.httpStatus, $code, $msg)
  }
}
$summary | ConvertTo-Json -Depth 10 | Out-File -Encoding utf8 (Join-Path $Ev 'matrix-get-summary.json')

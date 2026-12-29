# Patrol detail cross-org + own-grid detail dual check (mobile /patrol/records + PC /grid-records/:id)
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')
$t = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)
$res = @()
# mobile patrol detail: record1=grid3/emp17(orgA), record2=grid4/emp19(orgB)
$cases = @(
  @{ actor='wpd13_orgA_emp'; id=1; expect='own' },
  @{ actor='wpd13_orgA_emp'; id=2; expect='cross' },
  @{ actor='wpd13_orgB_emp'; id=1; expect='cross' },
  @{ actor='wpd13_orgB_emp'; id=2; expect='own' },
  @{ actor='wpd13_admin';    id=1; expect='priv' },
  @{ actor='wpd13_admin';     id=2; expect='priv' }
)
foreach ($c in $cases) {
  $r = Invoke-Api -Method GET -Path "/api/mobile/v1/patrol/records?id=$($c.id)" -Token $t.($c.actor).token -Label "mobile-patrol-$($c.actor)-d$($c.id)-$($c.expect)"
  $res += $r
  "{0,-34} HTTP={1} code={2}" -f $r.label, $r.httpStatus, ($r.body.errorCode)
}
# PC grid-records detail
foreach ($c in @(
  @{ actor='wpd13_orgA_admin'; id=1 },
  @{ actor='wpd13_orgA_admin'; id=2 },
  @{ actor='wpd13_orgB_admin'; id=1 },
  @{ actor='wpd13_orgB_admin'; id=2 }
)) {
  $r = Invoke-Api -Method GET -Path "/api/site-mgmt/grid-records/$($c.id)" -Token $t.($c.actor).token -Label "pc-grid-$($c.actor)-d$($c.id)"
  $res += $r
  "{0,-34} HTTP={1} code={2}" -f $r.label, $r.httpStatus, ($r.body.errorCode)
}
Save-Json $res 'matrix-patrol-detail.json'

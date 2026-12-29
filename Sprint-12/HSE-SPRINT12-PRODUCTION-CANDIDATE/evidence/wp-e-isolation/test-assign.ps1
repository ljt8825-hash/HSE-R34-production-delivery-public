. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }

# record 2 = orgA(dept 20), record 3 = orgB(dept 21); EMP07=orgA employee_id 7, EMP09=orgB employee_id 9
$cases = @(
  @{ who='wpd12_orgA_emp';  rec=3; assignee=9; label='assign-orgAemp->orgB-record3' },
  @{ who='wpd12_orgA_admin';rec=3; assignee=9; label='assign-orgAadmin->orgB-record3' },
  @{ who='wpd12_orgB_emp';  rec=3; assignee=9; label='assign-orgBemp->own-record3' },
  @{ who='wpd12_admin';     rec=2; assignee=7; label='assign-admin->orgA-record2' },
  @{ who='wpd12_admin';     rec=3; assignee=9; label='assign-admin->orgB-record3' },
  @{ who='wpd12_manager';   rec=3; assignee=9; label='assign-manager->orgB-record3' }
)

foreach ($c in $cases) {
  $body = @{ record_id = $c.rec; assignee_id = $c.assignee; note = "WPD12 assign case $($c.label)" }
  $r = Invoke-Api -Method POST -Path '/api/mobile/v1/hazard/assign' -Token (T $c.who) -Body $body -Label $c.label
  Save-Json $r.body "assign-$($c.label).json"
  Write-Host "$($c.label) HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"
}

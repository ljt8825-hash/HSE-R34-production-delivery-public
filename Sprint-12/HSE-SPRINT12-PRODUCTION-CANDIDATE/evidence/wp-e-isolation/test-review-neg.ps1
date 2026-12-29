. "$PSScriptRoot\e2e-helpers.ps1"
$tokens = Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json
function T($u) { $tokens.$u.token }

$neg = @(
  @{ who='wpd12_orgA_emp';  rec=3; path='/api/mobile/v1/hazard/review'; label='review-orgAemp->orgB-record3' },
  @{ who='wpd12_orgB_emp';  rec=2; path='/api/mobile/v1/hazard/review'; label='review-orgBemp->orgA-record2' },
  @{ who='wpd12_orgA_admin';rec=3; path='/api/mobile/v1/hazard/review'; label='review-orgAadmin->orgB-record3' },
  @{ who='wpd12_orgA_emp';  rec=3; path='/api/hazards/3/review';         label='review-pc-orgAemp->orgB-record3' },
  @{ who='wpd12_orgB_emp';  rec=3; path='/api/hazards/3/review';         label='review-pc-orgBemp->own-record3' }
)
foreach ($c in $neg) {
  $body = @{ record_id = $c.rec; action = 'pass'; note = "WPD12 neg $($c.label)" }
  $method = if ($c.path -like '/api/hazards/*') { 'PUT' } else { 'POST' }
  $r = Invoke-Api -Method $method -Path $c.path -Token (T $c.who) -Body $body -Label $c.label
  Save-Json $r.body "review-$($c.label).json"
  Write-Host "$($c.label) HTTP=$($r.httpStatus) code=$($r.body.code) msg=$($r.body.message)"
}

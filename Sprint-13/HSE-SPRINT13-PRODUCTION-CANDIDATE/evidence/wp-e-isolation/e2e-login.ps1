# Login all wpd13 seed accounts, persist tokens.json (HTTP status + role + token)
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')

$accounts = @(
  'wpd13_admin','wpd13_manager','wpd13_inspector','wpd13_orgA_admin','wpd13_orgA_emp',
  'wpd13_orgB_admin','wpd13_orgB_emp','wpd13_nobind','wpd13_noorg','wpd13_resigned','wpd13_disabled'
)

$tokens = [ordered]@{}
foreach ($a in $accounts) {
  $r = Login -Username $a
  $tokens[$a] = [ordered]@{ httpStatus = $r.httpStatus; role = $r.role; userId = $r.userId; token = $r.token; body = $r.body }
  Write-Host ("{0,-20} HTTP={1} role={2} token={3}" -f $a, $r.httpStatus, $r.role, [bool]$r.token)
}
Save-Json $tokens 'tokens.json'
Write-Host "Saved tokens.json"

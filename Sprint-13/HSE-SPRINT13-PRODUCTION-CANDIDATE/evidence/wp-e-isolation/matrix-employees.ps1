# Employee list isolation matrix (correct endpoint /api/hse/employee/employees)
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')
$tokens = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)
$accounts = @('wpd13_admin','wpd13_manager','wpd13_inspector','wpd13_orgA_admin','wpd13_orgA_emp','wpd13_orgB_admin','wpd13_orgB_emp','wpd13_nobind','wpd13_noorg','wpd13_resigned')
foreach ($a in $accounts) {
  $r = Invoke-Api -Method GET -Path '/api/hse/employee/employees?page=1&pageSize=100' -Token $tokens.$a.token -Label "emp-$a"
  Save-Json $r ("matrix-$a-employees.json")
  $total = $null; $ids = @()
  if ($r.body -and $r.body.data) {
    if ($r.body.data.PSObject.Properties.Name -contains 'total') { $total = $r.body.data.total }
    $list = $null
    foreach ($p in 'items','records','list','rows','data') { if ($r.body.data.PSObject.Properties.Name -contains $p -and $r.body.data.$p -is [array]) { $list=$r.body.data.$p; break } }
    if ($null -eq $list -and $r.body.data -is [array]) { $list = $r.body.data }
    if ($list) { foreach ($it in $list) { $v=$null; foreach($x in 'id','employeeId'){ if($it.PSObject.Properties.Name -contains $x -and $null -ne $it.$x){$v=$it.$x;break} }; if($null -ne $v){$ids+=[string]$v} } }
  }
  Write-Host ("{0,-20} HTTP={1} code={2} total={3} ids={4}" -f $a, $r.httpStatus, ($r.body.code), $total, ($ids -join ','))
}

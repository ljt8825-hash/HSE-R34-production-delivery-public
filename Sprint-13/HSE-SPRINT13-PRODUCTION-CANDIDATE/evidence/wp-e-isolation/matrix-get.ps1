# GET isolation matrix: hazards / accidents / violations / employees / grid-records / mobile todos
. (Join-Path $PSScriptRoot 'e2e-helpers.ps1')

$tokens = (Get-Content (Join-Path $Ev 'tokens.json') -Raw | ConvertFrom-Json)

$accounts = @(
  'wpd13_admin','wpd13_manager','wpd13_inspector','wpd13_orgA_admin','wpd13_orgA_emp',
  'wpd13_orgB_admin','wpd13_orgB_emp','wpd13_nobind','wpd13_noorg','wpd13_resigned'
)

$endpoints = @(
  @{ key='hazards-list';      path='/api/hazards' },
  @{ key='hazards-stats';     path='/api/hazards/stats' },
  @{ key='hazards-A1';        path='/api/hazards/2' },
  @{ key='hazards-B1';        path='/api/hazards/4' },
  @{ key='hazards-X';         path='/api/hazards/7' },
  @{ key='accidents-list';    path='/api/accidents' },
  @{ key='accidents-A';       path='/api/accidents/2' },
  @{ key='accidents-B';       path='/api/accidents/3' },
  @{ key='violations-list';   path='/api/violations' },
  @{ key='employees-list';    path='/api/hse/employee' },
  @{ key='grid-records';      path='/api/site-mgmt/grid-records' },
  @{ key='mobile-todos';      path='/api/mobile/v1/hazard/todos' },
  @{ key='mobile-hazard-list';path='/api/mobile/v1/hazard/list' },
  @{ key='mobile-patrol';     path='/api/mobile/v1/patrol/records' }
)

$summary = [ordered]@{}
foreach ($a in $accounts) {
  $tok = $tokens.$a.token
  $summary[$a] = [ordered]@{ role = $tokens.$a.role; results = [ordered]@{} }
  foreach ($ep in $endpoints) {
    $r = Invoke-Api -Method GET -Path $ep.path -Token $tok -Label "$a-$($ep.key)"
    Save-Json $r ("matrix-$a-$($ep.key).json")
    $body = $r.body
    $code = $null; $total = $null; $ids = @()
    if ($body -ne $null) {
      if ($body.PSObject.Properties.Name -contains 'code') { $code = $body.code }
      $data = $body.data
      if ($null -ne $data) {
        if ($data.PSObject.Properties.Name -contains 'total') { $total = $data.total }
        elseif ($data.PSObject.Properties.Name -contains 'totalCount') { $total = $data.totalCount }
        $list = $null
        foreach ($prop in 'items','records','list','rows','data') {
          if ($data.PSObject.Properties.Name -contains $prop -and $data.$prop -is [array]) { $list = $data.$prop; break }
        }
        if ($null -eq $list -and $data -is [array]) { $list = $data }
        if ($list) { foreach ($it in $list) { $idv = $null; foreach($p in 'id','recordId','hazardId'){ if($it.PSObject.Properties.Name -contains $p -and $null -ne $it.$p){$idv=$it.$p;break} }; if($null -ne $idv){$ids += [string]$idv} } }
      }
    }
    $summary[$a].results[$ep.key] = [ordered]@{ httpStatus = $r.httpStatus; code = $code; total = $total; ids = ($ids -join ',') }
    Write-Host ("{0,-20} {1,-20} HTTP={2} code={3} total={4} ids={5}" -f $a, $ep.key, $r.httpStatus, $code, $total, ($ids -join ','))
  }
}
Save-Json $summary 'matrix-get-summary.json'
Write-Host 'Saved matrix-get-summary.json'

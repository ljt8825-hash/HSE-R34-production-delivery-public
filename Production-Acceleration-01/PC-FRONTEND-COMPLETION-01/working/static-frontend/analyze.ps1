# HSE-PC-FRONTEND-COMPLETION-01 static frontend analysis (read-only)
$ErrorActionPreference = 'Stop'
$invPath = 'F:\HSE-PC-FRONTEND-COMPLETION-01\evidence\pc-inventory.json'
$outDir  = 'F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-frontend'
$inv = Get-Content -LiteralPath $invPath -Raw | ConvertFrom-Json

$srcRoot = 'F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03\安全看板vben\apps\web-naive\src'

$placeholderPatterns = @('敬请期待','开发中','占位符','未启用','待接入','待开发','待业务确认','暂未接入','待排期','敬请等待','暂无接口','待后续补充','未上线')
$mockPatterns        = @('Mock','mock','模拟数据','假数据','演示数据','mockjs')
$todoPatterns        = @('TODO','FIXME','XXX','HACK','临时写死','待完善')

function Get-RelativeFile($abs) {
  if (-not $abs) { return $null }
  $p = $abs -replace '/','\'
  $idx = $p.IndexOf('\src\')
  if ($idx -ge 0) { return $p.Substring($idx+1) }
  return $p
}

function Parse-ApiImports($lines) {
  $raw = ($lines -join "`n")
  $files = New-Object System.Collections.Generic.List[string]
  $names = New-Object 'System.Collections.Generic.HashSet[string]'
  $importLines = New-Object System.Collections.Generic.List[int]
  $rx = [regex]"import\s*\{([^}]*)\}\s*from\s+'#/api/([^']+)'"
  foreach ($m in $rx.Matches($raw)) {
    $files.Add($m.Groups[2].Value) | Out-Null
    $body = $m.Groups[1].Value
    foreach ($n in ($body -split ',')) {
      $t = $n.Trim()
      if (-not $t) { continue }
      if ($t -match '^type\s+(\S+)') { $t = $Matches[1] }
      $t = ($t -split '\s+as\s+')[0].Trim()
      if ($t) { [void]$names.Add($t) }
    }
  }
  # also default/namespace imports: import xxx from '#/api/...'
  $rx2 = [regex]"import\s+(\w+)\s+from\s+'#/api/([^']+)'"
  foreach ($m in $rx2.Matches($raw)) { $files.Add($m.Groups[2].Value) | Out-Null; [void]$names.Add($m.Groups[1].Value) }
  # bare '#/api' barrel import
  $rx3 = [regex]"import\s*\{([^}]*)\}\s*from\s+'#/api'"
  foreach ($m in $rx3.Matches($raw)) {
    $files.Add('index') | Out-Null
    foreach ($n in ($m.Groups[1].Value -split ',')) { $t=$n.Trim(); if($t){ if($t -match '^type\s+(\S+)'){$t=$Matches[1]}; [void]$names.Add(($t -split '\s+as\s+')[0].Trim()) } }
  }
  for ($i=0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "from\s+'#/api") { $importLines.Add($i+1) }
  }
  return @{ files = ($files | Select-Object -Unique); names = $names; importLines = $importLines }
}

function Find-HandlerBody($lines, $handler) {
  if (-not $handler) { return $null }
  for ($i=0; $i -lt $lines.Count; $i++) {
    $ln = $lines[$i]
    # const x = async (...) => / const x = (...) => / function x(
    if ($ln -match ("const\s+" + [regex]::Escape($handler) + "\s*=") -or
        $ln -match ("function\s+" + [regex]::Escape($handler) + "\s*\(")) {
      $start = $i
      $body = New-Object System.Collections.Generic.List[string]
      $body.Add($ln.Trim())
      $depth = 0
      $opened = $false
      for ($j=$i; $j -lt [Math]::Min($lines.Count, $i+60); $j++) {
        if ($j -gt $i) { $body.Add($lines[$j].Trim()) }
        foreach ($ch in $lines[$j].ToCharArray()) {
          if ($ch -eq '{' ) { $depth++; $opened=$true }
          elseif ($ch -eq '}') { $depth-- }
        }
        if ($opened -and $depth -le 0) { break }
      }
      return @{ line = $start+1; snippet = ($body -join "`n") }
    }
  }
  return $null
}

$results = New-Object System.Collections.Generic.List[object]
$bucketCounts = @{ pc=0; mobile=0; mw=0; demo=0; core=0 }

foreach ($r in $inv.routes) {
  $path = $r.fullPath
  $comp = $r.component
  $abs  = $r.componentFile
  $bucket = 'pc'
  if ($path -like '/mobile/*' -or $path -eq '/mobile') { $bucket='mobile' }
  elseif ($path -like '/mw/*' -or $path -eq '/mw') { $bucket='mw' }
  elseif ($path -like '/demos/*') { $bucket='demo' }
  elseif ($path -like '/_core/*' -or $path -like '/auth/*' -or $path -like '/profile' -or $path -like '/vben-admin/*') { $bucket='core' }
  $bucketCounts[$bucket]++

  $entry = [PSCustomObject]@{
    path = $path
    module = $r.topModule
    title = $r.title
    component = $comp
    file = (Get-RelativeFile $abs)
    bucket = $bucket
    hideInMenu = [bool]$r.hideInMenu
    ignoreAccess = [bool]$r.ignoreAccess
    viewExists = [bool]$r.viewExists
    viewLines = $r.viewLines
    apiFiles = @()
    apiImports = @()
    apiCallsCount = 0
    apiCallLines = @()
    buttons = @()
    placeholderHits = @()
    mockHits = @()
    staticDataHits = @()
    todoHits = @()
    sharedImports = @()
    indirectApi = @()
    buttonsTotal = 0
    buttonsApi = 0
    buttonsUi = 0
    buttonsUnknown = 0
    verdict = 'missing_file'
    notes = @()
  }

  if (-not $r.viewExists -or -not (Test-Path -LiteralPath $abs)) {
    $entry.verdict = 'missing_file'
    $entry.notes += '组件文件不存在'
    $results.Add($entry); continue
  }

  $lines = Get-Content -LiteralPath $abs
  $scriptLines = @()
  $inScript = $false
  foreach ($ln in $lines) {
    if ($ln -match '<script') { $inScript=$true; continue }
    if ($ln -match '</script>') { $inScript=$false; continue }
    if ($inScript) { $scriptLines += $ln }
  }

  $imp = Parse-ApiImports $lines
  $entry.apiFiles = @($imp.files)
  $entry.apiImports = @($imp.names)

  # api call sites: imported name token referenced anywhere (alias namespace X.method, config fetcher: name, name() )
  $callLines = New-Object System.Collections.Generic.List[int]
  $callCount = 0
  for ($i=0; $i -lt $lines.Count; $i++) {
    if ($imp.importLines -contains ($i+1)) { continue }
    $lineHit = $false
    foreach ($n in $imp.names) {
      if (-not $n) { continue }
      if ($lines[$i] -match ("\b" + [regex]::Escape($n) + "\b")) { $callCount++; $lineHit=$true }
    }
    if ($lineHit) { $callLines.Add($i+1) | Out-Null }
  }
  $entry.apiCallsCount = $callCount
  $entry.apiCallLines = @($callLines | Select-Object -Unique)

  # indirect wiring through local shared composables / child components
  $sharedImports = New-Object System.Collections.Generic.List[string]
  $indirectApi = New-Object System.Collections.Generic.List[string]
  $baseDir = Split-Path -LiteralPath $abs
  for ($i=0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "from\s+'(\.[^']+)'") {
      $rel = $Matches[1]
      $sharedImports.Add($rel) | Out-Null
      $cand = Join-Path $baseDir ($rel -replace '/','\')
      $resolved = $null
      if (Test-Path -LiteralPath $cand) { $resolved = $cand }
      else {
        foreach ($ext in @('.ts','.vue','.tsx','.js','.index.vue','.index.ts')) {
          $p = $cand + $ext
          if (Test-Path -LiteralPath $p) { $resolved = $p; break }
        }
      }
      if ($resolved) {
        $t = Get-Content -LiteralPath $resolved -Raw
        if ($t -match "#/api/") { $indirectApi.Add($rel) | Out-Null }
      }
    }
  }
  $entry.sharedImports = @($sharedImports | Select-Object -Unique)
  $entry.indirectApi = @($indirectApi | Select-Object -Unique)

  # regex hits with line numbers
  function Hit($patterns, $lines) {
    $hits = New-Object System.Collections.Generic.List[object]
    for ($i=0; $i -lt $lines.Count; $i++) {
      foreach ($p in $patterns) {
        if ($lines[$i] -cmatch [regex]::Escape($p)) {
          $hits.Add([PSCustomObject]@{ line=$i+1; term=$p; text=$lines[$i].Trim().Substring(0,[Math]::Min(120,$lines[$i].Trim().Length)) }) | Out-Null
          break
        }
      }
    }
    return $hits
  }
  $entry.placeholderHits = @(Hit $placeholderPatterns $lines)
  $entry.mockHits        = @(Hit $mockPatterns $lines)
  $entry.todoHits        = @(Hit $todoPatterns $lines)

  # static hardcoded arrays in script: const x = [ { ... } ]
  $staticHits = New-Object System.Collections.Generic.List[object]
  for ($i=0; $i -lt $scriptLines.Count; $i++) {
    if ($scriptLines[$i] -match 'const\s+\w+\s*=\s*\[\s*\{' -or
        $scriptLines[$i] -match '(ref|reactive)\s*(<[^>]*>)?\s*\(\s*\[' -or
        $scriptLines[$i] -match 'const\s+\w+\s*=\s*\[\s*$') {
      $staticHits.Add([PSCustomObject]@{ line=$i+1; text=$scriptLines[$i].Trim() }) | Out-Null
    }
  }
  # chart hardcoded series / data arrays
  for ($i=0; $i -lt $scriptLines.Count; $i++) {
    if ($scriptLines[$i] -match '(series|categories|xAxis|yAxis|labels)\s*:\s*\[') {
      $staticHits.Add([PSCustomObject]@{ line=$i+1; text=$scriptLines[$i].Trim() }) | Out-Null
    }
  }
  $entry.staticDataHits = @($staticHits | Select-Object -Unique line)

  # buttons classification
  $btns = New-Object System.Collections.ArrayList
  foreach ($b in $r.buttons) {
    $handlerRaw = $b.handler
    $handler = $handlerRaw
    if ($handlerRaw -match '^\s*([A-Za-z_$][\w$]*)\s*\(') { $handler = $Matches[1] }
    elseif ($handlerRaw -match '^\s*([A-Za-z_$][\w$]*)') { $handler = $Matches[1] }
    $body = Find-HandlerBody $lines $handler
    $kind = 'unknown'
    $snippet = $null
    $lineNo = $null
    if ($null -eq $body) {
      $kind = 'unknown'
      if ($handlerRaw -match '=' -or $handlerRaw -match '\.click\(' -or $handlerRaw -match 'router\.|history\.|emit\(') { $kind='ui' }
      if ([string]::IsNullOrWhiteSpace($handlerRaw)) { $kind='empty' }
      [void]$btns.Add([PSCustomObject]@{ text=$b.label; handler=$handler; handlerRaw=$handlerRaw; line=$null; kind=$kind; note='handler 未在文件内定义' })
      continue
    }
    $lineNo = $body.line
    $snippet = $body.snippet
    $hasApi = $false
    foreach ($n in $imp.names) {
      if ($n -and $snippet -match ("\b" + [regex]::Escape($n) + "\s*\(")) { $hasApi=$true }
    }
    $isEmpty = ($snippet -match '^\{|^\s*\{?\s*\}$') -or ($snippet -match 'TODO|敬请期待|开发中|占位')
    $onlyUi = $false
    if ($snippet -match 'message\.|ElMessage|\$message|console\.|router\.push|router\.replace|history\.|emit\(') { $onlyUi=$true }
    if ($hasApi) { $kind='api' }
    elseif ($isEmpty) { $kind='empty' }
    elseif ($onlyUi) { $kind='ui' }
    else { $kind='ui' }
    [void]$btns.Add([PSCustomObject]@{ text=$b.label; handler=$handler; handlerRaw=$handlerRaw; line=$lineNo; kind=$kind; snippet=$snippet })
  }
  $entry.buttons = [object[]]$btns.ToArray()
  $entry.buttonsTotal = @($btns).Count
  $entry.buttonsApi = @($btns | Where-Object { $_.kind -eq 'api' }).Count
  $entry.buttonsUi = @($btns | Where-Object { $_.kind -eq 'ui' -or $_.kind -eq 'empty' }).Count
  $entry.buttonsUnknown = @($btns | Where-Object { $_.kind -eq 'unknown' }).Count

  # verdict
  $apiBtnCount = (@($btns | Where-Object { $_.kind -eq 'api' })).Count
  if ($entry.placeholderHits.Count -gt 0 -and $entry.apiCallsCount -eq 0 -and $entry.indirectApi.Count -eq 0) {
    $entry.verdict = 'placeholder'
  } elseif ($entry.mockHits.Count -gt 0 -and $entry.apiCallsCount -eq 0) {
    $entry.verdict = 'static_demo'
  } elseif ($entry.apiCallsCount -gt 0 -or $entry.indirectApi.Count -gt 0) {
    $entry.verdict = 'wired'
  } elseif ($entry.staticDataHits.Count -gt 0) {
    $entry.verdict = 'static_demo'
  } else {
    $entry.verdict = 'ui_only'
  }
  if ($entry.indirectApi.Count -gt 0) { $entry.notes += "经共享 composable/子组件间接接线: $($entry.indirectApi -join ', ')" }

  $results.Add($entry)
}

# summary
$summary = [PSCustomObject]@{
  generatedAt = (Get-Date).ToString('s')
  baseline = $inv.baseline
  bucketCounts = $bucketCounts
  totalRoutes = $results.Count
  verdictCounts = ($results | Group-Object verdict | ForEach-Object { @{ $_.Name = $_.Count } })
}

$payload = [PSCustomObject]@{ summary=$summary; routes=$results }
$json = $payload | ConvertTo-Json -Depth 8
Set-Content -LiteralPath "$outDir\frontend-static-analysis.json" -Value $json -Encoding UTF8

Write-Output "bucket:"; $bucketCounts | Format-Table
Write-Output "verdict:"; $results | Group-Object verdict | Select-Object Name,Count | Format-Table

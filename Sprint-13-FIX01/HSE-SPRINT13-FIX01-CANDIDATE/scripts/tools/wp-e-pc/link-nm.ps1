# Mirror reuse node_modules junctions from wp-d-pc vben into fix01 wp-e-pc worktree (read-only reuse).
$ErrorActionPreference = 'Stop'
$src = 'F:\hse-sprint13\worktrees\wp-d-pc\安全看板vben'
$dst = 'F:\hse-sprint13-fix01\worktrees\wp-e-pc\安全看板vben'

$rels = @('node_modules')
foreach ($a in (Get-ChildItem (Join-Path $src 'apps') -Directory)) {
  if (Test-Path (Join-Path $a.FullName 'node_modules')) { $rels += "apps\$($a.Name)\node_modules" }
}
foreach ($p in (Get-ChildItem (Join-Path $src 'packages') -Directory)) {
  if (Test-Path (Join-Path $p.FullName 'node_modules')) { $rels += "packages\$($p.Name)\node_modules" }
}
foreach ($i in (Get-ChildItem (Join-Path $src 'internal') -Directory -ErrorAction SilentlyContinue)) {
  if (Test-Path (Join-Path $i.FullName 'node_modules')) { $rels += "internal\$($i.Name)\node_modules" }
}

foreach ($rel in $rels) {
  $srcDir = Join-Path $src $rel
  $dstDir = Join-Path $dst $rel
  $parent = Split-Path $dstDir -Parent
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
  if (Test-Path $dstDir) {
    $cur = Get-Item $dstDir -Force
    if ($cur.LinkType) { Remove-Item $dstDir -Force }
    else { throw "non-junction already exists: $dstDir" }
  }
  New-Item -ItemType Junction -Path $dstDir -Target $srcDir | Out-Null
  Write-Output "junction $rel -> $srcDir"
}

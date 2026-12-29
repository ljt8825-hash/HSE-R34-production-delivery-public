# Reuse Sprint-11 node_modules via junctions; rename partial aside instead of slow recursive delete.
$ErrorActionPreference = 'Stop'

function Resolve-VbenDir($base) {
  return (Get-ChildItem $base -Directory | Where-Object Name -like '*vben' | Select-Object -First 1).FullName
}

$s11 = Resolve-VbenDir 'F:\hse-sprint11\worktrees\wp-c-pc'
$my  = Resolve-VbenDir 'F:\hse-sprint12\worktrees\wp-d-pc'
Write-Output "s11=$s11"
Write-Output "my=$my"

$rels = @('node_modules')
foreach ($a in (Get-ChildItem "$s11\apps" -Directory)) {
  if (Test-Path "$($a.FullName)\node_modules") { $rels += "apps\$($a.Name)\node_modules" }
}
foreach ($p in (Get-ChildItem "$s11\packages" -Directory)) {
  if (Test-Path "$($p.FullName)\node_modules") { $rels += "packages\$($p.Name)\node_modules" }
}
foreach ($i in (Get-ChildItem "$s11\internal" -Directory -ErrorAction SilentlyContinue)) {
  if (Test-Path "$($i.FullName)\node_modules") { $rels += "internal\$($i.Name)\node_modules" }
}

$i = 0
foreach ($rel in $rels) {
  $src = Join-Path $s11 $rel
  $dst = Join-Path $my $rel
  $dstParent = Split-Path $dst -Parent
  if (-not (Test-Path $dstParent)) { New-Item -ItemType Directory -Force -Path $dstParent | Out-Null }
  if (Test-Path $dst) {
    $it = Get-Item $dst -Force
    if (-not $it.LinkType) {
      $trash = "$dst" + "_partial_" + $i
      Move-Item $dst $trash
      Write-Output ("moved partial aside: " + $rel + " -> " + (Split-Path $trash -Leaf))
    } else {
      Remove-Item $dst -Force
    }
  }
  New-Item -ItemType Junction -Path $dst -Target $src | Out-Null
  $chk = Get-Item $dst -Force
  Write-Output ("junction " + $rel + " -> " + $chk.LinkType)
  $i++
}

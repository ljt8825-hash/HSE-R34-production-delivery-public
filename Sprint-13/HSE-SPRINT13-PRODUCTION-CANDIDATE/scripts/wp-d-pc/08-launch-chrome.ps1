$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$profile = 'F:\hse-sprint13\tools\chrome-profile-9341'
New-Item -ItemType Directory -Force -Path $profile | Out-Null
$args = @(
  '--remote-debugging-port=9341',
  "--user-data-dir=$profile",
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--window-size=1600,1400',
  'http://127.0.0.1:5191/'
)
$p = Start-Process -FilePath $chrome -ArgumentList $args -PassThru -WindowStyle Hidden
Write-Output "chrome pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13\logs\pc-chrome.pid'
Start-Sleep -Seconds 6
try {
  $r = Invoke-RestMethod 'http://127.0.0.1:9341/json/version' -TimeoutSec 8
  Write-Output ('cdp=' + $r.Browser)
} catch { Write-Output ('cdp ERR: ' + $_.Exception.Message) }

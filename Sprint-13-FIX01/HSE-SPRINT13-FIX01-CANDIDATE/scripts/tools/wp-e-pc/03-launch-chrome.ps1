$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$profile = 'F:\hse-sprint13-fix01\tools\chrome-profile-9343'
New-Item -ItemType Directory -Force -Path $profile | Out-Null
$args = @(
  '--remote-debugging-port=9343',
  "--user-data-dir=$profile",
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--window-size=1600,1400',
  'http://127.0.0.1:5193/'
)
$p = Start-Process -FilePath $chrome -ArgumentList $args -PassThru -WindowStyle Hidden
Write-Output "chrome pid=$($p.Id)"
$p.Id | Set-Content 'F:\hse-sprint13-fix01\logs\wp-e-chrome.pid'
Start-Sleep -Seconds 6
try {
  $r = Invoke-RestMethod 'http://127.0.0.1:9343/json/version' -TimeoutSec 8
  Write-Output ('cdp=' + $r.Browser)
} catch { Write-Output ('cdp ERR: ' + $_.Exception.Message) }

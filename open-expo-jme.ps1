# Open the Expo dev server and the JME LAN test service for JarvisAI.
#
#   powershell -ExecutionPolicy Bypass -File .\open-expo-jme.ps1
#   powershell -ExecutionPolicy Bypass -File .\open-expo-jme.ps1 -Subnet 192.168.1.0/24
#   powershell -ExecutionPolicy Bypass -File .\open-expo-jme.ps1 -SkipJme
#
# - Expo runs in its own window: npx expo start --lan (port 8081).
# - JME runs through jme\scripts\start_lan_test.ps1 (LAN mode, 0.0.0.0:8777).
#   That script needs Administrator rights to create the firewall rule, so the
#   JME step opens an elevated window (Windows UAC prompt).
# - A service that is already listening on its port is left alone.

param(
    [switch]$SkipExpo,
    [switch]$SkipJme,
    [string]$Subnet = "192.168.1.0/24"
)

$ErrorActionPreference = "Stop"

$ProjectRoot = $PSScriptRoot
$JmeDir = Join-Path $ProjectRoot "jme"
$JmeScript = Join-Path $JmeDir "scripts\start_lan_test.ps1"
$ExpoPort = 8081
$JmePort = 8777

function Test-Listening {
    param([int]$Port)
    $rows = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return [bool]$rows
}

if (-not $SkipExpo) {
    if (Test-Listening -Port $ExpoPort) {
        Write-Host "[expo] port $ExpoPort is already listening, not starting another Expo server."
    } else {
        Write-Host "[expo] starting Expo dev server (LAN) in a new window..."
        Start-Process -FilePath "cmd.exe" `
            -ArgumentList "/k", "cd /d `"$ProjectRoot`" && npx expo start --lan" `
            -WorkingDirectory $ProjectRoot
    }
}

if (-not $SkipJme) {
    if (Test-Listening -Port $JmePort) {
        Write-Host "[jme] port $JmePort is already listening, not starting JME again."
    } elseif (-not (Test-Path $JmeScript)) {
        Write-Host "[jme][ERROR] missing $JmeScript" -ForegroundColor Red
        exit 1
    } else {
        Write-Host "[jme] starting JME in LAN test mode in an elevated window (approve the UAC prompt)..."
        $inner = "& { `$env:JME_LAN_TEST = '1'; & '$JmeScript' -Subnet '$Subnet' }"
        try {
            Start-Process -FilePath "powershell.exe" `
                -Verb RunAs `
                -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", "`"$inner`"" `
                -WorkingDirectory $JmeDir
        } catch {
            Write-Host "[jme][ERROR] could not open the elevated window: $($_.Exception.Message)" -ForegroundColor Red
            Write-Host "[jme] run this manually in an Administrator PowerShell:" -ForegroundColor Yellow
            Write-Host "       `$env:JME_LAN_TEST = '1'; cd '$JmeDir'; .\scripts\start_lan_test.ps1 -Subnet '$Subnet'"
            exit 1
        }
    }
}

Write-Host ""
Write-Host "Done. Expo output is in its own window; JME output is in the elevated window."
Write-Host "JME LAN URL and token page: see the JME window (it prints http://<lan-ip>:8777/api-test)."
Write-Host "Stop JME later with jme\scripts\stop_lan_test.ps1 (removes the firewall rule)."

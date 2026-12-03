# Stop the running JME service by terminating the process listening on its port.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1 [-Port 8777]
#
# -Port wins over $env:JME_PORT so a caller can name the exact listener to stop
# instead of trusting an environment variable that may describe another run.

param([int]$Port = 0)

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $ProjectRoot

# PowerShell variable names are case-insensitive, so the resolved port must not
# reuse the $Port parameter name (that would overwrite the parameter itself).
$listenPort = 8777
if ($Port -gt 0) { $listenPort = $Port }
elseif ($env:JME_PORT) { $listenPort = [int]$env:JME_PORT }

$listener = Get-NetTCPConnection -LocalPort $listenPort -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1

if (-not $listener) {
    Write-Host "[JME] No listener found on port $listenPort."
    exit 0
}

$process = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
if (-not $process) {
    Write-Host "[JME] Port $listenPort is held by a process that no longer exists."
    exit 0
}

Stop-Process -Id $process.Id
Write-Host "[JME] Stopped process $($process.Id) ($($process.ProcessName)) listening on port $listenPort."

# Starts PC-BRIDGE-01. Default: loopback only (127.0.0.1:8788).
# -AllowLan binds 0.0.0.0 and must be an explicit choice. Never expose this port to the public internet.
param(
    [int]$Port = 8788,
    [switch]$AllowLan,
    [string]$BridgeHome
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$argList = @('__main__.py', '--port', "$Port")

if ($AllowLan) {
    Write-Warning 'LAN mode: binding 0.0.0.0. Only use on a trusted network. Do not expose to the public internet.'
    $argList += '--allow-lan'
}
if ($BridgeHome) {
    $argList += @('--home', $BridgeHome)
}

Push-Location $here
try {
    & python @argList
    exit $LASTEXITCODE
} finally {
    Pop-Location
}

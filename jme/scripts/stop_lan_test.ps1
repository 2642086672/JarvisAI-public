# Stop LAN test mode: remove the temporary firewall rule and the service.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
#
# Only the rule recorded by scripts\start_lan_test.ps1 is removed. Rules with
# a similar DisplayName that were not created by this project are left alone.

param([int]$Port = 8777)

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$RuleDisplayName = "JME-LAN-TEST-$Port"
$StateFile = Join-Path $ProjectRoot "data\.jme_lan_test_rule.json"

function Write-JmeLog { param([string]$Message) Write-Host "[JME] $Message" }
function Write-JmeWarn {
    param([string]$Message)
    Write-Host "[JME][WARN] $Message" -ForegroundColor Yellow
}

# Removing a firewall rule needs administrator rights. Without them the removal
# fails, but the service must still be stopped, so warn and continue.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-JmeWarn "Administrator rights are required to remove the firewall rule."
    Write-JmeWarn "The service will still be stopped. Re-run as Administrator to remove the rule."
}

$state = $null
if (Test-Path $StateFile) {
    try { $state = Get-Content $StateFile -Raw | ConvertFrom-Json } catch { $state = $null }
}

if ($state -and -not [string]::IsNullOrWhiteSpace($state.internalName)) {
    # Remove exactly the rule created by start_lan_test.ps1, matched by its
    # internal Name. The DisplayName is checked as a second guard so a reused
    # internal name can never delete an unrelated rule.
    $rule = Get-NetFirewallRule -Name $state.internalName -ErrorAction SilentlyContinue
    if ($rule -and $rule.DisplayName -eq $state.displayName) {
        try {
            $rule | Remove-NetFirewallRule
            Write-JmeLog "Firewall rule '$($state.displayName)' removed."
        } catch {
            Write-JmeWarn "Could not remove the firewall rule: $($_.Exception.Message)"
            Write-JmeWarn "Re-run as Administrator, or remove it manually by internal Name '$($state.internalName)'."
        }
    } elseif ($rule) {
        Write-JmeWarn "Rule '$($state.internalName)' exists but its DisplayName is '$($rule.DisplayName)', not '$($state.displayName)'. Leaving it untouched."
    } else {
        Write-JmeLog "Firewall rule '$($state.displayName)' is already gone."
    }
    Remove-Item $StateFile -Force -ErrorAction SilentlyContinue
} else {
    Write-JmeWarn "No LAN test state file found. Nothing to remove automatically."
    Write-JmeWarn "If a rule named '$RuleDisplayName' exists, remove it manually after confirming it belongs to this project."
}

Set-Location $ProjectRoot
# Pass the port explicitly: relying on $env:JME_PORT would silently stop the
# wrong listener when stop_lan_test.ps1 is invoked with a different -Port than
# the one the service was started with.
& (Join-Path $PSScriptRoot "stop.ps1") -Port $Port

Write-JmeLog "LAN test mode off. Restart normally with scripts\start.ps1 (loopback only)."

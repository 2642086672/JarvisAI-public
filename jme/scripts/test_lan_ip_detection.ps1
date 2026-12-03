# Unit tests for the LAN IP detection logic in start_lan_test.ps1.
#
# The functions are parsed out of the real script and exercised here, so the
# test never creates a firewall rule, never starts the service, and never needs
# administrator rights.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\test_lan_ip_detection.ps1

param([string]$ScriptPath = "")

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ScriptPath)) {
    $ScriptPath = Join-Path $PSScriptRoot "start_lan_test.ps1"
}

$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path $ScriptPath).Path,
    [ref]$tokens,
    [ref]$errors
)
if ($errors.Count -gt 0) {
    Write-Error "Script parse failed: $($errors[0].Message)"
    exit 1
}

# Load the real function definitions into this session.
$functions = $ast.FindAll(
    { param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] },
    $true
)
foreach ($function in $functions) {
    Invoke-Expression $function.Extent.Text
}

# Script-level variable referenced by the functions.
$VirtualAliasPattern = 'vEthernet|Hyper-V|Meta|cfw-tap|Loopback|WAN Miniport|KM-TEST|Bluetooth|VirtualBox|VMware'

$script:failures = 0

function Assert-True {
    param([string]$Name, [bool]$Condition, [string]$Detail = "")
    if ($Condition) {
        Write-Host "PASS  $Name"
    } else {
        Write-Host "FAIL  $Name  $Detail"
        $script:failures += 1
    }
}

Write-Host "--- Test-UsableIPv4 ---"
Assert-True "usable: 192.168.1.123" (Test-UsableIPv4 '192.168.1.123')
Assert-True "usable: 10.0.0.1" (Test-UsableIPv4 '10.0.0.1')
Assert-True "reject: 127.0.0.1" (-not (Test-UsableIPv4 '127.0.0.1'))
Assert-True "reject: 169.254.26.86" (-not (Test-UsableIPv4 '169.254.26.86'))
Assert-True "reject: not an IP" (-not (Test-UsableIPv4 'not-an-ip'))
Assert-True "reject: empty" (-not (Test-UsableIPv4 ''))

Write-Host "--- Resolve-LanIpAddress: explicit ---"
$explicit = Resolve-LanIpAddress -ExplicitIpAddress '192.168.1.123'
Assert-True "explicit IP resolved" ($explicit.IpAddress -eq '192.168.1.123')
Assert-True "explicit IP source" ($explicit.Source -eq 'ExplicitParameter')

$threw = $false
try { Resolve-LanIpAddress -ExplicitIpAddress '127.0.0.1' | Out-Null } catch { $threw = $true }
Assert-True "explicit loopback rejected" $threw

$threw = $false
try { Resolve-LanIpAddress -ExplicitIpAddress '192.168.250.250' | Out-Null } catch { $threw = $true }
Assert-True "explicit non-local IP rejected" $threw

Write-Host "--- Get-CandidateLanAddresses: virtual exclusion ---"
$candidates = Get-CandidateLanAddresses
foreach ($candidate in $candidates) {
    Assert-True "candidate $($candidate.IPAddress) is not virtual" (
        $candidate.InterfaceAlias -notmatch $VirtualAliasPattern
    )
    Assert-True "candidate $($candidate.IPAddress) is not link-local" (
        $candidate.IPAddress -notlike '169.254.*'
    )
}

Write-Host "--- Get-ActivePrivateWlanAddress ---"
$preferred = Get-ActivePrivateWlanAddress
if ($preferred) {
    Assert-True "preferred adapter is not virtual" ($preferred.InterfaceAlias -notmatch $VirtualAliasPattern)
    Assert-True "preferred adapter is not Hyper-V" ($preferred.InterfaceAlias -notlike '*vEthernet*')
    Assert-True "preferred IP is usable" (Test-UsableIPv4 $preferred.IpAddress)
} else {
    Write-Host "SKIP  no active Private WLAN profile found on this machine"
}

Write-Host "--- Resolve-LanIpAddress: auto ---"
$auto = Resolve-LanIpAddress -ExplicitIpAddress ''
Assert-True "auto IP is usable" (Test-UsableIPv4 $auto.IpAddress)
Assert-True "auto IP is not virtual" ($auto.InterfaceAlias -notmatch $VirtualAliasPattern)
Assert-True "auto IP is not Hyper-V Default Switch" ($auto.InterfaceAlias -notlike '*vEthernet*')
Assert-True "auto IP is not Meta" ($auto.InterfaceAlias -notlike '*Meta*')
Assert-True "auto IP is not cfw-tap" ($auto.InterfaceAlias -notlike '*cfw-tap*')

Write-Host ""
if ($script:failures -gt 0) {
    Write-Host "$($script:failures) test(s) FAILED"
    exit 1
}
Write-Host "All LAN IP detection tests passed."

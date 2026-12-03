# Offline unit tests for the semantic IPv4 subnet comparison used by
# start_lan_test.ps1 to verify the firewall rule's RemoteAddress.
#
# The real functions are parsed out of start_lan_test.ps1 and exercised here, so
# these tests never create a firewall rule, never start the service, and never
# need administrator rights. They cover CIDR vs dotted-mask equivalence, prefix
# and network mismatches, aliases, ranges, multi-value filters, IPv6, and every
# illegal / non-contiguous input. Everything unsupported must fail closed.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\test_lan_subnet_comparison.ps1

param([string]$ScriptPath = "")

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ScriptPath)) {
    $ScriptPath = Join-Path $PSScriptRoot "start_lan_test.ps1"
}
$ScriptPath = (Resolve-Path $ScriptPath).Path

$script:failures = 0
function Assert-True {
    param([string]$Name, [bool]$Condition, [string]$Detail = "")
    if ($Condition) { Write-Host "PASS  $Name" }
    else { Write-Host "FAIL  $Name  $Detail"; $script:failures += 1 }
}

# --- load the real functions from the production script ------------------------
$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($ScriptPath, [ref]$tokens, [ref]$errors)
if ($errors.Count -gt 0) {
    Write-Error "start_lan_test.ps1 failed to parse: $($errors[0].Message)"
    exit 1
}
$wanted = @('Convert-IPv4SubnetToCidr', 'Test-SubnetMatches')
$functions = $ast.FindAll(
    { param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] },
    $true
)
$loaded = @()
foreach ($function in $functions) {
    if ($wanted -contains $function.Name) {
        Invoke-Expression $function.Extent.Text
        $loaded += $function.Name
    }
}
foreach ($name in $wanted) {
    Assert-True "function $name is present in start_lan_test.ps1" ($loaded -contains $name)
}

# --- canonical form -----------------------------------------------------------
Write-Host ""
Write-Host "== canonical form =="
$canonical = @(
    @('192.168.1.0/24',              '192.168.1.0/24'),
    @('192.168.1.0/255.255.255.0',   '192.168.1.0/24'),
    @('10.0.0.0/8',                  '10.0.0.0/8'),
    @('10.0.0.0/255.0.0.0',          '10.0.0.0/8'),
    @('172.16.5.4/12',               '172.16.0.0/12'),
    @('172.16.5.4/255.240.0.0',      '172.16.0.0/12'),
    @('0.0.0.0/0',                   '0.0.0.0/0'),
    @('0.0.0.0/0.0.0.0',             '0.0.0.0/0'),
    @('255.255.255.255/32',          '255.255.255.255/32'),
    @('255.255.255.255/255.255.255.255', '255.255.255.255/32')
)
foreach ($case in $canonical) {
    $got = Convert-IPv4SubnetToCidr $case[0]
    Assert-True "canonical '$($case[0])' -> '$($case[1])'" ("$got" -eq $case[1]) "got '$got'"
}

# --- fail-closed canonical cases ----------------------------------------------
Write-Host ""
Write-Host "== canonical form: unsupported input returns null (fail closed) =="
$unsupported = @(
    '::/0', '::1/128', 'fe80::/64',
    'Any', '*', 'Internet', 'LocalSubnet', 'LocalSubnet4',
    '192.168.1.0-192.168.1.255',
    '192.168.1.0', '192.168.1.0/', '/24', '192.168.1.0/24/8',
    '192.168.1.0/33', '192.168.1.0/-1', '192.168.1.0/+24', '192.168.1.0/abc',
    '192.168.1.0/255.255.255.1', '192.168.1.0/255.0.255.0', '192.168.1.0/128.0.0.1',
    '999.1.1.1/24', '192.168.1.0/ 24', '192.168.1.0/24 ', '', '   '
)
foreach ($value in $unsupported) {
    $got = Convert-IPv4SubnetToCidr $value
    Assert-True "unsupported '$value' -> null" ($null -eq $got) "got '$got'"
}
Assert-True "null input -> null" ($null -eq (Convert-IPv4SubnetToCidr $null))

# --- equivalence / mismatch through Test-SubnetMatches -------------------------
Write-Host ""
Write-Host "== Test-SubnetMatches: equivalent =="
$match = @(
    @('192.168.1.0/24', '192.168.1.0/255.255.255.0'),
    @('192.168.1.0/24', '192.168.1.0/24'),
    @('10.0.0.0/8', '10.0.0.0/255.0.0.0'),
    @('172.16.5.4/12', '172.16.5.4/255.240.0.0'),
    @('192.168.1.0/25', '192.168.1.0/255.255.255.128'),
    @('0.0.0.0/0', '0.0.0.0/0.0.0.0'),
    @('192.168.1.5/24', '192.168.1.0/24'),
    @('192.168.1.0/24', '192.168.1.255/255.255.255.0')
)
foreach ($case in $match) {
    Assert-True "match '$($case[0])' vs '$($case[1])'" (Test-SubnetMatches $case[0] $case[1])
}

Write-Host ""
Write-Host "== Test-SubnetMatches: not equivalent (fail closed) =="
$mismatch = @(
    @('192.168.1.0/24', '192.168.1.128/255.255.255.128'),
    @('192.168.1.0/24', '192.168.2.0/24'),
    @('192.168.1.0/24', '192.168.1.0/255.255.255.128'),
    @('192.168.1.0/24', '10.0.0.0/255.0.0.0'),
    @('192.168.1.0/24', 'Any'),
    @('192.168.1.0/24', 'Internet'),
    @('192.168.1.0/24', 'LocalSubnet'),
    @('192.168.1.0/24', '192.168.1.0-192.168.1.255'),
    @('192.168.1.0/24', '::/0'),
    @('192.168.1.0/24', 'fe80::/64'),
    @('192.168.1.0/24', '192.168.1.0/255.255.255.1'),
    @('192.168.1.0/24', '192.168.1.0/33'),
    @('192.168.1.0/24', ''),
    @('192.168.1.0/24', '   '),
    @('192.168.1.0/24', '192.168.1.0/24,10.0.0.0/8'),
    @('', '192.168.1.0/24'),
    @('Any', 'Any')
)
foreach ($case in $mismatch) {
    Assert-True "no match '$($case[0])' vs '$($case[1])'" (-not (Test-SubnetMatches $case[0] $case[1]))
}

# --- shape handling: array actual, multi-entry actual, non-string actual -------
Write-Host ""
Write-Host "== Test-SubnetMatches: input shapes =="
Assert-True "single-element string[] actual matches" (Test-SubnetMatches '192.168.1.0/24' @('192.168.1.0/255.255.255.0'))
Assert-True "multi-element string[] actual fails closed" (-not (Test-SubnetMatches '192.168.1.0/24' @('192.168.1.0/24', '10.0.0.0/8')))
Assert-True "empty string[] actual fails closed" (-not (Test-SubnetMatches '192.168.1.0/24' @()))
Assert-True "null actual fails closed" (-not (Test-SubnetMatches '192.168.1.0/24' $null))
Assert-True "non-string actual fails closed" (-not (Test-SubnetMatches '192.168.1.0/24' 24))
Assert-True "null expected fails closed" (-not (Test-SubnetMatches $null '192.168.1.0/24'))

Write-Host ""
if ($script:failures -gt 0) {
    Write-Host "$($script:failures) test(s) FAILED"
    exit 1
}
Write-Host "All LAN subnet comparison tests passed."

# Start JME in controlled LAN test mode for real-device (iPhone) verification.
#
#   $env:JME_LAN_TEST = "1"
#   powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1 -Subnet 192.168.1.0/24
#
# Safety:
#   * requires administrator rights; exits immediately otherwise
#   * requires JME_LAN_TEST=1 to be set explicitly
#   * firewall rule is scoped to the Private profile and (optionally) one subnet
#   * the created rule is recorded in a state file and removed by stop_lan_test.ps1
#   * the API token is never printed into a URL, QR code, or log
#   * run scripts\stop_lan_test.ps1 afterwards to remove the rule and return to
#     loopback-only binding

param(
    [string]$Subnet = "",
    [string]$IpAddress = "",
    [int]$Port = 8777,
    [string]$LogDir = "",
    [string]$StatePath = ""
)

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$RuleDisplayName = "JME-LAN-TEST-$Port"
$StateFile = Join-Path $ProjectRoot "data\.jme_lan_test_rule.json"
# -LogDir / -StatePath exist only so offline tests can redirect every file this
# script writes into a throwaway directory. Empty values keep production paths.
if (-not [string]::IsNullOrWhiteSpace($StatePath)) { $StateFile = $StatePath }
$jmeLogDir = Join-Path $ProjectRoot "data"
if (-not [string]::IsNullOrWhiteSpace($LogDir)) { $jmeLogDir = $LogDir }
$VerifyLog = Join-Path $jmeLogDir "jme-lan-test.verify.log"
$ProcLog = Join-Path $jmeLogDir "jme-lan-test.proc.log"
# PS 5.1 writes a BOM on every Add-Content -Encoding UTF8 append; use .NET
# AppendAllText with a BOM-less encoder so the log stays readable.
$jmeUtf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false

function Write-JmeLog { param([string]$Message) Write-Host "[JME] $Message" }
function Write-JmeError {
    param([string]$Message)
    Write-Host "[JME][ERROR] $Message" -ForegroundColor Red
}

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Virtual / non-routable adapter names that must never be picked for a real-device test.
$VirtualAliasPattern = 'vEthernet|Hyper-V|Meta|cfw-tap|Loopback|WAN Miniport|KM-TEST|Bluetooth|VirtualBox|VMware'

function Test-UsableIPv4 {
    param([string]$Address)
    if ([string]::IsNullOrWhiteSpace($Address)) { return $false }
    $parsed = $null
    if (-not [System.Net.IPAddress]::TryParse($Address, [ref]$parsed)) { return $false }
    if ($parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    if ($Address -like '127.*') { return $false }
    if ($Address -like '169.254.*') { return $false }
    return $true
}

function Get-CandidateLanAddresses {
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            (Test-UsableIPv4 $_.IPAddress) -and
            ($_.PrefixOrigin -ne 'WellKnown') -and
            ($_.InterfaceAlias -notmatch $VirtualAliasPattern)
        } |
        Select-Object IPAddress, InterfaceAlias, PrefixOrigin)
    return $addresses
}

function Get-ActivePrivateWlanAddress {
    $profiles = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue |
        Where-Object { $_.NetworkCategory -eq 'Private' -and $_.IPv4Connectivity -eq 'Internet' })
    if ($profiles.Count -eq 0) {
        $profiles = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue |
            Where-Object { $_.NetworkCategory -eq 'Private' })
    }
    foreach ($profile in $profiles) {
        $alias = $profile.InterfaceAlias
        if ([string]::IsNullOrWhiteSpace($alias)) { continue }
        if ($alias -match $VirtualAliasPattern) { continue }
        $address = Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias $alias -ErrorAction SilentlyContinue |
            Where-Object { Test-UsableIPv4 $_.IPAddress } |
            Select-Object -First 1
        if ($address) {
            return [pscustomobject]@{
                IpAddress      = $address.IPAddress
                InterfaceAlias = $alias
                Source         = 'Get-NetConnectionProfile'
            }
        }
    }
    return $null
}

function Resolve-LanIpAddress {
    param([string]$ExplicitIpAddress)

    if (-not [string]::IsNullOrWhiteSpace($ExplicitIpAddress)) {
        if (-not (Test-UsableIPv4 $ExplicitIpAddress)) {
            throw "The provided -IpAddress '$ExplicitIpAddress' is not a usable IPv4 address."
        }
        $local = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -eq $ExplicitIpAddress }
        if (-not $local) {
            throw "The provided -IpAddress '$ExplicitIpAddress' is not assigned to any local interface."
        }
        return [pscustomobject]@{
            IpAddress      = $ExplicitIpAddress
            InterfaceAlias = $local.InterfaceAlias
            Source         = 'ExplicitParameter'
        }
    }

    $preferred = Get-ActivePrivateWlanAddress
    if ($preferred) { return $preferred }

    $candidates = Get-CandidateLanAddresses
    if ($candidates.Count -eq 0) {
        throw "No usable LAN IPv4 address was found. Re-run with -IpAddress <address>."
    }
    if ($candidates.Count -gt 1) {
        Write-JmeError "Multiple candidate LAN addresses found; refusing to guess."
        foreach ($candidate in $candidates) {
            Write-Host ("  - {0} ({1})" -f $candidate.IPAddress, $candidate.InterfaceAlias)
        }
        throw "Re-run with -IpAddress <address> to select one explicitly."
    }
    return [pscustomobject]@{
        IpAddress      = $candidates[0].IPAddress
        InterfaceAlias = $candidates[0].InterfaceAlias
        Source         = 'UniqueCandidate'
    }
}

function Read-LanTestState {
    if (-not (Test-Path $StateFile)) { return $null }
    try { return Get-Content $StateFile -Raw | ConvertFrom-Json } catch { return $null }
}

function Clear-LanTestState {
    if (Test-Path $StateFile) {
        Remove-Item $StateFile -Force -ErrorAction SilentlyContinue
    }
}

# Remove exactly the rule this project created, identified by its internal Name.
# Rules with a similar DisplayName but a different internal Name are untouched.
function Remove-ThisProjectRule {
    param([string]$InternalName, [string]$DisplayName)
    if ([string]::IsNullOrWhiteSpace($InternalName)) { return }
    $rule = Get-NetFirewallRule -Name $InternalName -ErrorAction SilentlyContinue
    if ($rule -and $rule.DisplayName -eq $DisplayName) {
        $rule | Remove-NetFirewallRule -ErrorAction SilentlyContinue
    }
}

function Convert-IPv4SubnetToCidr {
    <#
        Normalize an IPv4 subnet written as either "a.b.c.d/24" (CIDR) or
        "a.b.c.d/255.255.255.0" (dotted mask) to "network/prefix".

        Returns $null for anything that is not a single, contiguous IPv4 subnet:
        non-IPv4 input, aliases, ranges, multi-value input, bad octets, or a
        non-contiguous mask. Callers treat $null as a mismatch, so an
        unverifiable scope fails closed instead of widening the firewall rule.
    #>
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return $null }
    if ($Value -isnot [string]) { return $null }

    # Exactly one "address/token" token. Anything with extra separators, a
    # range, or an alias keyword is not a single verifiable IPv4 subnet.
    if ($Value -notmatch '^[^/,\s]+/[^/,\s]+$') { return $null }

    $parts = $Value.Split('/')
    if ($parts.Count -ne 2) { return $null }

    $ip = $null
    if (-not [System.Net.IPAddress]::TryParse($parts[0].Trim(), [ref]$ip)) { return $null }
    if ($ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { return $null }
    $ipBytes = @($ip.GetAddressBytes())
    if ($ipBytes.Count -ne 4) { return $null }

    # Mask octet indexed by its number of leading one-bits (0..8). A table is
    # used instead of bit shifts: on Windows PowerShell 5.1 `255 -shl n` is an
    # Int32 and silently exceeds [byte]::MaxValue for n >= 1.
    $maskOctet = @(0, 128, 192, 224, 240, 248, 252, 254, 255)
    $prefixByOctet = @{ 0 = 0; 128 = 1; 192 = 2; 224 = 3; 240 = 4; 248 = 5; 252 = 6; 254 = 7; 255 = 8 }

    $maskToken = $parts[1].Trim()
    $prefix = -1
    $maskBytes = @(0, 0, 0, 0)

    if ($maskToken -match '^\d{1,2}$') {
        $prefix = [int]$maskToken
        if ($prefix -lt 0 -or $prefix -gt 32) { return $null }
        for ($i = 0; $i -lt 4; $i++) {
            $bitsInOctet = $prefix - ($i * 8)
            if ($bitsInOctet -lt 0) { $bitsInOctet = 0 }
            if ($bitsInOctet -gt 8) { $bitsInOctet = 8 }
            $maskBytes[$i] = $maskOctet[$bitsInOctet]
        }
    } else {
        $maskIp = $null
        if (-not [System.Net.IPAddress]::TryParse($maskToken, [ref]$maskIp)) { return $null }
        if ($maskIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { return $null }
        $parsedMask = @($maskIp.GetAddressBytes())
        if ($parsedMask.Count -ne 4) { return $null }

        # A legal mask is a run of 1 bits followed by 0 bits. Reject any other
        # octet pattern: it does not describe one contiguous subnet.
        $prefix = 0
        $seenZero = $false
        for ($i = 0; $i -lt 4; $i++) {
            $octet = [int]$parsedMask[$i]
            if (-not $prefixByOctet.ContainsKey($octet)) { return $null }
            if ($seenZero -and $octet -ne 0) { return $null }
            if ($octet -ne 255) { $seenZero = $true }
            $prefix += $prefixByOctet[$octet]
            $maskBytes[$i] = [byte]$octet
        }
    }

    # Byte-wise AND keeps every operation inside 0..255; no 32-bit shift or
    # overflow path is involved.
    $networkBytes = @(
        [byte]([int]$ipBytes[0] -band [int]$maskBytes[0]),
        [byte]([int]$ipBytes[1] -band [int]$maskBytes[1]),
        [byte]([int]$ipBytes[2] -band [int]$maskBytes[2]),
        [byte]([int]$ipBytes[3] -band [int]$maskBytes[3])
    )
    return ([System.Net.IPAddress]::new($networkBytes).IPAddressToString + '/' + $prefix)
}

function Test-SubnetMatches {
    <#
        Compare the expected IPv4 subnet (CIDR or dotted mask) with the value
        read back from the firewall rule. Any ambiguity fails closed ($false):
        the caller must not accept a broader or unknown scope.
    #>
    param(
        [AllowNull()][string]$Expected,
        [AllowNull()]$Actual
    )

    if ([string]::IsNullOrWhiteSpace($Expected)) { return $false }

    # The rule must carry exactly one remote address. More than one entry means
    # the scope is not the single subnet that was requested.
    if ($null -eq $Actual) { return $false }
    $actualList = @($Actual)
    if ($actualList.Count -ne 1) { return $false }
    if ($actualList[0] -isnot [string]) { return $false }

    $expectedCidr = Convert-IPv4SubnetToCidr $Expected
    $actualCidr = Convert-IPv4SubnetToCidr $actualList[0]
    if (-not $expectedCidr -or -not $actualCidr) { return $false }

    return ($expectedCidr -eq $actualCidr)
}

# --- diagnostics: durable evidence -------------------------------------------
# PowerShell variable names are case-insensitive. $pid / $PID, $Error, $input,
# $args and $host are automatic variables, so every local below is prefixed.
function Write-JmeLogFile {
    param([string]$Path, [string]$Line)
    $entry = (Get-Date).ToString('o') + " " + $Line
    try {
        $dir = [System.IO.Path]::GetDirectoryName($Path)
        if (-not [System.IO.Directory]::Exists($dir)) {
            [System.IO.Directory]::CreateDirectory($dir) | Out-Null
        }
        [System.IO.File]::AppendAllText($Path, $entry + "`r`n", $jmeUtf8NoBom)
        return $true
    } catch {
        Write-Host "[JME][VERIFY] could not persist evidence to $Path : $($_.Exception.Message)"
        return $false
    }
}

function Write-JmeVerify { param([string]$Line) Write-JmeLogFile -Path $VerifyLog -Line $Line | Out-Null }
function Write-JmeProc   { param([string]$Line) Write-JmeLogFile -Path $ProcLog   -Line $Line | Out-Null }

function ConvertTo-SafeCommandLine {
    # Command lines are evidence but must never carry credentials.
    param([AllowNull()][string]$CommandLine)
    if ([string]::IsNullOrWhiteSpace($CommandLine)) { return '<empty>' }
    $safe = [regex]::Replace($CommandLine, '(?i)(token|api[_-]?key|secret|password|passwd|authorization|bearer)\s*[=: ]\s*[^\s"''&]+', '$1=<redacted>')
    $safe = [regex]::Replace($safe, '(?i)sk-[A-Za-z0-9_-]{12,}', '<redacted>')
    if ($safe.Length -gt 400) { $safe = $safe.Substring(0, 400) + '...<truncated>' }
    return $safe
}

function Get-JmeProcessTable {
    # One full Win32_Process snapshot: O(number of processes), ~200-400 rows.
    # This is the slowest call in the poll loop; the loop still sleeps 500ms.
    try {
        $rows = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)
        return [pscustomobject]@{ Ok = $true; Rows = @($rows); Error = $null }
    } catch {
        return [pscustomobject]@{ Ok = $false; Rows = @(); Error = $_.Exception.ToString() }
    }
}

function Get-JmeLaunchTree {
    # The real listener may be a Python child (uvicorn reload/workers), not the
    # PID Start-Process returned. Adopt only Python descendants, max 4 levels.
    param($Rows, [int]$RootPid)
    $byParent = @{}
    foreach ($row in @($Rows)) {
        $parent = 0
        try { $parent = [int]$row.ParentProcessId } catch { $parent = 0 }
        if (-not $byParent.ContainsKey($parent)) { $byParent[$parent] = @() }
        $byParent[$parent] += $row
    }
    $result = @()
    $seen = @{}
    $frontier = @($RootPid)
    $depth = 0
    while ($frontier.Count -gt 0 -and $depth -lt 4) {
        $next = @()
        foreach ($candidate in $frontier) {
            $key = [int]$candidate
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true
            $result += $key
            foreach ($child in @($byParent[$key])) {
                if ($null -eq $child) { continue }
                $childPid = 0
                try { $childPid = [int]$child.ProcessId } catch { $childPid = 0 }
                if ($childPid -gt 0 -and "$($child.Name)" -match '^python' -and -not $seen.ContainsKey($childPid)) {
                    $next += $childPid
                }
            }
        }
        $frontier = @($next)
        $depth++
    }
    return @($result)
}

function Get-JmeListenerSnapshot {
    param([int]$ListenPort)
    # No -State filter: every row on this port is evidence. Errors are captured,
    # persisted and classified as CimQueryError, never silently discarded.
    $rows = @()
    $ok = $true
    $failure = $null
    try {
        # -ErrorAction Stop: a CIM failure becomes a terminating error that is
        # caught, persisted in full and classified as CimQueryError. Nothing is
        # swallowed, and no failure is declared without recording the exception.
        $rows = @(Get-NetTCPConnection -LocalPort $ListenPort -ErrorAction Stop)
    } catch {
        $ok = $false
        $failure = $_.Exception.ToString()
    }
    $errs = @()
    if ($failure) { $errs += "TERMINATING: $failure" }
    return [pscustomobject]@{ Ok = $ok; Rows = @($rows); Errors = @($errs); Failure = $failure }
}

function Get-JmeVerdict {
    # Success requires ALL of: launch process alive, State=Listen, LocalPort
    # matches, OwningProcess in this launch's Python tree, non-loopback address.
    param($ServiceProcess, $Table, $Snapshot, $ServicePids, [int]$ListenPort)
    $launchAlive = $true
    try { if ($ServiceProcess.HasExited) { $launchAlive = $false } } catch { $launchAlive = $false }
    if (-not $launchAlive) {
        return [pscustomobject]@{ Kind = 'ProcessExited'; Reason = "Start-Process PID $($ServiceProcess.Id) exited before verification"; Listener = $null; ListenerPid = 0 }
    }
    if ($Table.Ok) {
        $launchRows = @($Table.Rows | Where-Object { [int]$_.ProcessId -eq [int]$ServiceProcess.Id } | Select-Object -First 1)
        if ($launchRows.Count -eq 0) {
            return [pscustomobject]@{ Kind = 'ProcessExited'; Reason = "launch PID $($ServiceProcess.Id) missing from Win32_Process"; Listener = $null; ListenerPid = 0 }
        }
    }
    if (-not $Snapshot.Ok -or @($Snapshot.Errors).Count -gt 0) {
        return [pscustomobject]@{ Kind = 'CimQueryError'; Reason = "Get-NetTCPConnection error: $(@($Snapshot.Errors) -join ' | ')"; Listener = $null; ListenerPid = 0 }
    }
    $allRows = @($Snapshot.Rows)
    $listenRows = @($allRows | Where-Object {
        ([int]$_.LocalPort -eq $ListenPort) -and ("$($_.State)" -eq 'Listen')
    })
    if ($listenRows.Count -eq 0) {
        $observed = @($allRows | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)/$($_.State)/$($_.OwningProcess)" }) -join ';'
        return [pscustomobject]@{ Kind = 'NoListener'; Reason = "no row on port $ListenPort in Listen state; observed=[$observed]"; Listener = $null; ListenerPid = 0 }
    }
    $pidRows = @($listenRows | Where-Object { @($ServicePids) -contains [int]$_.OwningProcess })
    if ($pidRows.Count -eq 0) {
        $owners = @($listenRows | ForEach-Object { "$($_.OwningProcess)" }) -join ','
        $tree = @($ServicePids) -join ','
        return [pscustomobject]@{ Kind = 'PidMismatch'; Reason = "listener owner(s) [$owners] not in launch tree [$tree]"; Listener = $null; ListenerPid = 0 }
    }
    $addrRows = @($pidRows | Where-Object { $_.LocalAddress -eq '0.0.0.0' -or $_.LocalAddress -eq '::' })
    if ($addrRows.Count -eq 0) {
        $addrs = @($pidRows | ForEach-Object { "$($_.LocalAddress)" }) -join ','
        return [pscustomobject]@{ Kind = 'AddressMismatch'; Reason = "listener address(es) [$addrs] are not 0.0.0.0 or ::"; Listener = $null; ListenerPid = 0 }
    }
    $chosen = $addrRows[0]
    if ($Table.Ok) {
        $ownerRows = @($Table.Rows | Where-Object { [int]$_.ProcessId -eq [int]$chosen.OwningProcess } | Select-Object -First 1)
        if ($ownerRows.Count -gt 0 -and "$($ownerRows[0].Name)" -notmatch '^python') {
            return [pscustomobject]@{ Kind = 'PidMismatch'; Reason = "owner $($chosen.OwningProcess) is $($ownerRows[0].Name), not Python"; Listener = $null; ListenerPid = 0 }
        }
    }
    return [pscustomobject]@{ Kind = 'Ready'; Reason = "listener $($chosen.LocalAddress):$($chosen.LocalPort) owned by $($chosen.OwningProcess)"; Listener = $chosen; ListenerPid = [int]$chosen.OwningProcess }
}

function Write-JmePollEvidence {
    param([int]$Poll, $Evidence, $Verdict, $Table, $Snapshot)
    Write-JmeVerify "[POLL] n=$Poll launchPid=$($Evidence.LaunchPid) servicePids=[$(@($Evidence.ServicePids) -join ',')] tableOk=$($Table.Ok) snapshotOk=$($Snapshot.Ok) rows=$(@($Snapshot.Rows).Count) errors=$(@($Snapshot.Errors).Count)"
    if (-not $Table.Ok) { Write-JmeVerify "[CIM-ERROR] Win32_Process: $($Table.Error)" }
    foreach ($e in @($Snapshot.Errors)) { Write-JmeVerify "[CIM-ERROR] Get-NetTCPConnection: $e" }
    foreach ($row in @($Snapshot.Rows)) {
        Write-JmeVerify ("[LISTENER] local={0}:{1} owner={2} state={3}" -f $row.LocalAddress, $row.LocalPort, $row.OwningProcess, $row.State)
    }
    Write-JmeVerify "[VERDICT] kind=$($Verdict.Kind) reason=$($Verdict.Reason)"
}

function Write-JmeProcessEvidence {
    param($Evidence, $ServiceProcess, $Table)
    Write-JmeProc "[LAUNCH] Start-Process returned pid=$($Evidence.LaunchPid) at=$($Evidence.StartedAt.ToString('o')) exe=$VenvPython"
    try { Write-JmeProc "[LAUNCH-PROCESS] StartTime=$($ServiceProcess.StartTime.ToString('o')) HasExited=$($ServiceProcess.HasExited)" }
    catch { Write-JmeProc "[LAUNCH-PROCESS] StartTime unavailable: $($_.Exception.Message)" }
    if (-not $Table.Ok) { Write-JmeProc "[CIM-ERROR] Win32_Process: $($Table.Error)"; return }
    foreach ($row in @($Table.Rows)) {
        $rowPid = 0
        try { $rowPid = [int]$row.ProcessId } catch { $rowPid = 0 }
        if (@($Evidence.ServicePids) -notcontains $rowPid) { continue }
        $tag = 'CHILD'
        if ($rowPid -eq [int]$Evidence.LaunchPid) { $tag = 'PYTHON' }
        Write-JmeProc ("[{0}] pid={1} name={2} parent={3} created={4} exe={5} cmd={6}" -f $tag, $rowPid, $row.Name, $row.ParentProcessId, $row.CreationDate, $row.ExecutablePath, (ConvertTo-SafeCommandLine $row.CommandLine))
        if ($tag -eq 'PYTHON') {
            $Evidence.PythonPid = $rowPid
            $Evidence.PythonStartTime = "$($row.CreationDate)"
            $Evidence.PythonCommandLine = ConvertTo-SafeCommandLine $row.CommandLine
        }
    }
    Write-JmeProc "[TREE] launchPid=$($Evidence.LaunchPid) servicePids=[$(@($Evidence.ServicePids) -join ',')]"
}

function Write-VerificationFailure {
    # Complete evidence is persisted BEFORE cleanup deletes the rule, the state
    # file and the process. No token, API key or credential is ever logged.
    param(
        [string]$Reason,
        $Evidence,
        [string]$CreatedName = "",
        $VerifiedRule = $null,
        $VerifiedAddress = $null
    )
    $lines = @()
    $lines += "[EVIDENCE] --- post-start verification evidence (no secrets) ---"
    $lines += "[EVIDENCE] reason=$Reason"
    $lines += "[EVIDENCE] Start-Process-pid=$($Evidence.LaunchPid)"
    $lines += "[EVIDENCE] actual-python-pid=$($Evidence.PythonPid)"
    $lines += "[EVIDENCE] actual-python-start-time=$($Evidence.PythonStartTime)"
    $lines += "[EVIDENCE] actual-python-command-line=$($Evidence.PythonCommandLine)"
    $lines += "[EVIDENCE] launch-tree-pids=[$(@($Evidence.ServicePids) -join ',')]"
    $lines += "[EVIDENCE] poll-count=$($Evidence.PollCount)"
    $lines += "[EVIDENCE] port=$($Evidence.Port) subnet-input=$($Evidence.Subnet)"
    $lines += "[EVIDENCE] rule-internal-name=$CreatedName"
    if ($null -eq $VerifiedRule) {
        $lines += "[EVIDENCE] verifiedRule=<null>"
    } else {
        $lines += "[EVIDENCE] verifiedRule Name=$($VerifiedRule.Name) DisplayName=$($VerifiedRule.DisplayName) Profile=$($VerifiedRule.Profile) Direction=$($VerifiedRule.Direction) Action=$($VerifiedRule.Action) Enabled=$($VerifiedRule.Enabled)"
    }
    $lines += "[EVIDENCE] verifiedRemoteAddress=$(if ($null -eq $VerifiedAddress) { '<null>' } else { @($VerifiedAddress) -join ',' })"
    if ($null -ne $Evidence.LastVerdict) {
        $lines += "[EVIDENCE] last-verdict-kind=$($Evidence.LastVerdict.Kind)"
        $lines += "[EVIDENCE] last-verdict-reason=$($Evidence.LastVerdict.Reason)"
        $lines += "[EVIDENCE] real-listener-pid=$($Evidence.LastVerdict.ListenerPid)"
    }
    $lines += "[EVIDENCE] all-listener-rows=$(@($Evidence.ListenerRows).Count) on port $($Evidence.Port)"
    foreach ($row in @($Evidence.ListenerRows)) {
        $lines += ("[LISTENER] local={0}:{1} owner={2} state={3}" -f $row.LocalAddress, $row.LocalPort, $row.OwningProcess, $row.State)
    }
    foreach ($e in @($Evidence.CimErrors)) { $lines += "[CIM-ERROR] $e" }
    if (-not [string]::IsNullOrWhiteSpace($Evidence.ProcessTableError)) {
        $lines += "[CIM-ERROR] Win32_Process: $($Evidence.ProcessTableError)"
    }
    $lines += "[EVIDENCE] ------------------------------------------------------"
    foreach ($line in $lines) {
        Write-JmeVerify $line
        Write-Host "[JME][VERIFY] $line"
    }
    Write-JmeVerify "[EVIDENCE-FLUSHED] path=$VerifyLog"
    Write-Host "[JME][VERIFY] evidence persisted before cleanup: $VerifyLog"
}

function Test-JmeOwnedPid {
    # Hard gate before any termination: PID must be in this launch's Python
    # tree, still be Python, and be fresh (guards against PID reuse).
    param([int]$TargetPid, $Evidence)
    if ($TargetPid -le 0) { return $false }
    if (@($Evidence.ServicePids) -notcontains $TargetPid) {
        Write-JmeVerify "[KILL-CHECK] pid=$TargetPid rejected: not in this launch tree"
        return $false
    }
    $row = $null
    foreach ($candidate in @($Evidence.ProcessRows)) {
        if ($null -ne $candidate -and [int]$candidate.ProcessId -eq $TargetPid) { $row = $candidate; break }
    }
    if ($null -eq $row) {
        # CIM snapshot unavailable: fall back to Get-Process for the same checks.
        try {
            $p = Get-Process -Id $TargetPid -ErrorAction Stop
            $isPy = ("$($p.ProcessName)" -match '^python')
            $fresh = $false
            try { $fresh = ([datetime]$p.StartTime -ge $Evidence.StartedAt.AddSeconds(-5)) } catch { $fresh = $false }
            $accepted = ($isPy -and $fresh)
            Write-JmeVerify "[KILL-CHECK] pid=$TargetPid fallback name=$($p.ProcessName) fresh=$fresh accepted=$accepted"
            return $accepted
        } catch {
            Write-JmeVerify "[KILL-CHECK] pid=$TargetPid rejected: no live process row and Get-Process failed: $($_.Exception.Message)"
            return $false
        }
    }
    if ("$($row.Name)" -notmatch '^python') {
        Write-JmeVerify "[KILL-CHECK] pid=$TargetPid rejected: process name $($row.Name)"
        return $false
    }
    $created = $null
    try { $created = [datetime]$row.CreationDate } catch { $created = $null }
    if ($null -eq $created) {
        Write-JmeVerify "[KILL-CHECK] pid=$TargetPid rejected: CreationDate unreadable"
        return $false
    }
    if ($created -lt $Evidence.StartedAt.AddSeconds(-5)) {
        Write-JmeVerify "[KILL-CHECK] pid=$TargetPid rejected: created $($created.ToString('o')) predates this launch"
        return $false
    }
    Write-JmeVerify "[KILL-CHECK] pid=$TargetPid accepted: python, in launch tree, created $($created.ToString('o'))"
    return $true
}

function Stop-JmeProcessGracefully {
    # 1) CloseMainWindow (normal termination), 2) Stop-Process, 3) -Force only
    # when the process is still alive. Every step is logged.
    param([int]$TargetPid)
    $alive = $null
    try { $alive = Get-Process -Id $TargetPid -ErrorAction Stop } catch { $alive = $null }
    if ($null -eq $alive) {
        Write-JmeVerify "[CLEANUP] pid=$TargetPid already gone"
        return
    }
    $closed = $false
    try { $closed = [bool]$alive.CloseMainWindow() } catch { $closed = $false }
    Write-JmeVerify "[CLEANUP] pid=$TargetPid graceful CloseMainWindow=$closed"
    if ($closed) {
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 250
            $still = $null
            try { $still = Get-Process -Id $TargetPid -ErrorAction Stop } catch { $still = $null }
            if ($null -eq $still) { break }
        }
    }
    $still = $null
    try { $still = Get-Process -Id $TargetPid -ErrorAction Stop } catch { $still = $null }
    if ($null -eq $still) {
        Write-JmeVerify "[CLEANUP] pid=$TargetPid exited after graceful request"
        return
    }
    try {
        Write-JmeVerify "[CLEANUP] pid=$TargetPid normal Stop-Process"
        Stop-Process -Id $TargetPid -ErrorAction Stop
    } catch {
        Write-JmeVerify "[CLEANUP] pid=$TargetPid normal Stop-Process failed: $($_.Exception.Message)"
    }
    Start-Sleep -Milliseconds 300
    $remaining = $null
    try { $remaining = Get-Process -Id $TargetPid -ErrorAction Stop } catch { $remaining = $null }
    if ($null -ne $remaining) {
        Write-JmeVerify "[CLEANUP] pid=$TargetPid still alive, forcing termination"
        try { Stop-Process -Id $TargetPid -Force -ErrorAction Stop }
        catch { Write-JmeVerify "[CLEANUP] pid=$TargetPid forced Stop-Process failed: $($_.Exception.Message)" }
    }
}

function Stop-JmeServiceTree {
    param($Evidence, [string]$Reason)
    Write-JmeVerify "[CLEANUP] begin reason=$Reason"
    $targets = @()
    foreach ($candidate in @($Evidence.ServicePids)) {
        $targetPid = [int]$candidate
        if (($targets -notcontains $targetPid) -and (Test-JmeOwnedPid -TargetPid $targetPid -Evidence $Evidence)) {
            $targets += $targetPid
        }
    }
    foreach ($row in @($Evidence.ListenerRows)) {
        $owner = 0
        try { $owner = [int]$row.OwningProcess } catch { $owner = 0 }
        if (($targets -notcontains $owner) -and (@($Evidence.ServicePids) -contains $owner)) {
            if (Test-JmeOwnedPid -TargetPid $owner -Evidence $Evidence) { $targets += $owner }
        }
    }
    Write-JmeVerify "[CLEANUP] approved targets=[$($targets -join ',')]"
    # Children first, launcher last, so a reloader parent cannot respawn.
    $ordered = @($targets | Where-Object { $_ -ne [int]$Evidence.LaunchPid })
    if ($targets -contains [int]$Evidence.LaunchPid) { $ordered += [int]$Evidence.LaunchPid }
    foreach ($t in $ordered) { Stop-JmeProcessGracefully -TargetPid $t }
    return @($ordered)
}

function Invoke-FailedCleanup {
    param(
        [string]$InternalName,
        [string]$DisplayName,
        [string]$Reason = "unspecified post-start verification failure",
        $Evidence = $null,
        $VerifiedRule = $null,
        $VerifiedAddress = $null
    )
    if ($null -eq $Evidence) {
        $Evidence = @{
            LaunchPid = 0; ServicePids = @(); ProcessRows = @(); ListenerRows = @();
            CimErrors = @(); LastVerdict = $null; PollCount = 0; StartedAt = (Get-Date);
            PythonPid = '<unknown>'; PythonStartTime = '<unknown>'; PythonCommandLine = '<unknown>';
            Subnet = $Subnet; Port = $Port; CreatedName = $InternalName; ProcessTableError = ''
        }
    }
    # Refresh process data so termination decisions use live rows.
    $live = Get-JmeProcessTable
    $Evidence.ProcessRows = @($live.Rows)
    if (-not $live.Ok) { $Evidence.ProcessTableError = $live.Error }
    # 1) Persist complete evidence before anything is removed.
    Write-VerificationFailure -Reason $Reason -Evidence $Evidence -CreatedName $InternalName `
        -VerifiedRule $VerifiedRule -VerifiedAddress $VerifiedAddress
    # 2) Terminate only this launch's service processes.
    $stopped = Stop-JmeServiceTree -Evidence $Evidence -Reason $Reason
    # 3) Remove exactly the rule this run created.
    Remove-ThisProjectRule -InternalName $InternalName -DisplayName $DisplayName
    Write-JmeVerify "[CLEANUP] firewall rule removed name=$InternalName"
    # 4) Clear this run's state file.
    Clear-LanTestState
    Write-JmeVerify "[CLEANUP] state file cleared path=$StateFile exists=$(Test-Path $StateFile)"
    # 5) Post-check: no listener owned by this launch may remain.
    $after = Get-JmeListenerSnapshot -ListenPort $Port
    $residual = @($after.Rows | Where-Object {
        ("$($_.State)" -eq 'Listen') -and (@($Evidence.ServicePids) -contains [int]$_.OwningProcess)
    })
    if ($residual.Count -gt 0) {
        Write-JmeVerify "[CLEANUP][WARN] residual listener(s)=$($residual.Count); retrying approved targets"
        foreach ($t in $stopped) { Stop-JmeProcessGracefully -TargetPid $t }
        Write-JmeVerify "[CLEANUP][ERROR] residual listener owned by this launch may still exist"
    } else {
        Write-JmeVerify "[CLEANUP] post-check ok: no listener owned by launch tree"
    }
    Write-JmeVerify "[CLEANUP] done"
    Write-JmeError $Reason
}

# --- 1. administrator rights -------------------------------------------------
if (-not (Test-Administrator)) {
    Write-JmeError "Administrator rights are required to create the firewall rule."
    Write-JmeError "Re-open PowerShell as Administrator and run this script again."
    exit 1
}

# --- 2. explicit opt-in ------------------------------------------------------
if ($env:JME_LAN_TEST -ne "1") {
    Write-JmeError "Refusing to start: set `$env:JME_LAN_TEST = '1' first."
    exit 1
}

if (-not (Test-Path $VenvPython)) {
    Write-JmeError "Virtual environment not found at $VenvPython. Run scripts\start.ps1 first."
    exit 1
}

Set-Location $ProjectRoot

# --- 3. resolve the LAN IP ---------------------------------------------------
try {
    $resolved = Resolve-LanIpAddress -ExplicitIpAddress $IpAddress
} catch {
    Write-JmeError $_.Exception.Message
    exit 1
}
$lanIp = $resolved.IpAddress
Write-JmeLog "LAN IP: $lanIp ($($resolved.InterfaceAlias), via $($resolved.Source))"

# --- 4. firewall rule --------------------------------------------------------
$previousState = Read-LanTestState
if ($previousState) {
    Remove-ThisProjectRule -InternalName $previousState.internalName -DisplayName $previousState.displayName
}

$ruleParams = @{
    DisplayName = $RuleDisplayName
    Direction   = "Inbound"
    Action      = "Allow"
    Protocol    = "TCP"
    LocalPort   = $Port
    Profile     = "Private"
    Description = "Temporary JME LAN test access. Managed by scripts/start_lan_test.ps1 and scripts/stop_lan_test.ps1. Do not edit."
}
if ($Subnet) { $ruleParams["RemoteAddress"] = $Subnet }

try {
    $created = New-NetFirewallRule @ruleParams
} catch {
    Write-JmeError "Could not create the firewall rule: $_"
    Write-JmeError "The service was NOT started. Fix the firewall rule manually, then re-run."
    exit 1
}

if (-not $created) {
    Write-JmeError "Firewall rule creation returned no rule object; the service was NOT started."
    exit 1
}

$createdName = $created.Name
$createdDisplay = $created.DisplayName
$remoteText = if ($Subnet) { $Subnet } else { 'Any' }
Write-JmeLog "Firewall rule '$createdDisplay' created (Private profile, TCP $Port, RemoteAddress $remoteText)"

# Persist the rule identity so stop_lan_test.ps1 can remove exactly this rule.
$state = @{
    displayName  = $createdDisplay
    internalName = $createdName
    port         = $Port
    subnet       = $Subnet
    ipAddress    = $lanIp
    createdAt    = (Get-Date).ToString('o')
}
$state | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8

# --- 5. start the service (detached, so it can be verified and stopped) ------
$stdoutLog = Join-Path $ProjectRoot "data\jme-lan-test.out.log"
$stderrLog = Join-Path $ProjectRoot "data\jme-lan-test.err.log"

$env:JME_LAN_TEST = "1"
$env:JME_HOST = "0.0.0.0"
$env:JME_PORT = "$Port"

$jmeStartedAt = Get-Date
$jmeEvidence = @{
    LaunchPid = 0; ServicePids = @(); ProcessRows = @(); ListenerRows = @();
    CimErrors = @(); LastVerdict = $null; PollCount = 0; StartedAt = $jmeStartedAt;
    PythonPid = '<unknown>'; PythonStartTime = '<unknown>'; PythonCommandLine = '<unknown>';
    Subnet = $Subnet; Port = $Port; CreatedName = $createdName; ProcessTableError = '';
    VerifiedRule = $null; VerifiedAddress = $null; VerifiedProfile = $null
}

try {
    $serviceProcess = Start-Process -FilePath $VenvPython `
        -ArgumentList "-m", "app" `
        -WorkingDirectory $ProjectRoot `
        -PassThru `
        -RedirectStandardOutput $stdoutLog `
        -RedirectStandardError $stderrLog
} catch {
    Write-JmeError "Could not start the JME service: $_"
    Invoke-FailedCleanup -InternalName $createdName -DisplayName $createdDisplay `
        -Reason "service process could not be started: $($_.Exception.Message)" -Evidence $jmeEvidence
    exit 1
}

$jmeEvidence.LaunchPid = [int]$serviceProcess.Id
$jmeTable = Get-JmeProcessTable
$jmeEvidence.ProcessRows = @($jmeTable.Rows)
if (-not $jmeTable.Ok) { $jmeEvidence.ProcessTableError = $jmeTable.Error }
$jmeEvidence.ServicePids = @(Get-JmeLaunchTree -Rows $jmeTable.Rows -RootPid $jmeEvidence.LaunchPid)
Write-JmeProcessEvidence -Evidence $jmeEvidence -ServiceProcess $serviceProcess -Table $jmeTable
Write-JmeVerify "[START] port=$Port launchPid=$($jmeEvidence.LaunchPid) verifyLog=$VerifyLog procLog=$ProcLog"

# --- 6. verify the listener, the process tree and the rule -------------------
$deadline = (Get-Date).AddSeconds(30)
# Hard poll cap also keeps offline runs bounded when Start-Sleep is mocked out.
$jmeMaxPolls = 120
$jmeVerdict = $null
while ((Get-Date) -lt $deadline -and $jmeEvidence.PollCount -lt $jmeMaxPolls) {
    $jmeEvidence.PollCount++
    $pollTable = Get-JmeProcessTable
    $jmeEvidence.ProcessRows = @($pollTable.Rows)
    if (-not $pollTable.Ok) { $jmeEvidence.ProcessTableError = $pollTable.Error }
    $jmeEvidence.ServicePids = @(Get-JmeLaunchTree -Rows $pollTable.Rows -RootPid $jmeEvidence.LaunchPid)
    $snapshot = Get-JmeListenerSnapshot -ListenPort $Port
    $jmeEvidence.ListenerRows = @($snapshot.Rows)
    $jmeEvidence.CimErrors = @($snapshot.Errors)
    if (-not $pollTable.Ok) {
        $jmeEvidence.CimErrors = @($jmeEvidence.CimErrors) + @("Win32_Process: $($pollTable.Error)")
    }
    $jmeVerdict = Get-JmeVerdict -ServiceProcess $serviceProcess -Table $pollTable `
        -Snapshot $snapshot -ServicePids $jmeEvidence.ServicePids -ListenPort $Port
    $jmeEvidence.LastVerdict = $jmeVerdict
    Write-JmePollEvidence -Poll $jmeEvidence.PollCount -Evidence $jmeEvidence `
        -Verdict $jmeVerdict -Table $pollTable -Snapshot $snapshot
    if ($jmeVerdict.Kind -eq 'Ready' -or $jmeVerdict.Kind -eq 'ProcessExited') { break }
    Start-Sleep -Milliseconds 500
}

if ($null -eq $jmeVerdict) {
    $jmeVerdict = [pscustomobject]@{ Kind = 'NoPoll'; Reason = 'verification loop did not run'; Listener = $null; ListenerPid = 0 }
    $jmeEvidence.LastVerdict = $jmeVerdict
}

$verifiedRule = $null
try { $verifiedRule = Get-NetFirewallRule -Name $createdName -ErrorAction Stop }
catch {
    Write-JmeVerify "[RULE-ERROR] Get-NetFirewallRule: $($_.Exception.ToString())"
    $verifiedRule = $null
}
$verifiedAddress = $null
$verifiedProfile = $null
if ($verifiedRule) {
    try {
        $filter = $verifiedRule | Get-NetFirewallAddressFilter -ErrorAction Stop
        $verifiedAddress = $filter.RemoteAddress
    } catch {
        Write-JmeVerify "[RULE-ERROR] Get-NetFirewallAddressFilter: $($_.Exception.ToString())"
        $verifiedAddress = $null
    }
    $verifiedProfile = $verifiedRule.Profile
}
$jmeEvidence.VerifiedRule = $verifiedRule
$jmeEvidence.VerifiedAddress = $verifiedAddress
$jmeEvidence.VerifiedProfile = $verifiedProfile

if ($jmeVerdict.Kind -ne 'Ready') {
    Invoke-FailedCleanup -InternalName $createdName -DisplayName $createdDisplay -Evidence $jmeEvidence `
        -Reason "listener verification failed: $($jmeVerdict.Kind) - $($jmeVerdict.Reason) (see $stderrLog and $VerifyLog)" `
        -VerifiedRule $verifiedRule -VerifiedAddress $verifiedAddress
    exit 1
}
if (-not $verifiedRule) {
    Invoke-FailedCleanup -InternalName $createdName -DisplayName $createdDisplay -Evidence $jmeEvidence `
        -Reason "the firewall rule disappeared after creation" -VerifiedRule $null -VerifiedAddress $verifiedAddress
    exit 1
}
if ("$verifiedProfile" -ne 'Private') {
    Invoke-FailedCleanup -InternalName $createdName -DisplayName $createdDisplay -Evidence $jmeEvidence `
        -Reason "firewall rule profile is '$verifiedProfile', expected 'Private'" `
        -VerifiedRule $verifiedRule -VerifiedAddress $verifiedAddress
    exit 1
}
if ($Subnet) {
    # Semantic comparison: the firewall store may return the same subnet in
    # CIDR ("192.168.1.0/24") or dotted-mask ("192.168.1.0/255.255.255.0")
    # form. Test-SubnetMatches fails closed on anything it cannot prove equal.
    $expectedCidr = Convert-IPv4SubnetToCidr $Subnet
    $actualList = @($verifiedAddress)
    $actualCidr = if ($actualList.Count -eq 1) { Convert-IPv4SubnetToCidr $actualList[0] } else { $null }
    if (-not (Test-SubnetMatches -Expected $Subnet -Actual $verifiedAddress)) {
        Invoke-FailedCleanup -InternalName $createdName -DisplayName $createdDisplay -Evidence $jmeEvidence `
            -Reason ("firewall rule RemoteAddress '$($actualList -join ',')" +
                " (canonical: $(if ($actualCidr) { $actualCidr } else { '<unverifiable>' }))" +
                " is not the requested subnet '$Subnet'" +
                " (canonical: $(if ($expectedCidr) { $expectedCidr } else { '<unverifiable>' }))") `
            -VerifiedRule $verifiedRule -VerifiedAddress $verifiedAddress
        exit 1
    }
}

Write-JmeVerify "[SUCCESS] launchPid=$($jmeEvidence.LaunchPid) realListenerPid=$($jmeVerdict.ListenerPid) verdict=Ready polls=$($jmeEvidence.PollCount)"
Write-JmeProc "[SUCCESS] service retained launchPid=$($jmeEvidence.LaunchPid) listenerPid=$($jmeVerdict.ListenerPid)"
Write-JmeLog "Service PID $($serviceProcess.Id) listening on 0.0.0.0:$Port (listener PID $($jmeVerdict.ListenerPid))"
Write-JmeLog "LAN URL (no token in the address): http://${lanIp}:$Port/api-test"
Write-JmeLog "Type the API token into the page. It stays in page memory only."
Write-JmeLog "Stop with scripts\stop_lan_test.ps1 (removes the rule and restores loopback)."

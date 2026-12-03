# Safety tests for start_lan_test.ps1 / stop_lan_test.ps1.
#
# The real scripts run in child PowerShell processes with selected cmdlets
# mocked, so no firewall rule is created, no service is started, and nothing is
# stopped. -LogDir / -StatePath redirect every file the start script writes into
# a throwaway temp directory; the test deletes only that directory afterwards.
# The wrapper is written next to the real scripts so $PSScriptRoot resolves
# exactly as it does in production.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\test_lan_script_safety.ps1

param([string]$StartScript = "", [string]$StopScript = "")

$ErrorActionPreference = "Stop"
$scriptsDir = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($StartScript)) { $StartScript = Join-Path $scriptsDir "start_lan_test.ps1" }
if ([string]::IsNullOrWhiteSpace($StopScript)) { $StopScript = Join-Path $scriptsDir "stop_lan_test.ps1" }

$script:failures = 0
$script:__caseSeq = 0
$script:__offlineDir = Join-Path $env:TEMP ("jme_lan_offline_" + [System.Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $script:__offlineDir -Force | Out-Null

function Assert-True {
    param([string]$Name, [bool]$Condition, [string]$Detail = "")
    if ($Condition) { Write-Host "PASS  $Name" }
    else { Write-Host "FAIL  $Name  $Detail"; $script:failures += 1 }
}

function Invoke-ChildScript {
    param(
        [string]$ScriptPath,
        [string]$PreScript = "",
        [string]$EnvName = "",
        [string]$EnvValue = "",
        [hashtable]$Replace = @{},
        [string[]]$ArgumentList = @(),
        [switch]$IsStartScript
    )

    $wrapperPath = Join-Path $scriptsDir ("_tmp_safety_" + [System.Guid]::NewGuid().ToString('N') + ".ps1")

    $caseDir = Join-Path $script:__offlineDir ("case" + $script:__caseSeq.ToString('D3'))
    $script:__caseSeq++
    New-Item -ItemType Directory -Path $caseDir -Force | Out-Null

    # Each case gets its own log/state files so assertions never read a
    # previous case's evidence.
    $pre = $PreScript.Replace('__CASEDIR__', $caseDir)

    $lines = @(Get-Content $ScriptPath)

    # Apply literal line replacements (used to force failure paths).
    if ($Replace.Count -gt 0) {
        for ($i = 0; $i -lt $lines.Count; $i++) {
            foreach ($pattern in $Replace.Keys) {
                if ($lines[$i] -match $pattern) {
                    $lines[$i] = $Replace[$pattern]
                }
            }
        }
    }

    # Insert the mock definitions after the param() block, because param() must
    # stay the first statement in a script file. Handles both multi-line and
    # single-line param blocks.
    $paramEnd = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match '^\s*param\s*\(.*\)\s*$') { $paramEnd = $i; break }
        if ($lines[$i] -match '^\s*param\s*\(') {
            for ($j = $i + 1; $j -lt $lines.Count; $j++) {
                if ($lines[$j] -match '^\s*\)\s*$') { $paramEnd = $j; break }
            }
            break
        }
    }
    if ($paramEnd -lt 0) {
        $content = $pre + "`r`n" + ($lines -join "`r`n")
    } else {
        $before = ($lines[0..$paramEnd] -join "`r`n")
        $after = ''
        if ($paramEnd + 1 -lt $lines.Count) {
            $after = ($lines[($paramEnd + 1)..($lines.Count - 1)] -join "`r`n")
        }
        $content = $before + "`r`n" + $pre + "`r`n" + $after
    }
    Set-Content -Path $wrapperPath -Value $content -Encoding UTF8

    $effectiveArgs = @($ArgumentList)
    if ($IsStartScript) {
        $effectiveArgs += @('-LogDir', $caseDir,
                            '-StatePath', (Join-Path $caseDir '.jme_lan_test_rule.json'))
    }

    $saved = ""
    $hadEnv = $false
    if ($EnvName -ne "") {
        $saved = [Environment]::GetEnvironmentVariable($EnvName, 'Process')
        $hadEnv = $null -ne $saved
        [Environment]::SetEnvironmentVariable($EnvName, $EnvValue, 'Process')
    }
    try {
        $nativeArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $wrapperPath) + $effectiveArgs
        $output = & powershell @nativeArgs 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        if ($EnvName -ne "") {
            if ($hadEnv) { [Environment]::SetEnvironmentVariable($EnvName, $saved, 'Process') }
            else { [Environment]::SetEnvironmentVariable($EnvName, $null, 'Process') }
        }
        Remove-Item $wrapperPath -Force -ErrorAction SilentlyContinue
    }
    return [pscustomobject]@{
        ExitCode  = $exitCode
        Output    = ($output -join "`n")
        CaseDir   = $caseDir
        VerifyLog = (Join-Path $caseDir 'jme-lan-test.verify.log')
        ProcLog   = (Join-Path $caseDir 'jme-lan-test.proc.log')
        StatePath = (Join-Path $caseDir '.jme_lan_test_rule.json')
        KillLog   = (Join-Path $caseDir 'stop-process.calls')
        RuleLog   = (Join-Path $caseDir 'rule-removed.calls')
    }
}

# ---------------------------------------------------------------------------
# Mock environment shared by every start-script case.
#  4242 = PID returned by Start-Process (this launch)
#  4243 = Python child of 4242 (uvicorn reloader / worker)
#  9999 = unrelated Python process, must never be terminated
# ---------------------------------------------------------------------------
$listenerMock = @'
$script:__now = Get-Date
$script:__launchPid = 4242
$script:__childPid = 4243
$script:__foreignPid = 9999
$script:__listenerLocalAddress = '0.0.0.0'
$script:__listenerOwner = 4242
$script:__listenerState = 'Listen'
$script:__listenerPresent = $true
$script:__cimThrow = $false
$script:__cimTableThrow = $false
$script:__processExited = $false
$script:__closeSucceeds = $false
$script:__killed = $false
$script:__hideAfterKill = $true
$script:__processRows = $null
$script:__remoteAddress = '192.168.1.0/24'

function Get-NetConnectionProfile { param([string]$ErrorAction = 'Continue') return @([pscustomobject]@{ NetworkCategory = 'Private'; IPv4Connectivity = 'Internet'; InterfaceAlias = 'WLAN' }) }
function Get-NetIPAddress { param([string]$AddressFamily, [string]$InterfaceAlias, [string]$ErrorAction = 'Continue') return @([pscustomobject]@{ IPAddress = '192.168.1.123'; InterfaceAlias = 'WLAN'; PrefixOrigin = 'Dhcp' }) }
function New-NetFirewallRule {
    param([string]$DisplayName, [string]$Direction, [string]$Action, [string]$Protocol, [int]$LocalPort, [string]$Profile, [string]$Description, [string]$RemoteAddress, [string]$Name, [string]$ErrorAction = 'Continue')
    return [pscustomobject]@{ Name = '{test-internal-name}'; DisplayName = $DisplayName }
}
function Get-NetFirewallRule {
    param([string]$Name, [string]$DisplayName, [string]$ErrorAction = 'Continue')
    return [pscustomobject]@{ Name = '{test-internal-name}'; DisplayName = 'JME-LAN-TEST-8777'; Profile = 'Private'; Direction = 'Inbound'; Action = 'Allow'; Enabled = $true }
}
function Get-NetFirewallAddressFilter { param([Parameter(ValueFromPipeline=$true)]$InputObject) return [pscustomobject]@{ RemoteAddress = $script:__remoteAddress } }
function Remove-NetFirewallRule {
    param([Parameter(ValueFromPipeline=$true)]$InputObject, [string]$Name)
    Add-Content -Path '__CASEDIR__\rule-removed.calls' -Value 'removed'
}
function Start-Process {
    param([Parameter(ValueFromRemainingArguments=$true)]$Remaining)
    return [pscustomobject]@{ Id = $script:__launchPid; HasExited = $script:__processExited; StartTime = $script:__now.AddSeconds(-1) }
}
function Get-CimInstance {
    param([string]$ClassName, [string]$Filter, [string]$ErrorAction = 'Continue')
    if ($script:__cimTableThrow) { throw 'mocked CIM failure: Win32_Process' }
    if ($null -ne $script:__processRows) { return @($script:__processRows) }
    $venv = 'D:\JarvisAI\jme\.venv\Scripts\python.exe'
    $rows = @()
    $rows += [pscustomobject]@{ ProcessId = 4242; ParentProcessId = 1000; Name = 'python.exe'; CreationDate = $script:__now.AddSeconds(-1); CommandLine = '"' + $venv + '" -m app'; ExecutablePath = $venv }
    $rows += [pscustomobject]@{ ProcessId = 4243; ParentProcessId = 4242; Name = 'python.exe'; CreationDate = $script:__now.AddSeconds(-1); CommandLine = '"' + $venv + '" -c spawn_main'; ExecutablePath = $venv }
    $rows += [pscustomobject]@{ ProcessId = 9999; ParentProcessId = 1; Name = 'python.exe'; CreationDate = $script:__now.AddHours(-3); CommandLine = 'C:\Other\python.exe worker.py'; ExecutablePath = 'C:\Other\python.exe' }
    return @($rows)
}
function Get-NetTCPConnection {
    param([int]$LocalPort, [string]$State, [string]$ErrorAction = 'Continue', [string]$ErrorVariable = '')
    if ($script:__cimThrow) { throw 'mocked CIM failure: Get-NetTCPConnection' }
    if ($script:__killed -and $script:__hideAfterKill) { return @() }
    if (-not $script:__listenerPresent) { return @() }
    return @([pscustomobject]@{ LocalAddress = $script:__listenerLocalAddress; LocalPort = $LocalPort; OwningProcess = $script:__listenerOwner; State = $script:__listenerState })
}
function Get-Process {
    param([int]$Id, [string]$ErrorAction = 'Continue')
    $obj = [pscustomobject]@{ Id = $Id; ProcessName = 'python'; StartTime = $script:__now.AddSeconds(-1) }
    $obj | Add-Member -MemberType ScriptMethod -Name CloseMainWindow -Value { return $script:__closeSucceeds } -Force
    return $obj
}
function Start-Sleep { param([Parameter(ValueFromRemainingArguments=$true)]$Remaining) }
function Stop-Process {
    param([int]$Id, [switch]$Force, [string]$ErrorAction = 'Continue')
    $line = "Id=$Id Force=$([bool]$Force)"
    Write-Host "[MOCK-KILL] $line"
    Add-Content -Path '__CASEDIR__\stop-process.calls' -Value $line
    $script:__killed = $true
}
'@

function Get-KillCalls {
    param([string]$CaseDir)
    $f = Join-Path $CaseDir 'stop-process.calls'
    if (-not (Test-Path $f)) { return @() }
    return @(Get-Content $f)
}

function Invoke-ListenerCase {
    param([string]$Setup = "")
    $pre = $listenerMock + "`r`n" + $Setup
    return Invoke-ChildScript -ScriptPath $StartScript -PreScript $pre `
        -Replace @{ 'return \$principal\.IsInRole' = '    return $true' } `
        -EnvName "JME_LAN_TEST" -EnvValue "1" -IsStartScript `
        -ArgumentList @('-Subnet', '192.168.1.0/24')
}

function Assert-SuccessCase {
    param($Result, [string]$Name, [int]$ExpectedListenerPid)
    Assert-True "$Name exits 0" ($Result.ExitCode -eq 0) ($Result.Output)
    Assert-True "$Name reports listening" ($Result.Output -match 'listening on 0\.0\.0\.0:8777') ($Result.Output)
    Assert-True "$Name identifies listener pid $ExpectedListenerPid" ($Result.Output -match ("listener PID " + $ExpectedListenerPid)) ($Result.Output)
    $kills = @(Get-KillCalls -CaseDir $Result.CaseDir)
    Assert-True "$Name kills nothing" ($kills.Count -eq 0) ($kills -join ' | ')
    Assert-True "$Name keeps state file" (Test-Path $Result.StatePath)
    Assert-True "$Name keeps firewall rule" (-not (Test-Path $Result.RuleLog))
    $v = ''
    if (Test-Path $Result.VerifyLog) { $v = Get-Content $Result.VerifyLog -Raw }
    Assert-True "$Name logs success" ($v -match '\[SUCCESS\]')
    $p = ''
    if (Test-Path $Result.ProcLog) { $p = Get-Content $Result.ProcLog -Raw }
    Assert-True "$Name logs process evidence" ($p -match '\[LAUNCH\] Start-Process returned pid=')
}

function Assert-FailureCase {
    param($Result, [string]$Name, [string]$ExpectedKind)
    Assert-True "$Name exits non-zero" ($Result.ExitCode -ne 0)
    Assert-True "$Name reports no success" ($Result.Output -notmatch 'listening on 0\.0\.0\.0:8777')
    $v = ''
    if (Test-Path $Result.VerifyLog) { $v = Get-Content $Result.VerifyLog -Raw }
    $p = ''
    if (Test-Path $Result.ProcLog) { $p = Get-Content $Result.ProcLog -Raw }
    Assert-True "$Name persisted verify.log" (Test-Path $Result.VerifyLog)
    Assert-True "$Name logs verdict $ExpectedKind" ($v -match ("kind=" + $ExpectedKind))
    Assert-True "$Name logs launch pid evidence" ($v -match '\[EVIDENCE\] Start-Process-pid=4242')
    Assert-True "$Name logs python command line" ($v -match '\[EVIDENCE\] actual-python-command-line=')
    Assert-True "$Name flushes evidence" ($v -match '\[EVIDENCE-FLUSHED\]')
    Assert-True "$Name logs cleanup done" ($v -match '\[CLEANUP\] done')
    Assert-True "$Name wrote proc.log" ($p -match '\[LAUNCH\]')
    $flushIdx = $v.IndexOf('[EVIDENCE-FLUSHED]')
    $cleanupIdx = $v.IndexOf('[CLEANUP] begin')
    Assert-True "$Name evidence precedes cleanup in log" ($flushIdx -ge 0 -and $cleanupIdx -gt $flushIdx)
    $hostIdx = $Result.Output.IndexOf('evidence persisted before cleanup')
    $killIdx = $Result.Output.IndexOf('[MOCK-KILL]')
    Assert-True "$Name evidence printed before first kill" ($hostIdx -ge 0 -and ($killIdx -lt 0 -or $hostIdx -lt $killIdx))
    $kills = @(Get-KillCalls -CaseDir $Result.CaseDir)
    Assert-True "$Name kills the failed service" ($kills.Count -gt 0) ($kills -join ' | ')
    $foreign = @($kills | Where-Object { $_ -match 'Id=9999' })
    Assert-True "$Name never kills unrelated python 9999" ($foreign.Count -eq 0) ($kills -join ' | ')
    $outOfTree = @($kills | Where-Object { $_ -notmatch 'Id=(4242|4243) Force=' })
    Assert-True "$Name only kills this launch tree" ($outOfTree.Count -eq 0) ($kills -join ' | ')
    Assert-True "$Name tries normal stop before force" ($kills.Count -eq 0 -or $kills[0] -match 'Force=False') ($kills -join ' | ')
    Assert-True "$Name clears state file" (-not (Test-Path $Result.StatePath))
    Assert-True "$Name removes firewall rule" (Test-Path $Result.RuleLog)
    Assert-True "$Name post-checks the port" ($v -match '\[CLEANUP\] post-check ok' -or $v -match '\[CLEANUP\]\[WARN\]')
    # NoListener / CimQueryError / ProcessExited legitimately have zero rows;
    # the evidence must still state the row count explicitly.
    Assert-True "$Name logs listener row count" ($v -match '\[EVIDENCE\] all-listener-rows=')
}

try {
    # 0. Both scripts must parse under Windows PowerShell 5.1.
    foreach ($scriptPath in @($StartScript, $StopScript, (Join-Path $scriptsDir 'stop.ps1'))) {
        $tokens = $null
        $parseErrors = $null
        [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors) | Out-Null
        Assert-True ("PS 5.1 parse clean: " + (Split-Path $scriptPath -Leaf)) (@($parseErrors).Count -eq 0) `
            ((@($parseErrors) | ForEach-Object { "line $($_.Extent.StartLineNumber): $($_.Message)" }) -join ' | ')
    }
    Assert-True "test host is Windows PowerShell 5.1" ($PSVersionTable.PSVersion.Major -eq 5 -and $PSVersionTable.PSVersion.Minor -eq 1) ($PSVersionTable.PSVersion.ToString())

    # 1. Non-admin must exit before creating a rule or starting the service.
    $nonAdmin = Invoke-ChildScript -ScriptPath $StartScript -IsStartScript `
        -Replace @{ 'return \$principal\.IsInRole' = '    return $false' }
    Assert-True "non-admin exits 1" ($nonAdmin.ExitCode -eq 1)
    Assert-True "non-admin reports the admin requirement" ($nonAdmin.Output -match 'Administrator rights are required')
    Assert-True "non-admin creates no rule" ($nonAdmin.Output -notmatch 'Firewall rule .* created')
    Assert-True "non-admin starts no service" ($nonAdmin.Output -notmatch 'Service PID')

    # 2. Firewall rule creation failure must not start the service.
    # IP discovery is mocked too: the real host has several candidate NICs and
    # would otherwise exit earlier with a different (still valid) error.
    $ipOnlyMock = @'
function Get-NetConnectionProfile { param([string]$ErrorAction = 'Continue') return @([pscustomobject]@{ NetworkCategory = 'Private'; IPv4Connectivity = 'Internet'; InterfaceAlias = 'WLAN' }) }
function Get-NetIPAddress { param([string]$AddressFamily, [string]$InterfaceAlias, [string]$ErrorAction = 'Continue') return @([pscustomobject]@{ IPAddress = '192.168.1.123'; InterfaceAlias = 'WLAN'; PrefixOrigin = 'Dhcp' }) }
'@
    $ruleFail = Invoke-ChildScript -ScriptPath $StartScript -IsStartScript -PreScript $ipOnlyMock `
        -Replace @{
            'return \$principal\.IsInRole' = '    return $true'
            '\$created = New-NetFirewallRule @ruleParams' = "    throw 'mocked firewall failure'"
        } `
        -EnvName "JME_LAN_TEST" -EnvValue "1"
    Assert-True "firewall failure exits 1" ($ruleFail.ExitCode -eq 1)
    Assert-True "firewall failure reports service not started" ($ruleFail.Output -match 'service was NOT started') ($ruleFail.Output)
    Assert-True "firewall failure starts no service" ($ruleFail.Output -notmatch 'Service PID')

    # 3. stop_lan_test with no state file must not remove arbitrary rules.
    $stopPre = @'
function Get-NetFirewallRule { param([string]$Name, [string]$ErrorAction = 'Continue') return $null }
function Get-NetTCPConnection { param([int]$LocalPort, [string]$State, [string]$ErrorAction = 'Continue') return $null }
'@
    $stopNoState = Invoke-ChildScript -ScriptPath $StopScript -PreScript $stopPre
    Assert-True "stop without state exits 0" ($stopNoState.ExitCode -eq 0)
    Assert-True "stop without state warns" ($stopNoState.Output -match 'No LAN test state file found')
    Assert-True "stop without state removes no rule" ($stopNoState.Output -notmatch 'removed\.')

    # 4. stop_lan_test must still stop the service when rule removal fails.
    $ProjectRoot = (Resolve-Path (Join-Path $scriptsDir "..")).Path
    $StateFile = Join-Path $ProjectRoot "data\.jme_lan_test_rule.json"
    $hadState = Test-Path $StateFile
    $stateBackup = $null
    if ($hadState) { $stateBackup = Get-Content $StateFile -Raw }
    @{ displayName = 'JME-LAN-TEST-8777'; internalName = '{test-internal-name}'; port = 8777; subnet = ''; ipAddress = '192.168.1.123'; createdAt = (Get-Date).ToString('o') } |
        ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
    $stopFailPre = @'
function Get-NetFirewallRule { param([string]$Name, [string]$ErrorAction = 'Continue') return [pscustomobject]@{ Name = $Name; DisplayName = 'JME-LAN-TEST-8777' } }
function Remove-NetFirewallRule { param([Parameter(ValueFromPipeline=$true)]$InputObject) throw 'mocked removal failure' }
function Get-NetTCPConnection { param([int]$LocalPort, [string]$State, [string]$ErrorAction = 'Continue') return $null }
'@
    try {
        $stopFail = Invoke-ChildScript -ScriptPath $StopScript -PreScript $stopFailPre
        Assert-True "stop with failing removal exits 0" ($stopFail.ExitCode -eq 0)
        Assert-True "stop with failing removal warns" ($stopFail.Output -match 'Could not remove the firewall rule')
        Assert-True "stop with failing removal still finishes" ($stopFail.Output -match 'LAN test mode off')
        Assert-True "stop with failing removal clears state" (-not (Test-Path $StateFile))
    } finally {
        if ($hadState) { Set-Content -Path $StateFile -Value $stateBackup -Encoding UTF8 }
        else { Remove-Item $StateFile -Force -ErrorAction SilentlyContinue }
    }

    # 5. RemoteAddress verification: dotted-mask must pass, anything else
    #    fails closed with the evidence block printed before cleanup.
    $hadState5 = Test-Path $StateFile
    $stateBackup5 = $null
    if ($hadState5) { $stateBackup5 = Get-Content $StateFile -Raw }
    function Invoke-RemoteCase {
        param([string]$RemoteAddress)
        $pre = $listenerMock + "`r`n" + "`$script:__remoteAddress = '__REMOTE__'"
        $pre = $pre.Replace('__REMOTE__', $RemoteAddress)
        return Invoke-ChildScript -ScriptPath $StartScript -PreScript $pre `
            -Replace @{ 'return \$principal\.IsInRole' = '    return $true' } `
            -EnvName "JME_LAN_TEST" -EnvValue "1" -IsStartScript `
            -ArgumentList @('-Subnet', '192.168.1.0/24')
    }
    try {
        $maskCase = Invoke-RemoteCase '192.168.1.0/255.255.255.0'
        Assert-True "mask-form RemoteAddress passes verification" ($maskCase.Output -match 'listening on 0\.0\.0\.0:8777') ($maskCase.Output)
        Assert-True "mask-form RemoteAddress does not trigger cleanup" ($maskCase.Output -notmatch 'post-start verification evidence')

        $cidrCase = Invoke-RemoteCase '192.168.1.0/24'
        Assert-True "CIDR-form RemoteAddress passes verification" ($cidrCase.Output -match 'listening on 0\.0\.0\.0:8777') ($cidrCase.Output)

        $otherSubnet = Invoke-RemoteCase '10.0.0.0/8'
        Assert-True "different subnet fails verification" ($otherSubnet.Output -match 'post-start verification evidence') ($otherSubnet.Output)
        Assert-True "different subnet does not report success" ($otherSubnet.Output -notmatch 'listening on 0\.0\.0\.0:8777')
        Assert-True "different subnet logs both canonical forms" ($otherSubnet.Output -match 'canonical: 10.0.0.0/8' -and $otherSubnet.Output -match 'canonical: 192.168.1.0/24')
        Assert-True "different subnet exits non-zero" ($otherSubnet.ExitCode -ne 0)
        Assert-True "different subnet never kills foreign python" (@(Get-KillCalls -CaseDir $otherSubnet.CaseDir | Where-Object { $_ -match 'Id=9999' }).Count -eq 0)

        $aliasCase = Invoke-RemoteCase 'Any'
        Assert-True "alias RemoteAddress fails closed" ($aliasCase.Output -match 'post-start verification evidence') ($aliasCase.Output)
        Assert-True "alias RemoteAddress does not report success" ($aliasCase.Output -notmatch 'listening on 0\.0\.0\.0:8777')
        Assert-True "alias RemoteAddress logged as unverifiable" ($aliasCase.Output -match '<unverifiable>')
    } finally {
        if ($hadState5) { Set-Content -Path $StateFile -Value $stateBackup5 -Encoding UTF8 }
        else { Remove-Item $StateFile -Force -ErrorAction SilentlyContinue }
    }

    # 6. Listener verification cases. Every mock now records kill calls with
    #    the target PID; an empty Stop-Process mock is no longer accepted.
    $samePid = Invoke-ListenerCase ''
    Assert-SuccessCase -Result $samePid -Name "listener pid equals launch pid" -ExpectedListenerPid 4242

    $childCase = Invoke-ListenerCase '$script:__listenerOwner = 4243'
    Assert-SuccessCase -Result $childCase -Name "listener owned by python child" -ExpectedListenerPid 4243
    $childProc = ''
    if (Test-Path $childCase.ProcLog) { $childProc = Get-Content $childCase.ProcLog -Raw }
    Assert-True "child listener recorded as CHILD process" ($childProc -match '\[CHILD\] pid=4243')

    $foreignCase = Invoke-ListenerCase '$script:__listenerOwner = 9999'
    Assert-FailureCase -Result $foreignCase -Name "listener pid not in launch tree" -ExpectedKind 'PidMismatch'

    $addressCase = Invoke-ListenerCase '$script:__listenerLocalAddress = ''127.0.0.1'''
    Assert-FailureCase -Result $addressCase -Name "loopback-only listener address" -ExpectedKind 'AddressMismatch'

    $noListenerCase = Invoke-ListenerCase '$script:__listenerPresent = $false'
    Assert-FailureCase -Result $noListenerCase -Name "no listener on port" -ExpectedKind 'NoListener'

    $stateCase = Invoke-ListenerCase '$script:__listenerState = ''Established'''
    Assert-FailureCase -Result $stateCase -Name "port row is not in Listen state" -ExpectedKind 'NoListener'

    $cimCase = Invoke-ListenerCase '$script:__cimThrow = $true'
    Assert-FailureCase -Result $cimCase -Name "Get-NetTCPConnection throws" -ExpectedKind 'CimQueryError'
    $cimLog = ''
    if (Test-Path $cimCase.VerifyLog) { $cimLog = Get-Content $cimCase.VerifyLog -Raw }
    Assert-True "CIM failure text persisted in full" ($cimLog -match 'mocked CIM failure: Get-NetTCPConnection')

    $exitedSetup = '$script:__processExited = $true' + "`r`n" + '$script:__processRows = @()'
    $exitedCase = Invoke-ListenerCase -Setup $exitedSetup
    Assert-FailureCase -Result $exitedCase -Name "python exits before verification" -ExpectedKind 'ProcessExited'

    $noTableSetup = '$script:__cimTableThrow = $true' + "`r`n" + '$script:__listenerOwner = 4243'
    $noTableCase = Invoke-ListenerCase -Setup $noTableSetup
    Assert-FailureCase -Result $noTableCase -Name "process table unavailable with child listener" -ExpectedKind 'PidMismatch'
    $noTableLog = ''
    if (Test-Path $noTableCase.VerifyLog) { $noTableLog = Get-Content $noTableCase.VerifyLog -Raw }
    Assert-True "Win32_Process failure persisted" ($noTableLog -match 'mocked CIM failure: Win32_Process')

    # 7. Evidence-before-cleanup and no-residue assertions on one failure case.
    $residueCase = Invoke-ListenerCase '$script:__listenerOwner = 9999'
    $residueLog = ''
    if (Test-Path $residueCase.VerifyLog) { $residueLog = Get-Content $residueCase.VerifyLog -Raw }
    Assert-True "failure persists rule identity" ($residueLog -match 'rule-internal-name=')
    Assert-True "failure persists listener address/owner/state" ($residueLog -match '\[LISTENER\] local=0\.0\.0\.0:8777 owner=9999 state=Listen')
    Assert-True "failure records kill approval" ($residueLog -match '\[KILL-CHECK\] pid=4242 accepted')
    Assert-True "failure never approves foreign pid" ($residueLog -notmatch 'approved targets=.*9999')
    Assert-True "failure leaves no state file" (-not (Test-Path $residueCase.StatePath))
    Assert-True "failure removes the created rule" (Test-Path $residueCase.RuleLog)
    Assert-True "failure leaves no success line" ($residueCase.Output -notmatch '\[SUCCESS\]')

    # 8. stop.ps1 must honor an explicit -Port over $env:JME_PORT, and
    #    stop_lan_test.ps1 must pass its own -Port through to stop.ps1.
    $portMock = @'
function Get-NetTCPConnection { param([int]$LocalPort, [string]$State, [string]$ErrorAction = 'Continue') return @([pscustomobject]@{ LocalAddress = '0.0.0.0'; LocalPort = $LocalPort; OwningProcess = 4242; State = 'Listen' }) }
function Get-Process { param([int]$Id, [string]$ErrorAction = 'Continue') return [pscustomobject]@{ Id = $Id; ProcessName = 'python' } }
function Stop-Process { param([int]$Id, [string]$ErrorAction = 'Continue') Write-Host "[MOCK-KILL] Id=$Id" }
'@
    $stopWithPort = Invoke-ChildScript -ScriptPath (Join-Path $scriptsDir "stop.ps1") -PreScript $portMock `
        -EnvName "JME_PORT" -EnvValue "1" -ArgumentList @('-Port', '9999')
    Assert-True "stop.ps1 honors -Port over JME_PORT" ($stopWithPort.Output -match 'listening on port 9999') ($stopWithPort.Output)

    $lanStopMock = @'
function Get-NetFirewallRule { param([string]$Name, [string]$ErrorAction = 'Continue') return [pscustomobject]@{ Name = $Name; DisplayName = 'JME-LAN-TEST-9999' } }
function Remove-NetFirewallRule { param([Parameter(ValueFromPipeline=$true)]$InputObject) }
function Get-NetTCPConnection { param([int]$LocalPort, [string]$State, [string]$ErrorAction = 'Continue') return @([pscustomobject]@{ LocalAddress = '0.0.0.0'; LocalPort = $LocalPort; OwningProcess = 4242; State = 'Listen' }) }
function Get-Process { param([int]$Id, [string]$ErrorAction = 'Continue') return [pscustomobject]@{ Id = $Id; ProcessName = 'python' } }
function Stop-Process { param([int]$Id, [string]$ErrorAction = 'Continue') Write-Host "[MOCK-KILL] Id=$Id" }
'@
    $hadLanState = Test-Path $StateFile
    $lanStateBackup = $null
    if ($hadLanState) { $lanStateBackup = Get-Content $StateFile -Raw }
    @{ displayName = 'JME-LAN-TEST-9999'; internalName = '{test-internal-name}'; port = 9999; subnet = ''; ipAddress = '192.168.1.123'; createdAt = (Get-Date).ToString('o') } |
        ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
    try {
        $lanStop = Invoke-ChildScript -ScriptPath $StopScript -PreScript $lanStopMock -ArgumentList @('-Port', '9999')
        Assert-True "stop_lan_test.ps1 passes -Port through to stop.ps1" ($lanStop.Output -match 'listening on port 9999') ($lanStop.Output)
        Assert-True "stop_lan_test.ps1 removes the recorded rule" ($lanStop.Output -match 'Firewall rule .* removed\.') ($lanStop.Output)
        Assert-True "stop_lan_test.ps1 clears the state file" (-not (Test-Path $StateFile))
    } finally {
        if ($hadLanState) { Set-Content -Path $StateFile -Value $lanStateBackup -Encoding UTF8 }
        else { Remove-Item $StateFile -Force -ErrorAction SilentlyContinue }
    }
} finally {
    Remove-Item -Path $script:__offlineDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
if ($script:failures -gt 0) {
    Write-Host "$($script:failures) test(s) FAILED"
    exit 1
}
Write-Host "All LAN script safety tests passed."

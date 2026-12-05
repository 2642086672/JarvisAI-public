<#
.SYNOPSIS
    Jarvis Desktop (Windows) - one-command build of the native Tauri client, mirroring
    desktop/mac/build-mac-app.sh.

.DESCRIPTION
    Stages:
      1. Tool check (cargo, npm, npx, python) and desktop\daemon\.venv create/reuse.
      2. Build the React console (desktop\web\dist) and assert dist\index.html exists.
      3. Stage the runtime resources (daemon\app, web\dist, site-packages and, with
         -EmbedPython, a portable Python) under src-tauri\target\win-stage.
         NSIS installers are sealed once built, so unlike the macOS .app (patched after the
         build) these resources must exist BEFORE `tauri build` and are declared through
         an out-of-tree --config overlay. tauri.conf.json stays untouched (Mac-safe).
      4. Build the Tauri Windows bundle (`tauri build --bundles nsis`) and copy the staged
         resources next to target\release\jarvis-desktop.exe so the bare exe also runs.
      5. Isolated smoke test (mandatory gate, like step 5 of the Mac script): run the staged
         backend from %TEMP%\jarvis-bundle-smoke on port 17899, completely apart from the real
         %USERPROFILE%\.jarvis-desktop, and require GET /api/v1/health = 200 and GET / to be
         real HTML without "not_built". The process tree is killed with taskkill /T /F.
      6. Print artifact paths, sizes and SHA256.

    The control-console token is never printed; only its location is mentioned elsewhere.

.PARAMETER SkipInstall
    Reuse what is already on disk: skip `npm install` when node_modules exists, skip pip
    installs into the venv and reuse an already staged site-packages.

.PARAMETER LanSmoke
    Run the smoke test a second time in LAN mode (JARVIS_DESKTOP_ALLOW_LAN=1, bound to
    0.0.0.0) and also probe the machine's first private IPv4 address.

.PARAMETER EmbedPython
    Download the official Python embeddable zip matching the build interpreter into
    resources\python so the target machine needs no Python. The ._pth file is rewritten
    because embeddable Python ignores PYTHONPATH.

.PARAMETER SmokeOnly
    Stop after stage 5 (skip the slow Tauri/Rust build). Useful while iterating on resources.

.PARAMETER SkipTauri
    Alias of -SmokeOnly kept for readability in CI logs.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\desktop\win\build-win-app.ps1
.EXAMPLE
    .\build-win-app.ps1 -SkipInstall -LanSmoke
#>
[CmdletBinding()]
param(
    [switch]$SkipInstall,
    [switch]$LanSmoke,
    [switch]$EmbedPython,
    [switch]$SmokeOnly,
    [switch]$SkipTauri
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($SkipTauri) { $SmokeOnly = $true }

# ------------------------------------------------------------------ presentation
function Say([string]$Message) { Write-Host "[build-win-app] $Message" -ForegroundColor Cyan }
function Warn([string]$Message) { Write-Host "[build-win-app] $Message" -ForegroundColor Yellow }
function Die([string]$Message) { Write-Host "[build-win-app] $Message" -ForegroundColor Red; exit 1 }

# Run a native command without PowerShell 5.1 turning its stderr output into errors.
function Invoke-Native {
    param([string]$File, [string[]]$Arguments, [string]$What)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $File @Arguments
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { Die "$What failed (exit code $code)" }
}

# Loopback calls must never travel through a system proxy (Clash/v2ray answer 502 for them).
[System.Net.WebRequest]::DefaultWebProxy = New-Object System.Net.WebProxy

# --------------------------------------------------------------------------- layout
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DesktopDir = Split-Path -Parent $ScriptDir
$DaemonDir = Join-Path $DesktopDir 'daemon'
$WebDir = Join-Path $DesktopDir 'web'
$TauriDir = Join-Path $DesktopDir 'src-tauri'
$StageDir = Join-Path $TauriDir 'target\win-stage'
$CacheDir = Join-Path $TauriDir 'target\win-stage-cache'
$ReleaseDir = Join-Path $TauriDir 'target\release'
$NsisDir = Join-Path $ReleaseDir 'bundle\nsis'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$SmokePort = 17899
$SmokeHome = Join-Path $env:TEMP 'jarvis-bundle-smoke'

# ------------------------------------------------------------ 1. tools and venv
Say '1/6 checking tools ...'
foreach ($tool in @('cargo', 'npm.cmd', 'npx.cmd')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Die "$tool not found. Install Rust (https://rustup.rs) and Node.js 20+ first."
    }
}

function Resolve-Python {
    $py = Get-Command 'py' -ErrorAction SilentlyContinue
    if ($py) { return @{ File = $py.Source; Args = @('-3') } }
    $python = Get-Command 'python' -ErrorAction SilentlyContinue
    if ($python -and ($python.Source -notmatch '\\Microsoft\\WindowsApps\\')) { return @{ File = $python.Source; Args = @() } }
    Die 'python not found. Install Python 3.9+ (3.11/3.12 recommended) and tick "Add to PATH".'
}

$SysPy = Resolve-Python
$VenvPy = Join-Path $DaemonDir '.venv\Scripts\python.exe'
if (-not (Test-Path $VenvPy)) {
    Say 'creating desktop\daemon\.venv ...'
    Invoke-Native $SysPy.File ($SysPy.Args + @('-m', 'venv', (Join-Path $DaemonDir '.venv'))) 'venv creation'
}
if (-not (Test-Path $VenvPy)) { Die "missing $VenvPy" }

# The interpreter that actually runs outside the venv; the smoke test uses it so nothing
# installed in the venv can mask a missing dependency in the staged site-packages.
$BasePrefix = (& $VenvPy -c 'import sys;print(sys.base_prefix)').Trim()
$BasePy = Join-Path $BasePrefix 'python.exe'
if (-not (Test-Path $BasePy)) { Die "base interpreter not found at $BasePy" }
$PyVersion = (& $VenvPy -c 'import sys;print(sys.version.split()[0])').Trim()
Say "python $PyVersion ($BasePy)"

# ------------------------------------------------------------------ 2. web console
Say '2/6 building the console (desktop\web\dist) ...'
Push-Location $WebDir
try {
    if ((-not $SkipInstall) -or (-not (Test-Path (Join-Path $WebDir 'node_modules')))) {
        Invoke-Native 'npm.cmd' @('install', '--no-audit', '--no-fund') 'npm install'
    }
    Invoke-Native 'npm.cmd' @('run', 'build') 'npm run build'
} finally {
    Pop-Location
}
if (-not (Test-Path (Join-Path $WebDir 'dist\index.html'))) { Die "desktop\web\dist\index.html was not produced" }

# ------------------------------------------------------- 3. stage runtime resources
Say '3/6 staging runtime resources ...'
$StageSite = Join-Path $StageDir 'site-packages'
$KeepSite = $SkipInstall -and (Test-Path (Join-Path $StageSite 'fastapi'))
foreach ($name in @('daemon', 'web', 'python')) {
    $path = Join-Path $StageDir $name
    if (Test-Path $path) { Remove-Item -Recurse -Force $path }
}
if ((-not $KeepSite) -and (Test-Path $StageSite)) { Remove-Item -Recurse -Force $StageSite }
New-Item -ItemType Directory -Force -Path (Join-Path $StageDir 'daemon'), (Join-Path $StageDir 'web') | Out-Null

Copy-Item -Recurse -Force (Join-Path $DaemonDir 'app') (Join-Path $StageDir 'daemon\app')
Copy-Item -Recurse -Force (Join-Path $WebDir 'dist') (Join-Path $StageDir 'web\dist')

if (-not $KeepSite) {
    New-Item -ItemType Directory -Force -Path $StageSite | Out-Null
    # Same pins as build-mac-app.sh. --only-binary=:all: guarantees no compiler is needed on
    # the target machine and that the staged wheels match the interpreter we smoke-test with.
    Invoke-Native $VenvPy @(
        '-m', 'pip', 'install', '--no-cache-dir', '--disable-pip-version-check',
        '--target', $StageSite, '--only-binary=:all:',
        'fastapi>=0.110,<1.0', 'uvicorn>=0.27,<1.0', 'cryptography>=42,<50', 'segno>=1.5,<2', 'httpx>=0.27,<1.0'
    ) 'pip install (site-packages)'
}

if ($EmbedPython) {
    Say "downloading embeddable Python $PyVersion ..."
    New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
    $zip = Join-Path $CacheDir "python-$PyVersion-embed-amd64.zip"
    if (-not (Test-Path $zip)) {
        $url = "https://www.python.org/ftp/python/$PyVersion/python-$PyVersion-embed-amd64.zip"
        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
        } catch {
            if (Test-Path $zip) { Remove-Item -Force $zip }
            Die "could not download $url : $($_.Exception.Message)"
        }
    }
    $PyStage = Join-Path $StageDir 'python'
    Expand-Archive -Path $zip -DestinationPath $PyStage -Force
    $pth = Get-ChildItem -Path $PyStage -Filter 'python*._pth' | Select-Object -First 1
    if (-not $pth) { Die 'the embeddable Python has no python*._pth file' }
    $zipName = [IO.Path]::GetFileNameWithoutExtension($pth.Name).Replace('._pth', '')
    # Embeddable Python ignores PYTHONPATH and the working directory whenever a ._pth file
    # exists, so the daemon package and site-packages must be listed here (paths are
    # relative to this file).
    $pthText = "$zipName.zip`n.`n../site-packages`n../daemon`n"
    [System.IO.File]::WriteAllText($pth.FullName, $pthText, $Utf8NoBom)
    $BasePy = Join-Path $PyStage 'python.exe'
    Say 'embedded Python staged (the app will not need a system Python)'
}

Get-ChildItem -Path (Join-Path $StageDir 'daemon'), $StageSite -Recurse -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.PSIsContainer -and $_.Name -eq '__pycache__' } |
    ForEach-Object { Remove-Item -Recurse -Force $_.FullName -ErrorAction SilentlyContinue }
Get-ChildItem -Path (Join-Path $StageDir 'daemon'), $StageSite -Recurse -Force -Include '*.pyc', '*.pyo' -ErrorAction SilentlyContinue |
    Remove-Item -Force -ErrorAction SilentlyContinue

# ----------------------------------------------------------------- smoke test (5)
function Stop-Tree([int]$ProcessId) {
    if ($ProcessId -gt 0) {
        & taskkill.exe /PID $ProcessId /T /F 2>&1 | Out-Null
    }
}

function Invoke-Smoke {
    param([string]$Label, [bool]$Lan)

    if (Test-Path $SmokeHome) { Remove-Item -Recurse -Force $SmokeHome -ErrorAction SilentlyContinue }
    New-Item -ItemType Directory -Force -Path $SmokeHome | Out-Null
    $out = Join-Path $SmokeHome 'stdout.log'
    $err = Join-Path $SmokeHome 'stderr.log'
    $saved = @{}
    $vars = @{
        'PYTHONPATH'                = "$StageSite"
        'JARVIS_DESKTOP_HOME'       = $SmokeHome
        'JARVIS_DESKTOP_PORT'       = "$SmokePort"
        'PYTHONUNBUFFERED'          = '1'
        'PYTHONUTF8'                = '1'
        'PYTHONIOENCODING'          = 'utf-8'
        'JARVIS_DESKTOP_BIND_HOST'  = $(if ($Lan) { '0.0.0.0' } else { '127.0.0.1' })
        'JARVIS_DESKTOP_ALLOW_LAN'  = $(if ($Lan) { '1' } else { $null })
    }
    foreach ($key in $vars.Keys) {
        $saved[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $vars[$key], 'Process')
    }

    $proc = $null
    try {
        Say "5/6 isolated smoke test ($Label, port $SmokePort) ..."
        $proc = Start-Process -FilePath $BasePy -ArgumentList @('-m', 'app') `
            -WorkingDirectory (Join-Path $StageDir 'daemon') -WindowStyle Hidden `
            -RedirectStandardOutput $out -RedirectStandardError $err -PassThru

        $ok = $false
        for ($i = 0; $i -lt 80; $i++) {
            if ($proc.HasExited) { break }
            try {
                $r = Invoke-WebRequest -Uri "http://127.0.0.1:$SmokePort/api/v1/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
                if ($r.StatusCode -eq 200) { $ok = $true; break }
            } catch {
                Start-Sleep -Milliseconds 250
            }
        }
        if (-not $ok) {
            foreach ($log in @($out, $err)) {
                if (Test-Path $log) { Get-Content $log -Tail 40 | ForEach-Object { Write-Host "    $_" } }
            }
            Die "smoke test failed ($Label): /api/v1/health did not answer 200"
        }

        $root = Invoke-WebRequest -Uri "http://127.0.0.1:$SmokePort/" -UseBasicParsing -TimeoutSec 4
        if ($root.Content -match 'not_built') { Die "smoke test failed ($Label): the backend returned the not_built placeholder instead of the console" }
        if ($root.Content -notmatch '(?i)<html') { Die "smoke test failed ($Label): GET / did not return an HTML page" }

        if ($Lan) {
            $lanIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' } |
                Select-Object -First 1 -ExpandProperty IPAddress
            if ($lanIp) {
                $lr = Invoke-WebRequest -Uri "http://${lanIp}:$SmokePort/api/v1/health" -UseBasicParsing -TimeoutSec 4
                if ($lr.StatusCode -ne 200) { Die "smoke test failed ($Label): LAN address $lanIp did not answer 200" }
                Say "LAN probe OK via $lanIp"
            } else {
                Warn 'no private IPv4 address found; LAN probe skipped (loopback health still passed)'
            }
        }
        Say "smoke test passed ($Label)."
    } finally {
        if ($proc) { Stop-Tree $proc.Id }
        foreach ($key in $saved.Keys) { [Environment]::SetEnvironmentVariable($key, $saved[$key], 'Process') }
        for ($i = 0; $i -lt 5; $i++) {
            Start-Sleep -Milliseconds 300
            Remove-Item -Recurse -Force $SmokeHome -ErrorAction SilentlyContinue
            if (-not (Test-Path $SmokeHome)) { break }
        }
    }
}

# The smoke test is the gate: run it before spending minutes in the Rust build, so a broken
# resource set fails fast. It runs again from the final layout for the Tauri path below.
Invoke-Smoke -Label 'staged resources' -Lan $false
if ($LanSmoke) { Invoke-Smoke -Label 'staged resources, LAN mode' -Lan $true }

if ($SmokeOnly) {
    Say "smoke-only run finished; staged resources are in $StageDir"
    exit 0
}

# ------------------------------------------------------------------ 4. tauri build
Say '4/6 building the Tauri Windows bundle (first build takes several minutes) ...'
$stageFwd = $StageDir.Replace('\', '/')
$resources = [ordered]@{}
$resources["$stageFwd/daemon"] = 'daemon'
$resources["$stageFwd/web"] = 'web'
$resources["$stageFwd/site-packages"] = 'site-packages'
if ($EmbedPython) { $resources["$stageFwd/python"] = 'python' }
$overlay = [ordered]@{ bundle = [ordered]@{ resources = $resources } }
$overlayPath = Join-Path $StageDir 'tauri.win.conf.json'
[System.IO.File]::WriteAllText($overlayPath, ($overlay | ConvertTo-Json -Depth 6), $Utf8NoBom)

Push-Location $TauriDir
try {
    Invoke-Native 'npx.cmd' @('--yes', '@tauri-apps/cli@^2', 'build', '--bundles', 'nsis', '--config', $overlayPath) 'tauri build'
} finally {
    Pop-Location
}

$Exe = Join-Path $ReleaseDir 'jarvis-desktop.exe'
if (-not (Test-Path $Exe)) { Die "missing $Exe" }
$Installer = Get-ChildItem -Path $NsisDir -Filter '*.exe' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $Installer) { Die "no NSIS installer found in $NsisDir" }

# Also lay the resources next to the bare exe so it is runnable without installing.
foreach ($name in @('daemon', 'web', 'site-packages', 'python')) {
    $src = Join-Path $StageDir $name
    $dst = Join-Path $ReleaseDir $name
    if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
    if (Test-Path $src) { Copy-Item -Recurse -Force $src $dst }
}

# ------------------------------------------------------ 5b. smoke from final layout
$StageDirOriginal = $StageDir
$StageDir = $ReleaseDir
$StageSite = Join-Path $ReleaseDir 'site-packages'
if (-not (Test-Path (Join-Path $ReleaseDir 'daemon\app\__main__.py'))) { Die 'the release layout has no daemon\app' }
Invoke-Smoke -Label 'release layout next to jarvis-desktop.exe' -Lan $false
$StageDir = $StageDirOriginal

# --------------------------------------------------------------------- 6. summary
Say '6/6 done.'
foreach ($item in @($Exe, $Installer.FullName)) {
    $file = Get-Item $item
    $hash = (Get-FileHash -Algorithm SHA256 -Path $file.FullName).Hash
    Write-Host ("  {0}`n    {1:N1} MB  sha256={2}" -f $file.FullName, ($file.Length / 1MB), $hash)
}
Say 'The installer is unsigned: SmartScreen will warn on first run until it is code-signed.'

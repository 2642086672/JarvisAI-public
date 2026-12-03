# JME startup script (Windows PowerShell).
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
#
# Checks Python, creates the virtual environment, installs dependencies,
# then starts the FastAPI service on 127.0.0.1.
#
# NOTE: This script no longer triggers database initialization or migrations.
#       Schema/index creation is intentionally excluded (main.py starts with
#       zero database connections).

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvDir = Join-Path $ProjectRoot ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"

Set-Location $ProjectRoot
Write-Host "[JME] Project root: $ProjectRoot"

# --- 1. Locate Python -------------------------------------------------------
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    Write-Error "Python was not found on PATH. Install Python 3.12 or newer."
    exit 1
}
$pythonVersion = (& python -c "import sys; print('%d.%d.%d' % sys.version_info[:3])").Trim()
Write-Host "[JME] System Python: $pythonVersion"

# --- 2. Create the virtual environment on first run -------------------------
if (-not (Test-Path $VenvPython)) {
    Write-Host "[JME] Creating virtual environment in $VenvDir"
    & python -m venv $VenvDir
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to create the virtual environment."; exit 1 }
}

# --- 3. Install dependencies ------------------------------------------------
Write-Host "[JME] Installing dependencies..."
& $VenvPython -m pip install --upgrade pip -q
& $VenvPython -m pip install -r (Join-Path $ProjectRoot "requirements.txt") -q
if ($LASTEXITCODE -ne 0) { Write-Error "Dependency installation failed."; exit 1 }

# --- 4. Show the API token --------------------------------------------------
$tokenFile = Join-Path $ProjectRoot "data\.jme_token"
if ($env:JME_API_TOKEN) {
    Write-Host "[JME] API token (from JME_API_TOKEN): $env:JME_API_TOKEN"
} elseif (Test-Path $tokenFile) {
    $token = (Get-Content $tokenFile -Raw).Trim()
    Write-Host "[JME] API token (from data\.jme_token): $token"
} else {
    Write-Host "[JME] API token will be generated into data\.jme_token on first start."
}

# --- 5. Start the service ---------------------------------------------------
Write-Host "[JME] Starting FastAPI service. Press Ctrl+C to stop."
& $VenvPython -m app

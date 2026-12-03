# Create a consistent SQLite backup of the JME database.
#   powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1
#   powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1 -o D:\backups\jme.db

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Virtual environment not found. Run scripts\start.ps1 first."
    exit 1
}

Set-Location $ProjectRoot
& $VenvPython (Join-Path $PSScriptRoot "backup_db.py") @args
exit $LASTEXITCODE

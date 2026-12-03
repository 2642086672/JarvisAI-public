# Verify and restore a JME database backup.
#   powershell -ExecutionPolicy Bypass -File .\scripts\restore.ps1 backups\jme-20261110-190000.db --dry-run
#   powershell -ExecutionPolicy Bypass -File .\scripts\restore.ps1 backups\jme-20261110-190000.db --force

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Virtual environment not found. Run scripts\start.ps1 first."
    exit 1
}

Set-Location $ProjectRoot
& $VenvPython (Join-Path $PSScriptRoot "restore_db.py") @args
exit $LASTEXITCODE

# Export JME memories to JSON.
#   powershell -ExecutionPolicy Bypass -File .\scripts\export.ps1
#   powershell -ExecutionPolicy Bypass -File .\scripts\export.ps1 -o exports\jme.json -memory-type PROJECT -status ACTIVE

$ErrorActionPreference = "Stop"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Virtual environment not found. Run scripts\start.ps1 first."
    exit 1
}

Set-Location $ProjectRoot
& $VenvPython (Join-Path $PSScriptRoot "export_memories.py") @args
exit $LASTEXITCODE

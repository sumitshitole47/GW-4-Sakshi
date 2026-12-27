# SAKSHI (साक्षी) One-Click Launcher for Windows PowerShell
$ErrorActionPreference = "Stop"

$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$VenvDir = Join-Path $BackendDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$RequirementsPath = Join-Path $BackendDir "requirements.txt"
$NodeModulesDir = Join-Path $FrontendDir "node_modules"

Write-Host "=== SAKSHI (Bharat Trust Log) Launcher ===" -ForegroundColor Cyan

# 1. Verify / bootstrap Python virtual environment
if (-not (Test-Path $VenvPython)) {
    Write-Host "[1/4] Creating Python virtual environment at backend\.venv..." -ForegroundColor Yellow
    if (Get-Command py -ErrorAction SilentlyContinue) {
        & py -3 -m venv $VenvDir
    } elseif (Get-Command python -ErrorAction SilentlyContinue) {
        & python -m venv $VenvDir
    } else {
        throw "Python 3 was not found on PATH. Please install Python 3.12+ and re-run start.ps1."
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $VenvPython)) {
        throw "Failed to create virtual environment at $VenvDir."
    }

    Write-Host "[2/4] Installing backend dependencies from requirements.txt..." -ForegroundColor Yellow
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -r $RequirementsPath
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to install backend dependencies."
    }
} else {
    Write-Host "[1/4] Python venv verified: backend\.venv\Scripts\python.exe" -ForegroundColor Green
}

# 2. Verify / bootstrap frontend dependencies
if (-not (Test-Path $NodeModulesDir)) {
    Write-Host "[3/4] Installing frontend dependencies (npm install)..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        & npm install
        if ($LASTEXITCODE -ne 0) {
            throw "npm install failed."
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[3/4] Frontend node_modules verified." -ForegroundColor Green
}

# 3. Launch FastAPI backend and Next.js frontend in two clean PowerShell windows
Write-Host "[4/4] Starting FastAPI backend and Next.js frontend..." -ForegroundColor Cyan

Start-Process -FilePath "powershell.exe" -WorkingDirectory $BackendDir -ArgumentList @(
    "-NoExit",
    "-Command",
    "Write-Host 'SAKSHI Backend (FastAPI)' -ForegroundColor Cyan; & '.\.venv\Scripts\python.exe' -m uvicorn api.main:app --host 127.0.0.1 --port 8000"
)

Start-Process -FilePath "powershell.exe" -WorkingDirectory $FrontendDir -ArgumentList @(
    "-NoExit",
    "-Command",
    "Write-Host 'SAKSHI Frontend (Next.js)' -ForegroundColor Green; npm run dev"
)

Write-Host ""
Write-Host "SAKSHI is launching in two PowerShell windows:" -ForegroundColor Green
Write-Host "  App:      http://localhost:3000" -ForegroundColor White
Write-Host "  API Docs: http://127.0.0.1:8000/docs" -ForegroundColor White
Write-Host ""

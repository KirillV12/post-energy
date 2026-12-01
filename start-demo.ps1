param([int]$Port = 8000, [switch]$FreshData)

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $runtime = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
    if (-not (Test-Path -LiteralPath $runtime)) {
        if (Get-Command py -ErrorAction SilentlyContinue) {
            py -3 -m venv .venv
        } else {
            python -m venv .venv
        }
        if ($LASTEXITCODE -ne 0) { throw 'CPython 3.11 or newer is required.' }
    }
    & $runtime -c 'import fastapi, uvicorn, gigachat, dotenv, python_multipart, openpyxl'
    if ($LASTEXITCODE -ne 0) {
        & $runtime -m ensurepip
        if ($LASTEXITCODE -ne 0) { throw 'Could not prepare pip in .venv.' }
        & $runtime -m pip install -r requirements.txt
        if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
    }
    if (-not (Test-Path -LiteralPath 'frontend/node_modules/.bin/vite.cmd')) {
        npm.cmd --prefix frontend ci
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
    }
    npm.cmd --prefix frontend run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    if ($FreshData) {
        $env:POST_ENERGY_DB = Join-Path ([IO.Path]::GetTempPath()) "post-energy-$([guid]::NewGuid()).sqlite"
    }
    & $runtime -m uvicorn backend.app.main:app --host 127.0.0.1 --port $Port
    exit $LASTEXITCODE
} finally {
    Pop-Location
}

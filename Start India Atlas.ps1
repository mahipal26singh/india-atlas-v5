$ErrorActionPreference = 'Stop'
$port = 8768
$env:INDIA_ATLAS_PORT = "$port"
$url = "http://127.0.0.1:$port/index.html"
$folder = $PSScriptRoot

function Get-DiskCodeMtime {
    $maxT = 0
    foreach ($fn in @('server.py', 'atlas_db.py', 'atlas_importer.py')) {
        $p = Join-Path $folder $fn
        if (Test-Path $p) {
            $t = [int]([DateTimeOffset](Get-Item $p).LastWriteTimeUtc).ToUnixTimeSeconds()
            if ($t -gt $maxT) { $maxT = $t }
        }
    }
    return $maxT
}

function Test-AtlasHealth {
    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 2 -UseBasicParsing
        if ($resp.StatusCode -ne 200) { return $false }
        $data = $resp.Content | ConvertFrom-Json
        $diskT = Get-DiskCodeMtime
        if (-not $data.code_mtime -or [int]$data.code_mtime -lt $diskT) {
            return 'stale'
        }
        return $true
    } catch {
        return $false
    }
}

function Find-PythonWithDeps {
    $candidates = @()
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
    if ($pyCmd) { $candidates += ,@($pyCmd.Source, @()) }
    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) { $candidates += ,@($pyLauncher.Source, @('-3')) }

    if ($candidates.Count -eq 0) {
        throw 'Python was not found. Install Python 3.10+, then double-click Open India Atlas.bat again.'
    }

    # Prefer an interpreter that already has Flask and openpyxl installed
    foreach ($c in $candidates) {
        & $c[0] @($c[1]) -c "import flask, openpyxl" 2>$null
        if ($LASTEXITCODE -eq 0) {
            return $c
        }
    }

    # Otherwise install minimal dependencies into the first available Python
    $chosen = $candidates[0]
    Write-Host 'Installing required Python dependencies (Flask, openpyxl)...' -ForegroundColor Cyan
    & $chosen[0] @($chosen[1]) -m pip install -r (Join-Path $folder 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Failed to install Flask / openpyxl.' }
    return $chosen
}

try {
    $health = Test-AtlasHealth
    if ($health -eq 'stale') {
        $staleServers = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.CommandLine -match 'server\.py' -and $_.CommandLine -match [regex]::Escape($folder)
        }
        foreach ($proc in $staleServers) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        }
        if ($staleServers) { Start-Sleep -Milliseconds 400 }
        $health = Test-AtlasHealth
    }

    if ($health -ne $true) {
        # If an older static http.server from V1/V2 is holding port 8766, stop it cleanly
        $oldServers = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.CommandLine -match 'http\.server' -and $_.CommandLine -match "$port"
        }
        foreach ($proc in $oldServers) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        }
        if ($oldServers) { Start-Sleep -Milliseconds 300 }

        $pyInfo = Find-PythonWithDeps
        $python = $pyInfo[0]
        $prefix = $pyInfo[1]
        $serverScript = Join-Path $folder 'server.py'
        $quotedScript = '"' + $serverScript + '"'
        $procArgs = $prefix + @($quotedScript)
        Start-Process -FilePath $python -ArgumentList $procArgs -WorkingDirectory $folder -WindowStyle Hidden

        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            Start-Sleep -Milliseconds 300
            if ((Test-AtlasHealth) -eq $true) { break }
        }
        if ((Test-AtlasHealth) -ne $true) {
            throw "The India Atlas server did not respond on http://127.0.0.1:$port. Check if another program is using port $port."
        }
    }

    Start-Process $url
} catch {
    Write-Host "India Atlas could not be opened: $($_.Exception.Message)" -ForegroundColor Red
    Read-Host 'Press Enter to close'
}

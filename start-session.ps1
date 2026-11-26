# Starts a PetCam session: MediaMTX, the API (which serves the web app) and, once it exists, the
# detector. Keeps the laptop awake while it runs. Stop it with Ctrl+C or by closing this window:
# every process shares this console, so they all stop with it (the API then sends "PetCam stopped").

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# Keep Windows awake only while this script runs; nothing in the power settings is changed.
Add-Type -Namespace PetCam -Name Power -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
'@
$ES_CONTINUOUS = [uint32]'0x80000000'
$ES_SYSTEM_REQUIRED = [uint32]'0x00000001'
[void][PetCam.Power]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED)

$started = @()
try {
    if (-not (Test-Path "$root\web\dist\index.html")) {
        Write-Host 'Building the web app (first run only)...'
        Push-Location "$root\web"; pnpm build; Pop-Location
    }

    # IP Webcam asks for a login. It lives in .env, never in mediamtx.yml (which is committed), so
    # add it to the camera address here and hand it to MediaMTX through its MTX_* override.
    $envFile = @{}
    if (Test-Path "$root\.env") {
        Get-Content "$root\.env" | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$' } |
            ForEach-Object { $envFile[$Matches[1]] = $Matches[2].Trim().Trim('"', "'") }
    }
    if ($envFile['PETCAM_CAMERA_USER'] -and $envFile['PETCAM_CAMERA_PASSWORD']) {
        $source = (Select-String -Path "$root\media\mediamtx.yml" -Pattern '^\s*source:\s*rtsp://(\S+)').Matches[0].Groups[1].Value
        $login = [uri]::EscapeDataString($envFile['PETCAM_CAMERA_USER']) + ':' +
            [uri]::EscapeDataString($envFile['PETCAM_CAMERA_PASSWORD'])
        $env:MTX_PATHS_DOG_SOURCE = "rtsp://$login@$source"
    } else {
        Write-Host 'No camera login in .env (PETCAM_CAMERA_USER, PETCAM_CAMERA_PASSWORD): connecting without one.'
    }

    Write-Host 'Starting MediaMTX...'
    $started += Start-Process -FilePath "$root\media\bin\mediamtx.exe" -ArgumentList 'mediamtx.yml' `
        -WorkingDirectory "$root\media" -NoNewWindow -PassThru

    Write-Host 'Starting the API...'
    $started += Start-Process -FilePath 'node' -ArgumentList '--env-file-if-exists=../.env', 'src/main.ts' `
        -WorkingDirectory "$root\events-api" -NoNewWindow -PassThru

    if (Test-Path "$root\detector\pyproject.toml") {
        Write-Host 'Starting the detector...'
        $started += Start-Process -FilePath 'uv' -ArgumentList 'run', 'petcam-detector' `
            -WorkingDirectory "$root\detector" -NoNewWindow -PassThru
    } else {
        Write-Host 'Detector not built yet, so it is not started.'
    }

    Write-Host ''
    Write-Host 'PetCam is running. Web app: http://127.0.0.1:3000'
    Write-Host 'Close this window or press Ctrl+C to stop.'
    while ($true) {
        $gone = $started | Where-Object { $_.HasExited }
        if ($gone) {
            Write-Host "A PetCam process stopped (exit code $($gone[0].ExitCode)). Stopping the session."
            break
        }
        Start-Sleep -Seconds 2
    }
} finally {
    # Ctrl+C reaches every process in this console; this only cleans up any that are still running.
    Start-Sleep -Seconds 3
    $started | Where-Object { -not $_.HasExited } | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    [void][PetCam.Power]::SetThreadExecutionState($ES_CONTINUOUS)
    # Don't leave the camera login in this terminal's environment after the session.
    Remove-Item Env:MTX_PATHS_DOG_SOURCE -ErrorAction SilentlyContinue
}

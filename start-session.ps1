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

    $envFile = @{}
    if (Test-Path "$root\.env") {
        Get-Content "$root\.env" | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)$' } |
            ForEach-Object { $envFile[$Matches[1]] = $Matches[2].Trim().Trim('"', "'") }
    }

    # The phone's address and IP Webcam's login live in .env, never in the committed
    # mediamtx.yml: put them together here and hand them to MediaMTX through its MTX_* override.
    $camera = $envFile['PETCAM_CAMERA_URL']
    if (-not ($camera -match '^rtsp://(.+)$')) {
        Write-Host 'Set PETCAM_CAMERA_URL in .env to the phone''s stream, e.g. rtsp://192.168.1.197:8080/h264_opus.sdp'
        return
    }
    $cameraAddress = $Matches[1]
    if ($envFile['PETCAM_CAMERA_USER'] -and $envFile['PETCAM_CAMERA_PASSWORD']) {
        $login = [uri]::EscapeDataString($envFile['PETCAM_CAMERA_USER']) + ':' +
            [uri]::EscapeDataString($envFile['PETCAM_CAMERA_PASSWORD'])
        $env:MTX_PATHS_DOG_SOURCE = "rtsp://$login@$cameraAddress"
    } else {
        Write-Host 'No camera login in .env (PETCAM_CAMERA_USER, PETCAM_CAMERA_PASSWORD): connecting without one.'
        $env:MTX_PATHS_DOG_SOURCE = $camera
    }

    # With Tailscale set up (setup-tailscale.ps1), every device opens PetCam at the laptop's
    # Tailscale address: tell the API where live view and footage are there, unless .env says so.
    $remote = $null
    $tailscaleState = $null
    $tailscale = @("$env:ProgramFiles\Tailscale\tailscale.exe", (Get-Command tailscale -ErrorAction SilentlyContinue).Source) |
        Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if ($tailscale) {
        try {
            $tailscaleState = ((& $tailscale status --json) -join "`n" | ConvertFrom-Json).BackendState
            $serve = (& $tailscale serve status --json) -join "`n"
            if ($tailscaleState -eq 'Running' -and $serve -match '127\.0\.0\.1:3000') {
                $remote = 'https://' + ((& $tailscale status --json) -join "`n" | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
            }
        } catch {
            $remote = $null
        }
    }
    $setForApi = @()
    if ($remote) {
        foreach ($pair in @(@('PETCAM_LIVE_URL', '/dog/'), @('PETCAM_PLAYBACK_URL', "$remote/playback"))) {
            if (-not $envFile[$pair[0]]) {
                Set-Item "Env:$($pair[0])" $pair[1]
                $setForApi += $pair[0]
            }
        }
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
    if ($remote) {
        Write-Host "PetCam is running. Open $remote"
        Write-Host '(on this laptop too, and on any phone or computer in your tailnet)'
    } else {
        Write-Host 'PetCam is running. Web app: http://127.0.0.1:3000 (this laptop only)'
        if ($tailscale -and $tailscaleState -ne 'Running') {
            Write-Host "Tailscale is not connected (state: $tailscaleState): open the Tailscale app, then start again."
        } else {
            Write-Host 'To watch from your phone, set up Tailscale once: .\setup-tailscale.ps1'
        }
    }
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
    # Don't leave the camera login, or anything else set here, in this terminal after the session.
    Remove-Item Env:MTX_PATHS_DOG_SOURCE -ErrorAction SilentlyContinue
    foreach ($name in $setForApi) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
}

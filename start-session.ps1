# Starts a PetCam session: MediaMTX, the API (which serves the web app) and, once it exists, the
# detector. Keeps the laptop awake while it runs. Stop it with Ctrl+C or by closing this window:
# every process shares this console, so they all stop with it (the API then sends "PetCam stopped").
#
#   .\start-session.ps1                  the phone's stream (PETCAM_CAMERA_URL in .env)
#   .\start-session.ps1 -FakeCamera      no phone: a test picture with the scenario sound on a loop
#                                        (detector\samples\scenario.wav: uv run petcam-scenario)
#   .\start-session.ps1 -FakeCamera -FakeCameraVideo dog.mp4   the same, with a video file's picture

param(
    [switch]$FakeCamera,
    [string]$FakeCameraVideo
)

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

    $mtxSet = @('MTX_PATHS_DOG_SOURCE')
    if ($FakeCamera) {
        # No phone: MediaMTX accepts a stream sent to it, and starts FFmpeg (restarting it if it
        # stops) to send a picture and the scenario sound on a loop. Forward slashes, because
        # MediaMTX splits the command like a Unix shell, where a backslash escapes.
        $sound = "$root\detector\samples\scenario.wav"
        if (-not (Test-Path $sound)) {
            Write-Host 'No scenario sound yet. Build it once: cd detector; uv run petcam-scenario'
            return
        }
        $ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
        if (-not $ffmpeg) {
            $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
            $ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
        }
        if (-not $ffmpeg) {
            Write-Host 'FFmpeg is needed for the fake camera: winget install Gyan.FFmpeg'
            return
        }
        if ($FakeCameraVideo) {
            $video = "-re -stream_loop -1 -i " + ((Resolve-Path $FakeCameraVideo).Path -replace '\\', '/')
        } else {
            $video = '-re -f lavfi -i testsrc2=size=1280x720:rate=15'
        }
        $env:MTX_PATHS_DOG_SOURCE = 'publisher'
        $env:MTX_PATHS_DOG_RUNONINIT = (($ffmpeg -replace '\\', '/') + " -hide_banner -loglevel warning $video " +
            "-re -stream_loop -1 -i $($sound -replace '\\', '/') -map 0:v -map 1:a " +
            '-c:v libx264 -preset veryfast -tune zerolatency -pix_fmt yuv420p -g 30 -b:v 1500k ' +
            '-c:a libopus -b:a 64k -ar 48000 -ac 1 -f rtsp -rtsp_transport tcp rtsp://127.0.0.1:8554/dog')
        $env:MTX_PATHS_DOG_RUNONINITRESTART = 'yes'
        $mtxSet += 'MTX_PATHS_DOG_RUNONINIT', 'MTX_PATHS_DOG_RUNONINITRESTART'
        Write-Host 'Fake camera: test picture and scenario sound instead of the phone.'
        Write-Host 'Alerts go out as usual: a crash about every 3 minutes, barking every 10.'
    }

    if (-not $FakeCamera) {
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
    foreach ($name in $mtxSet) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
    foreach ($name in $setForApi) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
}

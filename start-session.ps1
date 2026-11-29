# Starts a PetCam session: MediaMTX, the API (which serves the web app) and, once it exists, the
# detector. Keeps the laptop awake while it runs. Stop it with Ctrl+C or by closing this window:
# every process shares this console, so they all stop with it (the API then sends "PetCam stopped").
#
#   .\start-session.ps1                  the phone's stream (PETCAM_CAMERA_URL in .env)
#   .\start-session.ps1 -FakeCamera      no phone: a test picture with the scenario sound on a loop
#                                        (detector\samples\scenario.wav: uv run petcam-scenario)
#   .\start-session.ps1 -FakeCamera -FakeCameraVideo dog.mp4   the same, with a video file's picture
#   .\start-session.ps1 -Plain          what "Start PetCam" runs: a few plain lines instead of the
#                                        logs, which go to logs\<date-time>\; opens the web app

param(
    [switch]$FakeCamera,
    [string]$FakeCameraVideo,
    [switch]$Plain,
    # With -Plain: the web app page to open, e.g. "phone" for the QR code (setup's last step).
    [string]$Page
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = $PSScriptRoot
Import-Module "$root\scripts\PetCam.psm1" -Force

function Stop-WithMessage([string]$message) {
    Write-Host $message
    if ($Plain) { [void](Read-Host 'Press Enter to close') }
}

if ($Plain) {
    $Host.UI.RawUI.WindowTitle = 'PetCam'
    $logDir = Join-Path $root ('logs\' + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
    New-Item -ItemType Directory -Force $logDir | Out-Null
    # Logs of the last two weeks are enough to see what went wrong.
    Get-ChildItem "$root\logs" -Directory | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } |
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}

# Starts one part of PetCam in this console, so closing the window or Ctrl+C stops it too. With
# -Plain its output goes to the session's log folder instead of the screen.
function Start-Part([string]$name, [string]$file, [string[]]$arguments, [string]$directory) {
    $options = @{ FilePath = $file; ArgumentList = $arguments; WorkingDirectory = $directory; NoNewWindow = $true; PassThru = $true }
    if ($Plain) {
        $options.RedirectStandardOutput = "$logDir\$name.log"
        $options.RedirectStandardError = "$logDir\$name.err.log"
    }
    Start-Process @options
}

# Keep Windows awake only while this script runs; nothing in the power settings is changed.
Add-Type -Namespace PetCam -Name Power -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
'@
$ES_CONTINUOUS = [uint32]'0x80000000'
$ES_SYSTEM_REQUIRED = [uint32]'0x00000001'
[void][PetCam.Power]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED)

$started = @()
$failed = $false
try {
    if (-not (Test-Path "$root\web\dist\index.html")) {
        Write-Host 'Building the web app (first run only)...'
        Push-Location "$root\web"; pnpm build; Pop-Location
    }

    if (-not $FakeCamera) {
        # The router may have given the phone a new address: look for it, and ask before using it.
        if ($Plain) { Write-Host 'Looking for the camera phone...' }
        $moved = Find-MovedCamera "$root\.env"
        if ($moved) {
            Write-Host "The camera phone seems to have moved to $($moved.Address)."
            Write-Host 'Check that IP Webcam shows this address at the bottom of its screen.'
            $answer = (Read-Host 'Use it? (Y/n)').Trim().ToLower()
            if ($answer -in '', 'y', 'yes', 't', 'tak') {
                Set-PetCamEnv "$root\.env" @{ PETCAM_CAMERA_URL = $moved.Url }
                Write-Host 'Saved.'
            }
        }
    }
    $envFile = Read-PetCamEnv "$root\.env"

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
            Stop-WithMessage 'PetCam is not set up yet: run setup.cmd first (it asks for the camera phone).'
            return
        }
        $cameraAddress = $Matches[1]
        if (-not (Test-IpWebcam ($cameraAddress -replace '/.*$', ''))) {
            Write-Host 'The camera phone does not answer. Check that it is on, on the home Wi-Fi, and that IP Webcam'
            Write-Host 'is running ("Start server"). PetCam starts anyway and keeps trying to reach it.'
        }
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
        $env:PETCAM_REMOTE_URL = $remote
        $setForApi += 'PETCAM_REMOTE_URL'
        foreach ($pair in @(@('PETCAM_LIVE_URL', '/dog/'), @('PETCAM_PLAYBACK_URL', "$remote/playback"))) {
            if (-not $envFile[$pair[0]]) {
                Set-Item "Env:$($pair[0])" $pair[1]
                $setForApi += $pair[0]
            }
        }
    }

    if ($Plain) { Write-Host 'Starting PetCam...' } else { Write-Host 'Starting MediaMTX...' }
    $started += Start-Part 'mediamtx' "$root\media\bin\mediamtx.exe" @('mediamtx.yml') "$root\media"

    if (-not $Plain) { Write-Host 'Starting the API...' }
    $started += Start-Part 'api' 'node' @('--env-file-if-exists=../.env', 'src/main.ts') "$root\events-api"

    if (-not $Plain) { Write-Host 'Starting the detector...' }
    $started += Start-Part 'detector' 'uv' @('run', 'petcam-detector') "$root\detector"

    $tailscaleOff = $tailscale -and $tailscaleState -ne 'Running'
    if ($Plain) {
        # Open the web app once the API answers.
        $appUrl = if ($remote) { $remote } else { 'http://127.0.0.1:3000' }
        if ($Page) { $appUrl += "/#$Page" }
        for ($i = 0; $i -lt 30; $i++) {
            try { [void](Invoke-WebRequest 'http://127.0.0.1:3000/health' -UseBasicParsing -TimeoutSec 2); Start-Process $appUrl; break }
            catch { Start-Sleep -Seconds 1 }
        }
        Write-Host ''
        Write-Host 'PetCam is running.'
        if ($remote) { Write-Host "On your phone: $remote" }
        if ($tailscaleOff) { Write-Host 'Tailscale is off, so your phone cannot reach PetCam: open the Tailscale app, then start PetCam again.' }
        Write-Host ''
        Write-Host 'Leave this window open. Close it to stop PetCam.'
    } else {
        Write-Host ''
        if ($remote) {
            Write-Host "PetCam is running. Open $remote"
            Write-Host '(on this laptop too, and on any phone or computer in your tailnet)'
        } else {
            Write-Host 'PetCam is running. Web app: http://127.0.0.1:3000 (this laptop only)'
            if ($tailscaleOff) {
                Write-Host "Tailscale is not connected (state: $tailscaleState): open the Tailscale app, then start again."
            } else {
                Write-Host 'To watch from your phone, set up Tailscale once: .\setup-tailscale.ps1'
            }
        }
        Write-Host 'Close this window or press Ctrl+C to stop.'
    }
    $failed = $false
    while ($true) {
        $gone = $started | Where-Object { $_.HasExited }
        if ($gone) {
            $failed = $true
            if (-not $Plain) { Write-Host "A PetCam process stopped (exit code $($gone[0].ExitCode)). Stopping the session." }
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
    if ($failed -and $Plain) {
        Stop-WithMessage ("PetCam stopped because one of its parts stopped working. Start it again from the desktop.`n" +
            "(What happened is in $logDir)")
    }
}

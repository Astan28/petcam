# Sets PetCam up on this laptop: run setup.cmd (it runs this). Every step is skipped when it is
# already done, so running it again is safe, for example to change the camera or the Discord channel.
#
#  1. Tools: Node.js, pnpm and uv, with winget
#  2. MediaMTX, checked against its checksum
#  3. PetCam's parts: installs packages, builds the web app
#  4. Settings files, from config\defaults (never overwritten)
#  5. The camera phone: found on the Wi-Fi, login tested
#  6. Discord alerts: a test message
#  7. The laptop: lid closed while plugged in, and the firewall
#  8. Tailscale, for the phone to reach PetCam from anywhere
#  9. Desktop shortcuts, then starts PetCam

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = $PSScriptRoot
$envPath = "$root\.env"
Import-Module "$root\scripts\PetCam.psm1" -Force
$Host.UI.RawUI.WindowTitle = 'PetCam setup'

function Write-Step([int]$number, [string]$title) {
    Write-Host ''
    Write-Host "[$number/9] $title" -ForegroundColor Cyan
}

function Read-YesNo([string]$question, [bool]$default = $true) {
    $hint = if ($default) { '(Y/n)' } else { '(y/N)' }
    while ($true) {
        $answer = (Read-Host "  $question $hint").Trim().ToLower()
        if (-not $answer) { return $default }
        if ($answer -in 'y', 'yes', 't', 'tak') { return $true }
        if ($answer -in 'n', 'no', 'nie') { return $false }
    }
}

function Read-Secret([string]$prompt) {
    $secure = Read-Host "  $prompt" -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

if (Test-SessionRunning $root) {
    Write-Host 'PetCam is running. Close the PetCam window first, then run the setup again.'
    [void](Read-Host 'Press Enter to close')
    exit 1
}

Write-Host 'PetCam setup' -ForegroundColor Cyan
Write-Host 'Each step is skipped when it is already done, so you can run this again at any time.'

try {
    # ------------------------------------------------------------ 1. tools
    Write-Step 1 'Tools: Node.js, pnpm and uv'
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw 'winget is missing. Install "App Installer" from the Microsoft Store, then run the setup again.'
    }
    $tools = @(
        @{ Name = 'Node.js'; Command = 'node'; Id = 'OpenJS.NodeJS.LTS' },
        @{ Name = 'pnpm'; Command = 'pnpm'; Id = 'pnpm.pnpm' },
        @{ Name = 'uv'; Command = 'uv'; Id = 'astral-sh.uv' }
    )
    foreach ($tool in $tools) {
        $found = Get-Command $tool.Command -ErrorAction SilentlyContinue
        if ($found -and $tool.Command -eq 'node') {
            # PetCam runs TypeScript directly and uses node:sqlite: Node 23.6 or newer.
            $version = [version]((& node --version).TrimStart('v'))
            if ($version -lt [version]'23.6') {
                Write-Host "  Node.js $version is too old for PetCam; installing the current LTS version."
                $found = $null
            }
        }
        if ($found) {
            Write-Host "  $($tool.Name) is there."
            continue
        }
        Write-Host "  Installing $($tool.Name)..."
        winget install --id $tool.Id --exact --silent --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE) { throw "Installing $($tool.Name) failed (winget exit code $LASTEXITCODE)." }
        Update-PathFromSystem
        if (-not (Get-Command $tool.Command -ErrorAction SilentlyContinue)) {
            throw "$($tool.Name) was installed but cannot be found yet. Close this window and run setup.cmd again."
        }
    }

    # ------------------------------------------------------------ 2. MediaMTX
    Write-Step 2 'MediaMTX (receives, records and serves the video)'
    Install-MediaMtx $root

    # ------------------------------------------------------------ 3. PetCam's parts
    Write-Step 3 "PetCam's parts (takes a few minutes the first time)"
    Install-PetCamApp $root

    # ------------------------------------------------------------ 4. settings files
    Write-Step 4 'Settings files'
    Copy-DefaultSettings $root
    Write-Host '  Alert rules, detector settings and forbidden zones are in the config folder.'

    # ------------------------------------------------------------ 5. camera
    Write-Step 5 'The camera phone'
    $saved = Read-PetCamEnv $envPath
    $keep = $false
    if ($saved['PETCAM_CAMERA_URL'] -match '^rtsp://([^/@]+)') {
        $address = $Matches[1]
        $check = Test-CameraLogin $address $saved['PETCAM_CAMERA_USER'] $saved['PETCAM_CAMERA_PASSWORD']
        if ($check -eq 'ok') {
            Write-Host "  The camera at $address works with the saved login."
            $keep = Read-YesNo 'Keep it?'
        } else {
            Write-Host "  The saved camera ($address) does not work right now; let's set it again."
        }
    }
    if (-not $keep) {
        Write-Host '  On the phone: open IP Webcam and tap "Start server". The phone must be on the same Wi-Fi.'
        $address = $null
        while (-not $address) {
            Write-Host '  Looking for the camera phone on the Wi-Fi...'
            $found = @(Find-IpWebcam)
            if ($found.Count -eq 1 -and (Read-YesNo "Found IP Webcam at $($found[0]). Use it?")) {
                $address = $found[0]
            } elseif ($found.Count -gt 1) {
                for ($i = 0; $i -lt $found.Count; $i++) { Write-Host "    $($i + 1). $($found[$i])" }
                $choice = Read-Host '  Several found. Type the number of the camera phone (Enter to look again)'
                if ($choice -match '^\d+$' -and [int]$choice -ge 1 -and [int]$choice -le $found.Count) { $address = $found[[int]$choice - 1] }
            } else {
                if ($found.Count -eq 0) { Write-Host '  Not found.' }
                $typed = (Read-Host '  Type the address IP Webcam shows at the bottom of its screen, e.g. 192.168.1.23:8080 (Enter to look again)').Trim()
                $typed = $typed -replace '^[a-z]+://', '' -replace '/.*$', ''
                if ($typed) { $address = if ($typed -match ':\d+$') { $typed } else { "${typed}:8080" } }
            }
        }
        while ($true) {
            Write-Host '  The login is the one set in IP Webcam: Connection settings > Login/password.'
            $user = (Read-Host '  Camera login').Trim()
            $password = Read-Secret 'Camera password'
            $check = Test-CameraLogin $address $user $password
            if ($check -eq 'ok') { break }
            if ($check -eq 'wrong-login') {
                Write-Host '  The phone did not accept that login. Try again.'
            } else {
                Write-Host "  The phone does not answer at $address. Is IP Webcam still running?"
                if (-not (Read-YesNo 'Try again?')) { throw 'The camera phone is needed. Run the setup again when it is running.' }
            }
        }
        Set-PetCamEnv $envPath ([ordered]@{
            PETCAM_CAMERA_URL = "rtsp://$address/h264_opus.sdp"
            PETCAM_CAMERA_USER = $user
            PETCAM_CAMERA_PASSWORD = $password
        })
        Write-Host "  Camera saved: $address" -ForegroundColor Green
        Write-Host '  Tip: give the phone a fixed address in the router; otherwise PetCam looks for it again when it moves.'
    }

    # ------------------------------------------------------------ 6. Discord
    Write-Step 6 'Discord alerts'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $webhook = (Read-PetCamEnv $envPath)['DISCORD_WEBHOOK_URL']
    $change = $true
    if ($webhook) {
        Write-Host '  Alerts are set to go to a Discord channel.'
        $change = -not (Read-YesNo 'Keep it?')
    }
    while ($change) {
        Write-Host '  In Discord: the channel''s settings (gear) > Integrations > Webhooks > New Webhook > Copy Webhook URL.'
        $typed = (Read-Host '  Paste the webhook address (Enter to skip: events are then only in the PetCam app)').Trim()
        if (-not $typed) {
            Write-Host '  Skipped: no alerts to the phone until a webhook is added here.'
            break
        }
        if ($typed -notmatch '^https://(ptb\.|canary\.)?discord(app)?\.com/api/webhooks/\d+/[\w-]+$') {
            Write-Host '  That does not look like a Discord webhook address. Try again.'
            continue
        }
        try {
            $body = @{ content = 'PetCam setup: this is a test message. Alerts will arrive here.'; allowed_mentions = @{ parse = @() } } | ConvertTo-Json
            Invoke-RestMethod $typed -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) | Out-Null
        } catch {
            Write-Host "  Discord did not accept the message ($($_.Exception.Message)). Check the address and try again."
            continue
        }
        if (Read-YesNo 'A test message was sent. Did it arrive in the Discord channel?') {
            Set-PetCamEnv $envPath @{ DISCORD_WEBHOOK_URL = $typed }
            Write-Host '  Discord alerts saved.' -ForegroundColor Green
            break
        }
    }

    # ------------------------------------------------------------ 7. the laptop
    Write-Step 7 'The laptop'
    $indexes = @(powercfg /qh SCHEME_CURRENT SUB_BUTTONS LIDACTION | Select-String '0x([0-9a-fA-F]{8})' | ForEach-Object { $_.Matches[0].Groups[1].Value })
    if ($indexes.Count -ge 1 -and [Convert]::ToInt32($indexes[0], 16) -ne 0) {
        Write-Host '  When the lid is closed, this laptop goes to sleep, and PetCam stops with it.'
        if (Read-YesNo 'Change it so that closing the lid does nothing while the laptop is plugged in? (On battery nothing changes.)') {
            powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
            powercfg /setactive SCHEME_CURRENT
            Write-Host '  Done: with the charger in, the lid can be closed while PetCam runs.' -ForegroundColor Green
        }
    } else {
        Write-Host '  Closing the lid while plugged in does not stop PetCam.'
    }

    $ruleName = 'PetCam video (MediaMTX)'
    if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) {
        Write-Host '  The firewall lets the video through.'
    } else {
        Write-Host '  Windows will now ask for permission once, so PetCam can send video to your phone.'
        $exe = "$root\media\bin\mediamtx.exe"
        # Video goes out on UDP 8189 to phones on Tailscale, a private network. On public networks
        # MediaMTX is blocked, which also keeps Windows from asking about it every session.
        $command = "New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Program '$exe' -Protocol UDP -LocalPort 8189 -Profile Private -Action Allow | Out-Null; " +
            "New-NetFirewallRule -DisplayName '$ruleName, public networks' -Direction Inbound -Program '$exe' -Profile Public -Action Block | Out-Null"
        try {
            # Encoded, because Windows PowerShell does not quote Start-Process arguments.
            $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
            Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile -EncodedCommand $encoded"
        } catch {
            Write-Host '  Permission was not given. Run the setup again to add it; without it, Windows asks when PetCam starts.'
        }
        if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) {
            Write-Host '  Firewall rule added.' -ForegroundColor Green
        }
    }

    # ------------------------------------------------------------ 8. Tailscale
    Write-Step 8 'Tailscale (your phone reaches PetCam through it, at home and away)'
    $tailscale = "$env:ProgramFiles\Tailscale\tailscale.exe"
    if (-not (Test-Path $tailscale) -and (Read-YesNo 'Tailscale is not installed. Install it now?')) {
        winget install --id Tailscale.Tailscale --exact --silent --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE) { Write-Host "  Installing Tailscale failed (winget exit code $LASTEXITCODE)." }
    }
    if (Test-Path $tailscale) {
        $state = try { ((& $tailscale status --json) -join "`n" | ConvertFrom-Json).BackendState } catch { $null }
        if ($state -ne 'Running') {
            Write-Host '  Open the Tailscale app and sign in. Use the same account on the phone (Tailscale app from the Play Store).'
            Write-Host '  Then, once, on https://login.tailscale.com/admin/dns: turn on "HTTPS Certificates".'
            [void](Read-Host '  Press Enter when Tailscale shows "Connected"')
        }
        & "$root\setup-tailscale.ps1"
        if ($LASTEXITCODE) {
            Write-Host '  Tailscale is not ready yet (see above). PetCam works on this laptop meanwhile;'
            Write-Host '  run the setup again to finish Tailscale.'
        }
    } else {
        Write-Host '  Without Tailscale, PetCam can only be watched on this laptop.'
    }

    # ------------------------------------------------------------ 9. shortcuts
    Write-Step 9 'Desktop shortcuts'
    $desktop = [Environment]::GetFolderPath('Desktop')
    $shell = New-Object -ComObject WScript.Shell
    foreach ($name in 'Start PetCam', 'Update PetCam') {
        $link = $shell.CreateShortcut("$desktop\$name.lnk")
        $link.TargetPath = "$root\$name.cmd"
        $link.WorkingDirectory = $root
        $link.IconLocation = "$root\scripts\petcam.ico,0"
        $link.Save()
    }
    Write-Host '  "Start PetCam" and "Update PetCam" are on the desktop.' -ForegroundColor Green

    Write-Host ''
    Write-Host 'PetCam is set up.' -ForegroundColor Green
    if (Read-YesNo 'Start PetCam now?') {
        # Opens on the page with the QR code for the phone.
        Start-Process "$root\Start PetCam.cmd" -ArgumentList '-Page', 'phone' -WorkingDirectory $root
    }
} catch {
    Write-Host ''
    Write-Host "Setup stopped: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Fix that, then run setup.cmd again; the steps already done are skipped.'
    [void](Read-Host 'Press Enter to close')
    exit 1
}
[void](Read-Host 'Press Enter to close')

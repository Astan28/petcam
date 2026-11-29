# One-time setup for watching PetCam from anywhere, through Tailscale. Safe to run again.
#
# Needs Tailscale installed and signed in on this laptop, with HTTPS certificates enabled for the
# tailnet (https://login.tailscale.com/admin/dns > HTTPS Certificates). Then:
#   - turns on unattended mode, so Tailscale connects at start-up even with nobody logged in;
#   - names this machine "petcam" in the tailnet, so the address is https://petcam.<tailnet>.ts.net
#     and stays the same when PetCam moves to another laptop;
#   - makes `tailscale serve` pass requests on to PetCam on this laptop, for devices in the tailnet
#     only (never Funnel, the open internet):
#       /          the web app and API (port 3000)
#       /dog       MediaMTX's live view of the dog stream (port 8889). Not under another prefix:
#                  its player sends follow-up requests to addresses starting with /dog/whep/
#       /playback  MediaMTX's playback server (port 9996)
# The serve setup is kept by Tailscale across restarts; start-session.ps1 notices it.

$ErrorActionPreference = 'Stop'
$name = 'petcam'

$tailscale = @("$env:ProgramFiles\Tailscale\tailscale.exe", (Get-Command tailscale -ErrorAction SilentlyContinue).Source) |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $tailscale) {
    Write-Host 'Tailscale is not installed. Install it (winget install tailscale.tailscale), sign in, and run this again.'
    exit 1
}

$status = & $tailscale status --json | ConvertFrom-Json
if ($status.BackendState -ne 'Running') {
    Write-Host "Tailscale is not connected (state: $($status.BackendState)). Open Tailscale, sign in, and run this again."
    exit 1
}

# Without this, Tailscale on Windows only connects while someone is logged in with its app running:
# after a restart or a power cut, PetCam would be unreachable from outside.
& $tailscale set --unattended

if ($status.Self.HostName -ne $name) {
    Write-Host "Naming this machine '$name' in the tailnet..."
    & $tailscale set "--hostname=$name"
    Start-Sleep -Seconds 3
    $status = & $tailscale status --json | ConvertFrom-Json
}
$address = 'https://' + $status.Self.DNSName.TrimEnd('.')
if (-not $status.Self.DNSName.StartsWith("$name.")) {
    Write-Host "Note: the tailnet gave this machine the name $($status.Self.DNSName), probably because another"
    Write-Host "machine is already called '$name'. Remove or rename that one in the admin page to take the name."
}

if (-not $status.CertDomains) {
    Write-Host 'HTTPS certificates are not enabled for your tailnet. Enable them once:'
    Write-Host '  https://login.tailscale.com/admin/dns > HTTPS Certificates > Enable HTTPS'
    Write-Host 'then run this again.'
    exit 1
}

Write-Host 'Setting up tailscale serve...'
& $tailscale serve --bg --yes http://127.0.0.1:3000
& $tailscale serve --bg --yes --set-path /dog http://127.0.0.1:8889/dog
& $tailscale serve --bg --yes --set-path /playback http://127.0.0.1:9996
# An earlier version served the live view at /live; remove that if it is there.
if ((& $tailscale serve status --json) -join "`n" -match '"/live"') {
    & $tailscale serve --https=443 --set-path /live off
}
& $tailscale serve status

Write-Host ''
Write-Host "Done. Start a session (.\start-session.ps1) and open $address"
Write-Host 'on any device signed in to your tailnet, this laptop included.'

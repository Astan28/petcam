# Updates PetCam to the latest version: "Update PetCam" runs this. Her settings (.env and
# config\*.json) are not in git, so an update never touches them. If anything fails after the new
# version was downloaded, it goes back to the version she had, so PetCam keeps working.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = $PSScriptRoot
Import-Module "$root\scripts\PetCam.psm1" -Force
$Host.UI.RawUI.WindowTitle = 'PetCam update'

function Stop-WithMessage([string]$message, [int]$code = 0) {
    Write-Host $message
    [void](Read-Host 'Press Enter to close')
    exit $code
}

function Install-Version {
    Install-MediaMtx $root
    Install-PetCamApp $root
}

if (Test-SessionRunning $root) {
    Stop-WithMessage 'PetCam is running. Close the PetCam window first, then update again.' 1
}

Set-Location $root
$before = (git rev-parse HEAD).Trim()
Write-Host 'Getting the latest version...'
git pull --ff-only
if ($LASTEXITCODE) {
    Stop-WithMessage 'The update could not be downloaded (no internet, or local changes). Nothing changed: PetCam works as before.' 1
}
$after = (git rev-parse HEAD).Trim()
if ($after -eq $before) { Stop-WithMessage 'PetCam is already up to date.' }

try {
    Install-Version
    Copy-DefaultSettings $root
} catch {
    Write-Host "The update failed: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Going back to the version you had...'
    # --keep refuses rather than drop changes made by hand; settings files are not in git anyway.
    git reset --keep $before
    try { Install-Version } catch { Stop-WithMessage "Going back failed too: $($_.Exception.Message). Ask for help before starting PetCam." 1 }
    Stop-WithMessage 'PetCam is back on the version you had and works as before.' 1
}
Write-Host ''
Write-Host 'PetCam is up to date.' -ForegroundColor Green
git log --oneline "$before..$after"
Stop-WithMessage ''

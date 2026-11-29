# Helpers shared by setup.ps1, start-session.ps1 and update.ps1. Windows PowerShell 5.1, no modules.

Set-StrictMode -Version 2

# ---------------------------------------------------------------- .env

function Read-PetCamEnv {
    # NAME=value lines of .env as a dictionary; quotes around a value are removed.
    param([string]$Path)
    $values = [ordered]@{}
    if (Test-Path $Path) {
        foreach ($line in @(Get-Content $Path)) {
            if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$') {
                $name = $Matches[1]
                $value = $Matches[2].Trim()
                if ($value -match '^"(.*)"$' -or $value -match "^'(.*)'$") { $value = $Matches[1] }
                $values[$name] = $value
            }
        }
    }
    $values
}

function Set-PetCamEnv {
    # Sets values in .env and keeps every other line (comments included). Writes UTF-8 without a BOM,
    # which Node's --env-file needs: a BOM would become part of the first name.
    param([string]$Path, [System.Collections.IDictionary]$Values)
    $lines = New-Object System.Collections.Generic.List[string]
    if (Test-Path $Path) { foreach ($line in @(Get-Content $Path)) { $lines.Add([string]$line) } }
    foreach ($name in @($Values.Keys)) {
        $value = [string]$Values[$name]
        if ($value -match '[\s#"''`]') {
            $value = if ($value -notmatch '"') { '"' + $value + '"' } else { "'" + $value + "'" }
        }
        $index = -1
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if ($lines[$i] -match "^\s*$name\s*=") { $index = $i; break }
        }
        if ($index -ge 0) { $lines[$index] = "$name=$value" } else { $lines.Add("$name=$value") }
    }
    [IO.File]::WriteAllLines($Path, $lines.ToArray(), (New-Object Text.UTF8Encoding $false))
}

# ---------------------------------------------------------------- the phone (IP Webcam)

$script:StreamPath = 'h264_opus.sdp'

function Split-Address {
    param([string]$Address)
    if ($Address -match '^(.+):(\d+)$') { return $Matches[1], [int]$Matches[2] }
    return $Address, 8080
}

function Send-RtspDescribe {
    # Sends DESCRIBE on an open connection and reads the answer (headers and body).
    param($Connection, [string]$Uri, [string]$Authorization, [int]$CSeq)
    $request = "DESCRIBE $Uri RTSP/1.0`r`nCSeq: $CSeq`r`nAccept: application/sdp`r`n"
    if ($Authorization) { $request += "Authorization: $Authorization`r`n" }
    $bytes = [Text.Encoding]::ASCII.GetBytes("$request`r`n")
    $Connection.Stream.Write($bytes, 0, $bytes.Length)
    $status = $Connection.Reader.ReadLine()
    if ($status -notmatch '^RTSP/1\.0 (\d{3})') { return $null }
    $answer = @{ Status = [int]$Matches[1]; Headers = @{} }
    while ($line = $Connection.Reader.ReadLine()) {
        if ($line -match '^([^:]+):\s*(.*)$') { $answer.Headers[$Matches[1].ToLower()] = $Matches[2] }
    }
    if ($answer.Headers['content-length']) {
        $body = New-Object char[] ([int]$answer.Headers['content-length'])
        $read = 0
        while ($read -lt $body.Length) {
            $n = $Connection.Reader.Read($body, $read, $body.Length - $read)
            if ($n -le 0) { break }
            $read += $n
        }
    }
    $answer
}

function Invoke-RtspCheck {
    # Asks the phone for its stream, logging in with Digest when it asks, the way MediaMTX does.
    # Returns 'ok' (Digest login accepted), 'open' (streams without asking for a login),
    # 'wrong-login', 'needs-login', 'not-ipwebcam' or 'no-answer'.
    param([string]$Address, [string]$User, [string]$Password, [int]$TimeoutMs = 1500)
    $hostName, $port = Split-Address $Address
    $client = New-Object Net.Sockets.TcpClient
    try {
        $connect = $client.BeginConnect($hostName, $port, $null, $null)
        if (-not $connect.AsyncWaitHandle.WaitOne($TimeoutMs) -or -not $client.Connected) { return 'no-answer' }
        $client.EndConnect($connect)
        $stream = $client.GetStream()
        $stream.ReadTimeout = $TimeoutMs
        $stream.WriteTimeout = $TimeoutMs
        $connection = @{ Stream = $stream; Reader = (New-Object IO.StreamReader($stream, [Text.Encoding]::ASCII)) }
        $uri = "rtsp://${hostName}:$port/$script:StreamPath"

        $first = Send-RtspDescribe $connection $uri $null 1
        if (-not $first) { return 'not-ipwebcam' }
        if ($first.Status -eq 200) { return 'open' }
        $challenge = [string]$first.Headers['www-authenticate']
        # Only a Digest challenge counts: with Basic, the password would travel in clear text.
        if ($first.Status -ne 401 -or $challenge -notmatch '^\s*Digest\s' -or $challenge -notmatch 'realm="IP Webcam"') {
            return 'not-ipwebcam'
        }
        if (-not $User) { return 'needs-login' }

        $nonce = if ($challenge -match 'nonce="([^"]*)"') { $Matches[1] } else { '' }
        $md5 = [Security.Cryptography.MD5]::Create()
        $hash = { param($text) -join ($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)) | ForEach-Object { $_.ToString('x2') }) }
        $ha1 = & $hash "${User}:IP Webcam:$Password"
        $ha2 = & $hash "DESCRIBE:$uri"
        if ($challenge -match 'qop="?auth') {
            $cnonce = [guid]::NewGuid().ToString('N').Substring(0, 16)
            $response = & $hash "${ha1}:${nonce}:00000001:${cnonce}:auth:$ha2"
            $digest = "Digest username=`"$User`", realm=`"IP Webcam`", nonce=`"$nonce`", uri=`"$uri`", " +
                "qop=auth, nc=00000001, cnonce=`"$cnonce`", response=`"$response`""
        } else {
            $response = & $hash "${ha1}:${nonce}:$ha2"
            $digest = "Digest username=`"$User`", realm=`"IP Webcam`", nonce=`"$nonce`", uri=`"$uri`", response=`"$response`""
        }
        $second = Send-RtspDescribe $connection $uri $digest 2
        if (-not $second) { return 'no-answer' }
        if ($second.Status -eq 200) { return 'ok' }
        if ($second.Status -eq 401) { return 'wrong-login' }
        return 'not-ipwebcam'
    } catch {
        return 'no-answer'
    } finally {
        $client.Close()
    }
}

function Test-CameraLogin {
    # 'ok', 'wrong-login' or 'no-answer' for the phone at host:port with this login.
    param([string]$Address, [string]$User, [string]$Password)
    switch (Invoke-RtspCheck $Address $User $Password) {
        'ok' { 'ok' }
        'open' { 'ok' }
        'wrong-login' { 'wrong-login' }
        'needs-login' { 'wrong-login' }
        default { 'no-answer' }
    }
}

function Test-IpWebcam {
    # True when IP Webcam answers at host:port.
    param([string]$Address)
    (Invoke-RtspCheck $Address) -in 'ok', 'open', 'needs-login'
}

function Get-HomeNetworkAddresses {
    # Every other address of the /24 home network(s) this laptop is on: real Wi-Fi or Ethernet
    # adapters with a default gateway, so not Tailscale, ZeroTier or other virtual networks.
    $ProgressPreference = 'SilentlyContinue'
    $configs = @(Get-NetIPConfiguration -ErrorAction SilentlyContinue |
        Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter -and $_.NetAdapter.Status -eq 'Up' -and
            $_.NetAdapter.HardwareInterface })
    $own = @($configs | ForEach-Object { $_.IPv4Address.IPAddress })
    $configs | ForEach-Object { $_.IPv4Address.IPAddress } | ForEach-Object {
        $prefix = ($_ -split '\.')[0..2] -join '.'
        1..254 | ForEach-Object { "$prefix.$_" }
    } | Where-Object { $_ -notin $own } | Select-Object -Unique
}

function Find-IpWebcam {
    # Looks for IP Webcam on the home network: tries port 8080 on every address at once, then asks
    # whoever answered whether they are IP Webcam (its login challenge names it). Takes a few seconds.
    param([string[]]$Addresses = @(Get-HomeNetworkAddresses), [int]$Port = 8080, [int]$TimeoutMs = 800)
    $tries = foreach ($address in $Addresses) {
        $client = New-Object Net.Sockets.TcpClient
        @{ Address = $address; Client = $client; Connect = $client.BeginConnect($address, $Port, $null, $null) }
    }
    Start-Sleep -Milliseconds $TimeoutMs
    $open = foreach ($try in @($tries)) {
        if ($try.Connect.IsCompleted -and $try.Client.Connected) { $try.Address }
        $try.Client.Close()
    }
    foreach ($address in @($open)) {
        if (Test-IpWebcam "${address}:$Port") { "${address}:$Port" }
    }
}

function Find-MovedCamera {
    # When nothing answers at the phone's saved address (the router gave it a new one), looks for it
    # on the home network. Returns its new stream address, or nothing; saves nothing: the caller
    # asks before switching. A new address only counts when it asks for a Digest login and accepts
    # the saved one, so another device answering on port 8080 is not offered by mistake. A device
    # built to pass for the phone could still answer "OK" to any login, which is why a person
    # checks the address on the phone's screen before it is used.
    param([string]$EnvPath, [string[]]$Addresses, [int]$Port = 8080)
    $saved = Read-PetCamEnv $EnvPath
    $url = $saved['PETCAM_CAMERA_URL']
    if (-not $url -or $url -notmatch '^rtsp://([^/@]+)(/.*)?$') { return }
    $address = $Matches[1]
    $path = if ($Matches[2]) { $Matches[2] } else { "/$script:StreamPath" }
    if (Test-IpWebcam $address) { return }
    if (-not $saved['PETCAM_CAMERA_USER']) { return }
    if (-not $Addresses) { $Addresses = @(Get-HomeNetworkAddresses) }
    $found = @(Find-IpWebcam -Addresses $Addresses -Port $Port | Where-Object {
        (Invoke-RtspCheck $_ $saved['PETCAM_CAMERA_USER'] $saved['PETCAM_CAMERA_PASSWORD']) -eq 'ok' })
    if ($found.Count -ne 1) { return }
    [pscustomobject]@{ Address = $found[0]; Url = "rtsp://$($found[0])$path" }
}

# ---------------------------------------------------------------- installing

# MediaMTX release and the checksums of its Windows zip and of the program in it. A new version
# means new checksums: take the zip's from the release's checksums.sha256 file.
$script:MediaMtxVersion = 'v1.23.0'
$script:MediaMtxZipSha256 = '4bd2a2d5347c9644faa1479aacfb6bd7d376870f4b27a60de829ac8d3c5a1534'
$script:MediaMtxExeSha256 = '337b20b0c3c348dc96f7762734da7a71d1d37e4dfe4dcf291a88ffb467c193f7'

function Update-PathFromSystem {
    # Programs winget just installed are on the PATH of new windows only: read it again for this one.
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
        [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Install-MediaMtx {
    # Downloads MediaMTX into media\bin unless the right version is there; checks the download's checksum.
    param([string]$Root)
    $exe = "$Root\media\bin\mediamtx.exe"
    if ((Test-Path $exe) -and (Get-FileHash $exe -Algorithm SHA256).Hash -eq $script:MediaMtxExeSha256) {
        Write-Host "  MediaMTX $script:MediaMtxVersion is there."
        return
    }
    $name = "mediamtx_$($script:MediaMtxVersion)_windows_amd64.zip"
    $zip = Join-Path $env:TEMP $name
    Write-Host "  Downloading MediaMTX $script:MediaMtxVersion..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest "https://github.com/bluenviron/mediamtx/releases/download/$script:MediaMtxVersion/$name" -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $script:MediaMtxZipSha256) {
        Remove-Item $zip
        throw 'The MediaMTX download does not match its checksum, so it was not used. Try again later.'
    }
    $unpacked = Join-Path $env:TEMP "petcam-mediamtx-$([guid]::NewGuid().ToString('N'))"
    Expand-Archive $zip -DestinationPath $unpacked
    New-Item -ItemType Directory -Force "$Root\media\bin" | Out-Null
    Copy-Item "$unpacked\mediamtx.exe", "$unpacked\LICENSE" "$Root\media\bin\" -Force
    Remove-Item $zip, $unpacked -Recurse -Force
    Write-Host "  MediaMTX $script:MediaMtxVersion installed."
}

function Invoke-Step {
    # Runs a program in a folder and stops with a message if it fails.
    param([string]$What, [string]$Directory, [string]$File, [string[]]$Arguments)
    Write-Host "  $What..."
    Push-Location $Directory
    try {
        & $File @Arguments
        if ($LASTEXITCODE) { throw "$What failed (exit code $LASTEXITCODE)." }
    } finally {
        Pop-Location
    }
}

function Install-PetCamApp {
    # Installs the API's, web app's and detector's packages and builds the web app.
    param([string]$Root)
    Invoke-Step 'Installing the API' "$Root\events-api" 'pnpm' @('install', '--frozen-lockfile')
    Invoke-Step 'Installing the web app' "$Root\web" 'pnpm' @('install', '--frozen-lockfile')
    Invoke-Step 'Building the web app' "$Root\web" 'pnpm' @('build')
    Invoke-Step 'Installing the detector' "$Root\detector" 'uv' @('sync', '--locked')
}

function Copy-DefaultSettings {
    # Her own settings files, made from the defaults once; never overwritten.
    param([string]$Root)
    if (-not (Test-Path "$Root\config\defaults")) { return }
    foreach ($file in Get-ChildItem "$Root\config\defaults" -Filter *.json) {
        $own = Join-Path "$Root\config" $file.Name
        if (-not (Test-Path $own)) { Copy-Item $file.FullName $own }
    }
}

function Test-SessionRunning {
    # True while a PetCam session from this folder is running.
    param([string]$Root)
    $exe = "$Root\media\bin\mediamtx.exe"
    [bool](Get-CimInstance Win32_Process -Filter "Name = 'mediamtx.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -eq $exe })
}

Export-ModuleMember -Function Read-PetCamEnv, Set-PetCamEnv, Test-CameraLogin, Test-IpWebcam, Find-IpWebcam,
    Get-HomeNetworkAddresses, Find-MovedCamera, Update-PathFromSystem, Install-MediaMtx, Install-PetCamApp,
    Copy-DefaultSettings, Test-SessionRunning

#Requires -Version 7.0
param([ValidatePattern('^[A-Za-z0-9_.-]+$')][string]$Distro='Ubuntu', [Parameter(Mandatory)][ipaddress]$ListenAddress)
$ErrorActionPreference = 'Stop'
$stateDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) '.tools/local-server'
New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (!([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run this script in administrator PowerShell 7.'
    }
    $listen = $ListenAddress.IPAddressToString
    $projectDirectory=Split-Path -Parent $PSScriptRoot
    $wslProject=(& wsl.exe -d $Distro --exec wslpath -a $projectDirectory | Out-String).Trim()
    $runtimeText=(& wsl.exe -d $Distro --exec bash "$wslProject/scripts/local-server.sh" config | Out-String).Trim()
    if($LASTEXITCODE -ne 0){throw 'Cannot read server port configuration.'}
    $runtime=$runtimeText | ConvertFrom-Json
    $port=[int]$runtime.lanPort
    if ($ListenAddress.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { throw 'Choose an IPv4 LAN address.' }
    $adapter = Get-NetIPAddress -AddressFamily IPv4 -IPAddress $listen
    if ($listen -match '^(127\.|169\.254\.|0\.)') { throw 'Choose the computer LAN IPv4 address.' }
    $addresses = (& wsl.exe -d $Distro --exec hostname -I | Out-String).Trim() -split '\s+'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the WSL address.' }
    $connect = @($addresses | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' -and $_ -notmatch '^127\.' })[0]
    if (!$connect) { throw 'WSL has no IPv4 address.' }
    $client=[Net.Sockets.TcpClient]::new()
    try {if(!$client.ConnectAsync($connect,$port).Wait(5000)-or !$client.Connected){throw 'The WSL LAN listener is not ready.'}}finally{$client.Dispose()}
    $stateFile = Join-Path $stateDirectory 'lan.json'
    $previous = if (Test-Path -LiteralPath $stateFile) { Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json } else { $null }
    $mapping = (& netsh.exe interface portproxy show v4tov4 | Out-String)
    $exists = $mapping -match "(?m)^\s*$([regex]::Escape($listen))\s+$port\s+"
    if ($exists -and (!$previous -or $previous.listenAddress -ne $listen -or $previous.port -ne $port)) { throw 'An existing unowned port proxy uses this address and port; no mapping was changed.' }
    $service = Get-Service iphlpsvc
    if ($service.Status -ne 'Running') { Start-Service iphlpsvc }
    $verb = if ($exists) { 'set' } else { 'add' }
    & netsh.exe interface portproxy $verb v4tov4 "listenaddress=$listen" "listenport=$port" "connectaddress=$connect" "connectport=$port" protocol=tcp
    if ($LASTEXITCODE -ne 0) { throw 'Cannot configure the IQC port proxy.' }
    if ($previous -and ($previous.listenAddress -ne $listen -or $previous.port -ne $port)) {
        & netsh.exe interface portproxy delete v4tov4 "listenaddress=$($previous.listenAddress)" "listenport=$($previous.port)" protocol=tcp
        if ($LASTEXITCODE -ne 0) { throw 'Cannot remove the previous IQC port proxy.' }
    }
    $rule = Get-NetFirewallRule -Name 'IQC-Local-Server' -ErrorAction SilentlyContinue
    if ($rule) { $rule | Remove-NetFirewallRule }
    New-NetFirewallRule -Name 'IQC-Local-Server' -DisplayName "IQC local server (local subnet TCP $port)" `
        -Description 'IQC WSL server, scoped to the selected LAN interface and local subnet.' `
        -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -LocalAddress $listen `
        -RemoteAddress LocalSubnet -InterfaceAlias $adapter.InterfaceAlias -Profile Any | Out-Null
    [ordered]@{listenAddress=$listen;connectAddress=$connect;port=$port;protocol=$runtime.lanProtocol;distro=$Distro;updatedAt=[DateTime]::UtcNow.ToString('o')} |
        ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding utf8
    Write-Host "LAN configured: $($runtime.lanProtocol)://${listen}:$port/"
} catch {
    $_ | Out-String | Set-Content -LiteralPath (Join-Path $stateDirectory 'lan-error.log') -Encoding utf8
    Write-Error $_ -ErrorAction Continue
    exit 1
}

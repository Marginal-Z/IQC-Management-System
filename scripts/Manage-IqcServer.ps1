#Requires -Version 7.0
param(
    [ValidateSet('Start','Stop','Status')][string]$Action = 'Status',
    [ValidatePattern('^[A-Za-z0-9_.-]+$')][string]$Distro = 'Ubuntu',
    [switch]$LocalOnly
)
$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $projectDirectory '.tools/local-server'
New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
$wslProject = (& wsl.exe -d $Distro --exec wslpath -a $projectDirectory | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or !$wslProject.StartsWith('/')) { throw 'Cannot resolve the project in WSL Ubuntu.' }
$shellScript = "$wslProject/scripts/local-server.sh"
function Get-ManagedStatus {
    $result = (& wsl.exe -d $Distro --exec bash $shellScript status | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read IQC server status.' }
    return $result
}
function Get-ServerHealth {
    try { return (Invoke-RestMethod 'http://127.0.0.1:3001/api/v1/health' -NoProxy -TimeoutSec 5).data.status -eq 'ready' }
    catch { return $false }
}
function Connect-Lan {
    $network = @(Get-NetIPConfiguration | Where-Object {
        $_.IPv4DefaultGateway -and $_.IPv4Address -and $_.NetAdapter.Status -eq 'Up'
    })
    if ($network.Count -ne 1) {
        throw 'Select a LAN address with scripts/Configure-IqcLan.ps1 -ListenAddress <IPv4> in administrator PowerShell 7.'
    }
    $listenAddress = [string]$network[0].IPv4Address[0].IPAddress
    $wslAddresses = (& wsl.exe -d $Distro --exec hostname -I | Out-String).Trim() -split '\s+'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the WSL address.' }
    $connectAddress = @($wslAddresses | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' -and $_ -notmatch '^127\.' })[0]
    if (!$connectAddress) { throw 'WSL has no IPv4 address.' }
    $stateFile = Join-Path $stateDirectory 'lan.json'
    $configured = $false
    if (Test-Path -LiteralPath $stateFile) {
        $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
        $mapping = (& netsh.exe interface portproxy show v4tov4 | Out-String)
        $rule = Get-NetFirewallRule -Name 'IQC-Local-Server' -ErrorAction SilentlyContinue
        $configured = $state.listenAddress -eq $listenAddress -and $state.connectAddress -eq $connectAddress -and
            $mapping -match "(?m)^\s*$([regex]::Escape($listenAddress))\s+3001\s+$([regex]::Escape($connectAddress))\s+3001\s*$" -and
            $rule -and $rule.Enabled -eq 'True' -and $rule.Action -eq 'Allow'
    }
    if (!$configured) {
        $configScript = Join-Path $PSScriptRoot 'Configure-IqcLan.ps1'
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $admin = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        if ($admin) {
            & $configScript -Distro $Distro -ListenAddress $listenAddress
        } else {
            Write-Host 'LAN setup requires Windows administrator permission for TCP 3001 forwarding and a local-subnet firewall rule.'
            $arguments = @('-NoProfile','-File',"`"$configScript`"",'-Distro',$Distro,'-ListenAddress',$listenAddress)
            $process = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $arguments -Verb RunAs -WindowStyle Hidden -Wait -PassThru
            if ($process.ExitCode -ne 0) { throw "LAN configuration failed. See $stateDirectory/lan-error.log. Localhost remains available." }
        }
    }
    $lanReady = $false
    for ($attempt=0; $attempt -lt 5; $attempt++) {
        try { $lanReady = (Invoke-RestMethod "http://${listenAddress}:3001/api/v1/health" -NoProxy -TimeoutSec 5).data.status -eq 'ready' } catch { $lanReady = $false }
        if ($lanReady) { break }
        Start-Sleep -Milliseconds 500
    }
    if (!$lanReady) { throw 'The Windows LAN endpoint did not become ready. Localhost is available; check port forwarding and firewall.' }
    Write-Host "LAN: http://${listenAddress}:3001/"
}
switch ($Action) {
    'Start' {
        $status = Get-ManagedStatus
        $launcher = $null
        if ($status -notlike 'RUNNING *') {
            if (Get-ServerHealth) { throw 'An unmanaged server already uses port 3001. Stop that process before starting the managed server.' }
            $arguments = @('-d',$Distro,'--exec','bash',"`"$shellScript`"",'run')
            $launcher = Start-Process -FilePath 'wsl.exe' -ArgumentList $arguments -WindowStyle Hidden -PassThru
        }
        $ready = $false
        for ($attempt=0; $attempt -lt 40; $attempt++) {
            if (Get-ServerHealth) { $ready=$true; break }
            if ($launcher -and $launcher.HasExited) { throw "WSL launcher exited with $($launcher.ExitCode). See $stateDirectory/server.log." }
            Start-Sleep -Milliseconds 250
        }
        if (!$ready) { throw "IQC server did not become ready. See $stateDirectory/server.log." }
        Write-Host 'IQC server is running. Local: http://localhost:3001/'
        if (!$LocalOnly) { Connect-Lan }
    }
    'Stop' {
        & wsl.exe -d $Distro --exec bash $shellScript stop
        if ($LASTEXITCODE -ne 0) { throw 'IQC server could not be stopped.' }
    }
    'Status' {
        Write-Host (Get-ManagedStatus)
        Write-Host "Local health: $(Get-ServerHealth)"
        $stateFile = Join-Path $stateDirectory 'lan.json'
        if (Test-Path -LiteralPath $stateFile) {
            $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
            Write-Host "Configured LAN: http://$($state.listenAddress):3001/"
        }
    }
}

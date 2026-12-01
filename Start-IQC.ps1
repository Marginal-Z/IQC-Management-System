# Run in PowerShell 7. Development and the server run in WSL Ubuntu.
$ErrorActionPreference = 'Stop'
$projectDirectory = $PSScriptRoot
Set-Location -LiteralPath $projectDirectory
wsl.exe -d Ubuntu -- bash scripts/start-local.sh

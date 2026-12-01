# Run in PowerShell 7. The server runs in a hidden WSL Ubuntu process.
param([switch]$LocalOnly)
& "$PSScriptRoot/scripts/Manage-IqcServer.ps1" -Action Start -LocalOnly:$LocalOnly

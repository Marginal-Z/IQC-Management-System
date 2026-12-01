#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$InputApk,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$Commit,
    [Parameter(Mandatory)][long]$WorkflowRun,
    [string]$SdkRoot="$env:LOCALAPPDATA/Android/sdk"
)
$ErrorActionPreference='Stop'
$projectDirectory=Split-Path -Parent $PSScriptRoot
$buildTools=Join-Path $SdkRoot 'build-tools/36.0.0'
$apksigner=Join-Path $buildTools 'apksigner.bat'
$aapt=Join-Path $buildTools 'aapt2.exe'
$inputFile=(Resolve-Path -LiteralPath $InputApk).Path
$version=Get-Content -LiteralPath (Join-Path $projectDirectory 'android/version.properties') -Raw | ConvertFrom-StringData
if($version.versionName -notmatch '^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$' -or [int]$version.versionCode -lt 1){throw 'Invalid release version.'}
$expected=Get-Content -LiteralPath (Join-Path $projectDirectory 'config/release-signing.json') -Raw | ConvertFrom-Json
$profile=Get-Content -LiteralPath (Join-Path $projectDirectory 'config/local-server.json') -Raw | ConvertFrom-Json
$run=(& gh.exe run view $WorkflowRun -R Marginal-Z/IQC-Management-System --json headSha,conclusion,status | Out-String) | ConvertFrom-Json
if($LASTEXITCODE -ne 0 -or $run.headSha -ne $Commit -or $run.status -ne 'completed' -or $run.conclusion -ne 'success'){throw 'The exact GitHub build must have passed all CI jobs.'}
$badging=(& $aapt dump badging $inputFile | Out-String)
if($LASTEXITCODE -ne 0){throw 'Cannot read the APK manifest.'}
if($badging -notmatch "package: name='com.iqc.management' versionCode='$($version.versionCode)' versionName='$([regex]::Escape($version.versionName))'"){throw 'APK identity/version does not match the source release.'}
$manifest=(& $aapt dump xmltree --file AndroidManifest.xml $inputFile | Out-String)
if($LASTEXITCODE -ne 0 -or $manifest -match 'android:(debuggable|usesCleartextTraffic)[^\r\n]*(?:0xffffffff|true)'){throw 'A release APK must disable debugging and cleartext traffic.'}
$resourceTable=(& $aapt dump resources $inputFile | Out-String)
if($LASTEXITCODE -ne 0){throw 'Cannot read the APK resource table.'}
New-Item -ItemType Directory -Path (Join-Path $projectDirectory '.tools') -Force | Out-Null
$resourceTable | Set-Content -LiteralPath (Join-Path $projectDirectory '.tools/release-resource-table.txt') -Encoding utf8
$wslProject=(& wsl.exe -d Ubuntu --exec wslpath -a $projectDirectory | Out-String).Trim()
function Get-ApkResourcePath([string]$Resource){
    $path=(& wsl.exe -d Ubuntu --exec bash "$wslProject/scripts/local-server.sh" apk-resource '.tools/release-resource-table.txt' $Resource | Out-String).Trim()
    if($LASTEXITCODE -ne 0){throw "Cannot resolve APK resource $Resource."}
    return $path
}
$policyPath=Get-ApkResourcePath 'xml/network_security_config'
$caPath=Get-ApkResourcePath 'raw/iqc_local_ca'
$policy=(& $aapt dump xmltree --file $policyPath $inputFile | Out-String)
if($LASTEXITCODE -ne 0 -or $policy -match 'cleartextTrafficPermitted[^\r\n]*(?:0xffffffff|true)'){throw 'Release network policy permits cleartext.'}
$archive=[IO.Compression.ZipFile]::OpenRead($inputFile)
try{
    $entry=$archive.GetEntry($caPath);if(!$entry){throw 'Release APK has no local CA.'}
    $stream=$entry.Open();try{$caHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream))}finally{$stream.Dispose()}
    if($caHash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $projectDirectory 'android/app/src/main/res/raw/iqc_local_ca.crt')).Hash){throw 'The APK CA does not match this local server.'}
}finally{$archive.Dispose()}
$credentials=Get-Content -LiteralPath (Join-Path $projectDirectory '.secrets/signing/credentials.json') -Raw | ConvertFrom-Json
$outputDirectory=Join-Path $projectDirectory 'dist/release'
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$name="iqc-$($version.versionName).apk"
$output=Join-Path $outputDirectory $name
$env:IQC_STORE_PASSWORD=$credentials.storePassword;$env:IQC_KEY_PASSWORD=$credentials.keyPassword
try{
    & $apksigner sign --ks (Join-Path $projectDirectory '.secrets/signing/iqc-release.p12') --ks-key-alias $credentials.alias --ks-pass env:IQC_STORE_PASSWORD --key-pass env:IQC_KEY_PASSWORD --v4-signing-enabled false --out $output $inputFile
    if($LASTEXITCODE -ne 0){throw 'APK signing failed.'}
    $verification=(& $apksigner verify --verbose --print-certs $output | Out-String)
    $signerMatch=[regex]::Match($verification,'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)')
    if($LASTEXITCODE -ne 0 -or !$signerMatch.Success){throw 'Signed APK verification failed.'}
    if($signerMatch.Groups[1].Value.ToLowerInvariant() -ne $expected.sha256){throw 'Unexpected APK signing identity.'}
}finally{Remove-Item Env:IQC_STORE_PASSWORD,Env:IQC_KEY_PASSWORD -ErrorAction SilentlyContinue}
$hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $output).Hash.ToLowerInvariant()
$distribution=Join-Path $projectDirectory 'data/distribution'
New-Item -ItemType Directory -Path $distribution -Force | Out-Null
foreach($directory in @($outputDirectory,$distribution)){
    $resolved=(Resolve-Path -LiteralPath $directory).Path
    if(!$resolved.StartsWith($projectDirectory+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Release paths must stay inside this project.'}
}
$metadataFile=Join-Path $distribution 'release.json'
if(Test-Path -LiteralPath $metadataFile){
    $previous=Get-Content -LiteralPath $metadataFile -Raw | ConvertFrom-Json
    if([int]$previous.versionCode -gt [int]$version.versionCode -or ([int]$previous.versionCode -eq [int]$version.versionCode -and $previous.sha256 -ne $hash)){throw 'Increment versionCode before replacing a previously distributed build.'}
}
Copy-Item -LiteralPath $output -Destination (Join-Path $distribution "$name.pending") -Force
Move-Item -LiteralPath (Join-Path $distribution "$name.pending") -Destination (Join-Path $distribution $name) -Force
Copy-Item -LiteralPath (Join-Path $projectDirectory 'android/app/src/main/res/raw/iqc_local_ca.crt') -Destination (Join-Path $distribution 'iqc-root-ca.crt') -Force
$metadata=[ordered]@{version=$version.versionName;versionCode=[int]$version.versionCode;packageName='com.iqc.management';fileName=$name;sha256=$hash;signerSha256=$expected.sha256;serverOrigin=$profile.origin;caSha256=$profile.caSha256;commit=$Commit;workflowRun=$WorkflowRun;channel='release-candidate';physicalDeviceAcceptance='pending';publishedAtUtc=[DateTime]::UtcNow.ToString('o')}
$metadata | ConvertTo-Json | Set-Content -LiteralPath "$metadataFile.pending" -Encoding utf8
Move-Item -LiteralPath "$metadataFile.pending" -Destination $metadataFile -Force
$metadata | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outputDirectory "iqc-$($version.versionName).json") -Encoding utf8
Write-Host "Verified and published signed release candidate: $output"
Write-Host "APK SHA256: $hash"

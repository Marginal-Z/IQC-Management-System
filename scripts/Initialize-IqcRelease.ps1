#Requires -Version 7.0
$ErrorActionPreference='Stop'
$projectDirectory=Split-Path -Parent $PSScriptRoot
$privateDirectory=Join-Path $projectDirectory '.secrets/signing'
New-Item -ItemType Directory -Path $privateDirectory -Force | Out-Null
$identityDirectory=Join-Path $projectDirectory '.secrets'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $identityDirectory /inheritance:r /grant:r "*${sid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Cannot protect the release identity directory.'}
$credentialsFile=Join-Path $privateDirectory 'credentials.json'
$keystore=Join-Path $privateDirectory 'iqc-release.p12'
if((Test-Path -LiteralPath $credentialsFile) -ne (Test-Path -LiteralPath $keystore)){throw 'Incomplete signing identity; restore the existing backup.'}
if(Test-Path -LiteralPath $credentialsFile){$credentials=Get-Content -LiteralPath $credentialsFile -Raw | ConvertFrom-Json}
else {
    $password=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
    $credentials=[pscustomobject]@{alias='iqc-release';storePassword=$password;keyPassword=$password}
}
$keytool=if($env:JAVA_HOME -and (Test-Path -LiteralPath "$env:JAVA_HOME/bin/keytool.exe")){"$env:JAVA_HOME/bin/keytool.exe"}else{(Get-Command keytool.exe -ErrorAction Stop).Source}
$env:IQC_KEYSTORE_PASSWORD=$credentials.storePassword
try {
    if(!(Test-Path -LiteralPath $keystore)){
        & $keytool -genkeypair -keystore $keystore -storetype PKCS12 -storepass:env IQC_KEYSTORE_PASSWORD -keypass:env IQC_KEYSTORE_PASSWORD -alias $credentials.alias -keyalg RSA -keysize 3072 -validity 9125 -dname 'CN=IQC Management System' -noprompt
        if($LASTEXITCODE -ne 0){throw 'Cannot create the release signing identity.'}
        $credentials | ConvertTo-Json | Set-Content -LiteralPath $credentialsFile -Encoding utf8
    }
    New-Item -ItemType Directory -Path (Join-Path $projectDirectory 'config') -Force | Out-Null
    $publicCertificate=Join-Path $projectDirectory 'config/release-signing.crt'
    & $keytool -exportcert -rfc -keystore $keystore -storepass:env IQC_KEYSTORE_PASSWORD -alias $credentials.alias -file $publicCertificate
    if($LASTEXITCODE -ne 0){throw 'Cannot export the public signing certificate.'}
    $certificate=[Security.Cryptography.X509Certificates.X509Certificate2]::new($publicCertificate)
    $fingerprint=$certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256).ToLowerInvariant()
    [ordered]@{alias=$credentials.alias;sha256=$fingerprint} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $projectDirectory 'config/release-signing.json') -Encoding utf8
    Write-Host "Release signing identity ready. Public certificate SHA256: $fingerprint"
} finally {Remove-Item Env:IQC_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue}

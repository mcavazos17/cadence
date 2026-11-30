param(
    [ValidateSet('Prepare', 'Native', 'Build', 'Verify')][string]$Stage = 'Build',
    [switch]$SkipPrebuild,
    [string]$JavaHome = 'C:\Program Files\Android\Android Studio\jbr',
    [string]$AndroidSdk = (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows) { throw 'This local signing workflow requires Windows DPAPI.' }
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$signingDirectory = Join-Path $env:LOCALAPPDATA 'Cadence\Signing'
$keystore = Join-Path $signingDirectory 'cadence-release.p12'
$passwordFile = Join-Path $signingDirectory 'cadence-release.password.dpapi'
$identityFile = Join-Path $PSScriptRoot 'android-release-identity.json'
$keytool = Join-Path $JavaHome 'bin\keytool.exe'
if (-not (Test-Path -LiteralPath $keytool)) { throw 'JDK keytool was not found.' }
if (-not (Test-Path -LiteralPath (Join-Path $AndroidSdk 'build-tools\37.0.0\apksigner.bat'))) { throw 'Android SDK build-tools 37.0.0 were not found.' }

function Protect-SigningDirectory {
    if (-not (Test-Path -LiteralPath $signingDirectory)) {
        [void][IO.Directory]::CreateDirectory($signingDirectory)
    }
    $directory = Get-Item -LiteralPath $signingDirectory
    if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Signing directory must not be a symbolic link or junction.' }
    $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $existingAcl = Get-Acl -LiteralPath $signingDirectory
    $existingRules = @($existingAcl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    if ($existingAcl.AreAccessRulesProtected -and $existingRules.Count -eq 2 -and
        @($existingRules | Where-Object { $_.IdentityReference.Value -notin @($userSid.Value, 'S-1-5-18') -or $_.FileSystemRights -ne 'FullControl' -or $_.AccessControlType -ne 'Allow' }).Count -eq 0) {
        return
    }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($userSid)
    foreach ($sid in @($userSid, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
        $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        [void]$acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $signingDirectory -AclObject $acl
}

function Get-SignerSha256 {
    $certificatePem = (& $keytool -exportcert -rfc -keystore $keystore -storetype PKCS12 -alias cadence-release -storepass:env CADENCE_RELEASE_STORE_PASSWORD 2>$null) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the public signing certificate.' }
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem($certificatePem)
    try { return $certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) }
    finally { $certificate.Dispose() }
}

$environmentNames = @('JAVA_HOME', 'ANDROID_HOME', 'CADENCE_APP_VARIANT', 'CADENCE_PROOF_CA_PATH', 'CADENCE_PROOF_HOST',
    'CADENCE_RELEASE_KEYSTORE', 'CADENCE_RELEASE_KEY_ALIAS', 'CADENCE_RELEASE_STORE_PASSWORD', 'CADENCE_RELEASE_KEY_PASSWORD')
$savedEnvironment = @{}
foreach ($name in $environmentNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$previousLocation = Get-Location
try {
    Protect-SigningDirectory
    $keyExists = Test-Path -LiteralPath $keystore
    $passwordExists = Test-Path -LiteralPath $passwordFile
    if ($keyExists -ne $passwordExists) { throw 'Incomplete signing identity: restore its matching files; never regenerate an existing release identity.' }
    if (-not $keyExists -and ((Test-Path -LiteralPath $identityFile) -or $Stage -eq 'Verify')) {
        throw 'Restore the existing Cadence release identity on this Windows account; generating a replacement would prevent app updates.'
    }
    if (-not $keyExists) {
        $generatedPassword = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
        $securePassword = ConvertTo-SecureString -String $generatedPassword -AsPlainText -Force
        $securePassword | ConvertFrom-SecureString | Set-Content -LiteralPath $passwordFile -Encoding ascii
        $generatedPassword = $null
    } else {
        $securePassword = (Get-Content -LiteralPath $passwordFile -Raw).Trim() | ConvertTo-SecureString
    }
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    try { $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
    $env:CADENCE_RELEASE_STORE_PASSWORD = $plainPassword
    $env:CADENCE_RELEASE_KEY_PASSWORD = $plainPassword
    $plainPassword = $null
    $env:CADENCE_RELEASE_KEYSTORE = $keystore
    $env:CADENCE_RELEASE_KEY_ALIAS = 'cadence-release'
    if (-not $keyExists) {
        & $keytool -genkeypair -noprompt -storetype PKCS12 -keystore $keystore -alias cadence-release -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Cadence Personal Release' -storepass:env CADENCE_RELEASE_STORE_PASSWORD -keypass:env CADENCE_RELEASE_KEY_PASSWORD
        if ($LASTEXITCODE -ne 0) { throw 'Private signing-key generation failed.' }
    }
    # Validate the saved identity without exposing its certificate details or password.
    & $keytool -list -keystore $keystore -storetype PKCS12 -alias cadence-release -storepass:env CADENCE_RELEASE_STORE_PASSWORD *> $null
    if ($LASTEXITCODE -ne 0) { throw 'The existing private signing identity could not be opened.' }
    $expectedSigner = Get-SignerSha256
    if (Test-Path -LiteralPath $identityFile) {
        $identity = Get-Content -LiteralPath $identityFile -Raw | ConvertFrom-Json
        if ($identity.applicationId -ne 'com.cadence.mobile' -or $identity.keyAlias -ne 'cadence-release' -or
            $identity.certificateSha256 -ne $expectedSigner.ToLowerInvariant()) {
            throw 'The private signer differs from the pinned Cadence release identity. Restore the correct key.'
        }
    } else {
        throw 'Record and review the public release certificate fingerprint before producing an APK.'
    }
    $env:JAVA_HOME = $JavaHome
    $env:ANDROID_HOME = $AndroidSdk
    $env:CADENCE_APP_VARIANT = 'production'
    Remove-Item Env:CADENCE_PROOF_CA_PATH,Env:CADENCE_PROOF_HOST -ErrorAction SilentlyContinue
    Set-Location -LiteralPath $repo
    [void][IO.Directory]::CreateDirectory((Join-Path $repo 'out'))
    $destination = Join-Path $repo 'out\cadence-standalone.apk'
    if ($Stage -eq 'Verify') {
        & (Join-Path $PSScriptRoot 'android-verify-release.ps1') -ApkPath $destination -ExpectedSignerSha256 $expectedSigner -AndroidSdk $AndroidSdk
        return
    }
    & node scripts/audio-patch.mjs --check
    if ($LASTEXITCODE -ne 0) { throw 'Native audio provenance check failed.' }
    if (-not $SkipPrebuild) {
        & .\node_modules\.bin\expo.cmd prebuild --platform android --no-install
        if ($LASTEXITCODE -ne 0) { throw 'Production native project generation failed.' }
    }
    if ($Stage -eq 'Prepare') { Write-Output 'Production native project and private signing identity are ready.'; return }
    $task = if ($Stage -eq 'Native') { ':app:externalNativeBuildRelease' } else { ':app:assembleRelease' }
    & .\android\gradlew.bat -p android $task '-PreactNativeArchitectures=arm64-v8a,x86_64' '-Pandroid.enableMinifyInReleaseBuilds=true' '-Pandroid.enableShrinkResourcesInReleaseBuilds=true' --no-daemon --no-configuration-cache --max-workers=2 --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Android release build failed.' }
    if ($Stage -eq 'Native') { return }
    $builtApk = Join-Path $repo 'android\app\build\outputs\apk\release\app-release.apk'
    Copy-Item -LiteralPath $builtApk -Destination $destination
    & (Join-Path $PSScriptRoot 'android-verify-release.ps1') -ApkPath $destination -ExpectedSignerSha256 $expectedSigner -AndroidSdk $AndroidSdk
} finally {
    $plainPassword = $null
    if (Get-Variable -Name securePassword -ErrorAction SilentlyContinue) { $securePassword.Dispose() }
    foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process') }
    Set-Location -LiteralPath $previousLocation
}

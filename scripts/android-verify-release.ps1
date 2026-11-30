param(
    [Parameter(Mandatory = $true)][string]$ApkPath,
    [Parameter(Mandatory = $true)][string]$ExpectedSignerSha256,
    [string]$AndroidSdk = (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$apk = Get-Item -LiteralPath $ApkPath
$tools = Join-Path $AndroidSdk 'build-tools\37.0.0'
$audio = (& (Join-Path $PSScriptRoot 'audio-verify-apk.ps1') -ApkPath $apk.FullName) | ConvertFrom-Json
if (($audio.nativeAbis | Sort-Object) -join ',' -ne 'arm64-v8a,x86_64') { throw 'Expected one APK containing ARM64 and x86_64.' }
$signature = (& (Join-Path $tools 'apksigner.bat') verify --verbose --print-certs $apk.FullName 2>&1) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
$signerMatch = [regex]::Match($signature, '(?:Signer #1|V[0-9.]+ Signer):? certificate SHA-256 digest: ([a-fA-F0-9]{64})')
if (-not $signerMatch.Success -or $signerMatch.Groups[1].Value.ToLowerInvariant() -ne $ExpectedSignerSha256.ToLowerInvariant()) {
    throw 'APK does not match the stable private Cadence signing identity.'
}
if ($signature -notmatch 'Verified using v2 scheme[^\r\n]*true' -or $signature -notmatch 'Verified using v3 scheme[^\r\n]*true' -or
    $signature -match '(?i)Android Debug' -or $signature -notmatch 'Number of signers: 1') { throw 'Expected a single private release signer with valid APK v2 and v3 signatures.' }
$badging = (& (Join-Path $tools 'aapt2.exe') dump badging $apk.FullName) -join "`n"
if ($LASTEXITCODE -ne 0 -or $badging -notmatch "package: name='com.cadence.mobile'" -or $badging -notmatch "application-label:'Cadence'") {
    throw 'APK identity does not match the standalone Cadence app.'
}
$versionCode = [regex]::Match($badging, "versionCode='([0-9]+)'")
if (-not $versionCode.Success) { throw 'APK versionCode could not be inspected.' }
$manifest = (& (Join-Path $tools 'aapt2.exe') dump xmltree $apk.FullName --file AndroidManifest.xml) -join "`n"
if ($LASTEXITCODE -ne 0 -or $manifest -match 'debuggable[^\r\n]*=true' -or
    $manifest -notmatch 'usesCleartextTraffic[^\r\n]*=false' -or
    $manifest -match 'expo\.modules\.(devlauncher|devmenu)' -or $manifest -match 'android.permission.RECORD_AUDIO') {
    throw 'Release manifest contains an unexpected debug, cleartext, development launcher or microphone setting.'
}
$policyId = [regex]::Match($manifest, 'networkSecurityConfig[^\r\n]*=@(0x[a-fA-F0-9]+)')
if (-not $policyId.Success) { throw 'Release manifest does not select the Cadence network policy.' }
$resources = (& (Join-Path $tools 'aapt2.exe') dump resources $apk.FullName) -join "`n"
if ($LASTEXITCODE -ne 0 -or $resources -match 'cadence_proof_ca') { throw 'Release resources contain fixture trust or cannot be inspected.' }
$policyResource = [regex]::Match($resources, 'resource ' + [regex]::Escape($policyId.Groups[1].Value) + ' xml/cadence_network_security\s*\n\s*\(\) \(file\) (\S+) type=XML')
if (-not $policyResource.Success) { throw 'Could not resolve the packaged release network policy resource.' }
# Resource shrinking renames ZIP paths, so follow the manifest's actual resource ID.
$policy = (& (Join-Path $tools 'aapt2.exe') dump xmltree $apk.FullName --file $policyResource.Groups[1].Value) -join "`n"
if ($LASTEXITCODE -ne 0 -or $policy -notmatch 'cleartextTrafficPermitted=false' -or
    $policy -match 'cleartextTrafficPermitted=true|domain-config|trust-anchors') { throw 'Release network policy must deny cleartext and use system trust only.' }
$archive = [IO.Compression.ZipFile]::OpenRead($apk.FullName)
try {
    if (@($archive.Entries | Where-Object { $_.FullName -match 'cadence_proof_ca|\.(?:p12|jks|keystore)$' }).Count -ne 0) {
        throw 'APK contains an unexpected fixture certificate or signing container.'
    }
    $bundle = $archive.GetEntry('assets/index.android.bundle')
    if ($null -eq $bundle -or $bundle.Length -lt 1024) { throw 'Standalone APK is missing its embedded JavaScript bundle.' }
    $bundleStream = $bundle.Open()
    try { $bundleHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bundleStream)).ToLowerInvariant() }
    finally { $bundleStream.Dispose() }
    $bundleBytes = $bundle.Length
    $requiredMarkers = @('CadenceOffline', 'journalAttach', 'journalRead', 'journalClear', 'journalSetSpoken', 'managed-downloads', 'expectedSha256', 'provenance_conflict', 'downloadId', 'durationKind', 'cadenceSetSleep', 'cadenceSetPreferences')
    $missingMarkers = [Collections.Generic.HashSet[string]]::new([string[]]$requiredMarkers)
    foreach ($entry in $archive.Entries | Where-Object { $_.FullName -match '^classes\d*\.dex$' }) {
        $stream = $entry.Open()
        $memory = [IO.MemoryStream]::new()
        try {
            $stream.CopyTo($memory)
            $dex = [Text.Encoding]::UTF8.GetString($memory.ToArray())
            foreach ($marker in $requiredMarkers) { if ($dex.Contains($marker)) { [void]$missingMarkers.Remove($marker) } }
        } finally { $stream.Dispose(); $memory.Dispose() }
    }
    if ($missingMarkers.Count -ne 0) { throw 'APK lacks the current managed-download, queue-journal or native-control interface. Regenerate and rebuild before release.' }
} finally { $archive.Dispose() }
$result = [ordered]@{
    apk = $apk.FullName
    bytes = $apk.Length
    sha256 = (Get-FileHash -LiteralPath $apk.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    package = 'com.cadence.mobile'
    versionCode = [long]$versionCode.Groups[1].Value
    nativeAbis = $audio.nativeAbis
    audioPatchMarkers = $audio.audioPatchMarkers
    offlineQueueControlMarkers = 'present'
    signerSha256 = $signerMatch.Groups[1].Value.ToLowerInvariant()
    signatureV2 = $true
    signatureV3 = $true
    debuggable = $false
    cleartextPermitted = $false
    fixtureCertificateIncluded = $false
    developmentLauncherIncluded = $false
    bundledJavaScriptBytes = $bundleBytes
    bundledJavaScriptSha256 = $bundleHash
    limitation = 'Packaging and signature verification only; cold-launch and playback acceptance are separate checks.'
}
$result | ConvertTo-Json | Set-Content -LiteralPath ($apk.FullName + '.json') -Encoding utf8
"$($result.sha256)  $($apk.Name)" | Set-Content -LiteralPath ($apk.FullName + '.sha256') -Encoding ascii
$result | ConvertTo-Json

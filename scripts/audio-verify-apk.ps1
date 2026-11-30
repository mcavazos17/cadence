param([Parameter(Mandatory = $true)][string]$ApkPath)
$ErrorActionPreference = 'Stop'
$apkFile = Get-Item -LiteralPath $ApkPath
if ($apkFile.PSIsContainer -or $apkFile.Extension -ne '.apk') { throw 'Expected one APK file.' }
$markers = @('Cadence playback requires HTTPS.', 'Native audio request failed.', 'cadenceSessionVersion', 'Cadence native session unavailable.')
$found = @{}
foreach ($marker in $markers) { $found[$marker] = $false }
$archive = [System.IO.Compression.ZipFile]::OpenRead($apkFile.FullName)
try {
    foreach ($entry in $archive.Entries | Where-Object { $_.FullName -match '^classes\d*\.dex$' }) {
        $inputStream = $entry.Open()
        $memoryStream = [System.IO.MemoryStream]::new()
        try {
            $inputStream.CopyTo($memoryStream)
            $dexText = [System.Text.Encoding]::UTF8.GetString($memoryStream.ToArray())
            foreach ($marker in $markers) { if ($dexText.Contains($marker)) { $found[$marker] = $true } }
        } finally { $inputStream.Dispose(); $memoryStream.Dispose() }
    }
    if ($found.Values -contains $false) {
        throw 'APK lacks Cadence native audio patch markers. Do not install: verify expo-audio source selection and rebuild.'
    }
    $abis = @($archive.Entries | Where-Object { $_.FullName -match '^lib/[^/]+/' } |
        ForEach-Object { $_.FullName.Split('/')[1] } | Sort-Object -Unique)
} finally { $archive.Dispose() }
[ordered]@{
    apk = $apkFile.FullName
    bytes = $apkFile.Length
    sha256 = (Get-FileHash -LiteralPath $apkFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    nativeAbis = $abis
    audioPatchMarkers = 'present'
    limitation = 'Packaging evidence only; authenticated native playback still requires runtime acceptance.'
} | ConvertTo-Json

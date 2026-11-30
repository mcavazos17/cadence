# Cadence

Fresh Expo/React Native iOS and Android client. Midnight Signal v1 was approved on
2026-11-17. The current music proof includes HTTPS device enrollment, a real
catalog, one native playback queue and the approved UI direction. The corrected
Android builds played and advanced through three synthetic tracks. Mikey confirmed
audible Fold6 playback while locked and through unfolding; seek/OS controls and
the corrected expanded layout are recorded in the proof notes. The full
podcast/audiobook/offline release is still in progress.

Use Node 24 and the exact lockfile:

```sh
npm ci
npm run check:audio
npm run typecheck
npm test
npm run prebuild -- --platform android --no-install
npm run android
```

The lockfile and `postinstall` apply the exact-version audio patch. Keep
`expo.autolinking.android.buildFromSource: ["expo-audio"]` in package.json:
patching npm sources alone does not override Expo's precompiled native module.
Prebuild checks the patch; Gradle checks both the patch and the local audio project.
If installation scripts were deliberately skipped, run `node scripts/audio-patch.mjs`
before building. A dependency or source mismatch must be reviewed, not bypassed.

Native projects are generated; customize with the checked-in config/plugins.
Android requires JDK 21, SDK 37/build-tools 37 and the declared NDK. The Windows plugin
selects SDK CMake 3.31.6/Ninja 1.12.1 and limits CMake object paths. Do not edit generated
Gradle or node_modules by hand. Native development builds are required; Expo Go
is not acceptance. Verify a new Android APK's audio patch markers before installing:

```powershell
pwsh -File scripts/audio-verify-apk.ps1 -ApkPath android/app/build/outputs/apk/debug/app-debug.apk
```

The proof artifacts are `out/cadence-proof-x86_64.apk` and
`out/cadence-proof-arm64.apk`; the latter was installed on the Fold6. These development
clients require local Metro and the configured server. Optional fixture CA trust is debug-only and
documented in the [native proof record](docs/native-proof.md); release policy does
not trust that fixture CA. No certificate-verification bypass is used.

Connect to an approved HTTPS Cadence mobile listener and enter a single-use code
created through local server administration. Refresh credentials use OS secure
storage; owner keys never enter the app. The test application's distinct ID is
`com.cadence.mobile.dev`. No Expo account or hosted runtime is required.

[Current milestone](docs/native-proof.md) · [Checks/advisory](docs/implementation-validation.md) · [UI evidence](docs/ui-proof.md) ·
[Approved design](docs/design-review-record.md) · [Project index](docs/README.md) ·
[Server preparation](../cadence-server/deploy/docker/MEDIA_VM.md).

iOS preparation and the owner's Mac-later route are in [the Mac handoff](docs/ios-handoff.md).
Native builds require macOS/Xcode and signing. Authenticated iOS playback is explicitly
blocked until native redirect fencing is implemented and validated. Android
background credential renewal, native journaling, interruptions, extended Fold6
behavior and performance/accessibility checks remain gates. Imported podcasts
plus RSS, audiobooks and offline downloads with storage controls are selected
release scope, not optional or completed features. The media-VM container package
is prepared separately; no live/public deployment is implied by the local proof.

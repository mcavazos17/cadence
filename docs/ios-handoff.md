# iOS preparation and Mac handoff

Owner decision, 2026-11-17: prepare locally and arrange a Mac later. No paid or
hosted build service is selected.

The shared Expo app, native UI, HTTPS session client, SecureStore settings and
iOS configuration are ready for a Mac checkout. The development bundle identifier
is `com.cadence.mobile.dev`; ATS arbitrary loads are disabled, recording permission
is omitted, and the audio plugin requests background playback. Fresh-install
isolation clears a surviving Keychain grant when the sandbox install marker is
absent. These are implemented configuration/source decisions, not iOS acceptance.

On the Windows implementation host, `npx expo prebuild --platform ios --no-install`
explicitly skipped iOS generation and exited with “At least one platform must be
enabled when syncing.” No Xcode project, Pods, iOS binary, signing identity or
provisioning profile was produced. Do not bypass this platform check or describe
Android compilation as iOS validation. Generated native directories are ignored;
the pinned package lock and config plugins are the reproducible source.

## On the Mac

Use Node 24, the Xcode version required by the pinned Expo SDK58, and CocoaPods.
Check the [official local development instructions](https://docs.expo.dev/guides/local-app-development/)
and current SDK58 requirements before choosing the Mac toolchain.

```sh
npm ci
npm run check:audio
npm run typecheck
npm test
npm run prebuild -- --platform ios
npx expo run:ios
```

Start with the simulator for compilation and setup/catalog presentation. For a
physical development build, select the owner's signing team/device in Xcode and
use the separate development identifier; do not alter the historical app identity.
Inspect generated Info.plist, capabilities, permissions and entitlements before
signing. Configure a trusted direct HTTPS test server rather than adding ATS
exceptions or an arbitrary trust bypass. The Android debug-only fixture CA plugin
does not establish an iOS trust route.

## Playback remains gated

The adapter deliberately returns `platform_unverified` on iOS before a media
credential reaches AVURLAsset. The published Expo playlist source has no verified
redirect fence for authenticated asset requests. Implement and test an iOS native
transport that preserves same-origin authorization on original-file/range opens
and rejects redirects. Then prove background/lock-screen controls, session
renewal, revocation, audio focus/interruption, process recovery and actual output.

Do not remove the gate merely to obtain a playable demo. Windows source checks
cannot close it. Follow [native-proof.md](native-proof.md) and the full
[native acceptance plan](native-validation.md); books, podcasts/RSS and offline
storage remain dependent release work.

# Music foundation validation — 2026-11-17

This is the approved first implementation slice, based on mobile `7c28de6` and
server `05294cb`. Both implementation branches contain uncommitted work. It is
not full-release, physical-device or live media-VM acceptance.

| Check | Observed result | Limit |
| --- | --- | --- |
| Clean `npm ci` | Passed; 530 packages installed, postinstall applied both exact audio patches | Locked installation only; dependency advisory remains below |
| TypeScript | `npm run typecheck` passed | Static checking |
| Mobile tests | 26 passed: 11 playback, three lock-screen lifecycle, six session, four actual-route callbacks and two pane-allocation tests | Native API fakes, pure layout invariants and an isolated hook facade; no hardware claim |
| Patch policy tests | Three passed | Source selection, version/hash enforcement, idempotence and rejection paths |
| Expo compatibility | `expo install --check` current; expo-doctor 1.21.8 passed 20/20 | Does not establish runtime engine security or iOS compatibility |
| Android build/package | Corrected x86_64 and ARM64 debug APKs compiled patched local expo-audio; native patch markers and packaged network policy verified | Initial precompiled-module APK failed authentication and was rejected; development clients need Metro, no signed release APK built |
| Android runtime | [Native proof](native-proof.md) records enrollment, restored session, queue, seek, OS controls, revocation recovery and background observations; Mikey confirmed audible Fold6 playback continuing while locked and through unfolding | API36.1 emulator and physical Fold6 Android17/API37; three synthetic 45-second files; sustained renewal/WAN/interruption not accepted |
| Native presentation | Actual light/dark emulator and folded/unfolded phone captures reviewed in [UI proof](ui-proof.md); observed Fold pane-width defect corrected and rechecked | Full state/theme/large-text/accessibility matrix remains open |
| Backend and container | [Server implementation evidence](../../cadence-server/docs/mobile-audit/implementation-proof.md) records full and affected tests, both protocol gates, final image, trusted TLS smoke and isolated restore | No tower deployment, actual library scan or production backup acceptance |

Local diagnostic logs and captures live in ignored `out/`. Certificates, state,
credentials and APKs remain outside Git. The approved `design/review-v1` artifact
is preserved; its manifest SHA-256 remains
`33682c58c61c511e67dcc8f1d21620db6a1b69d30b3def729d1a74915f85b7fe`.

## Dependency advisory remains open

The final `npm audit --json` reports **33 high, zero moderate/low/critical**
findings. These are the affected picomatch dependency and propagated Expo/Metro
build-tool dependencies, not 33 independent vulnerabilities. The reviewed
[picomatch advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) covers
versions through 4.0.7 and lists no patched version. The npm registry's current
latest was also 4.0.7 on this check. The earlier minimatch finding was resolved by
the narrow fingerprint override in the lockfile.

The audit gate is **not clean**. No force-fix/downgrade or unreviewed replacement
was applied. Keep Metro local-only, do not feed untrusted glob configuration to
the toolchain, and reevaluate the upstream fix before a distributable release.
Runtime bundle reachability has not been proven absent; this record does not
claim the advisory is harmless. Saved evidence: `out/dependency-audit-final.json`.

## Remaining acceptance

Native redirect/TLS negative tests, sustained JS-independent credential renewal,
durable progress/recovery, Fold6 audio-focus/Bluetooth/WAN behavior and
iOS transport/build/signing remain open. iOS media loading explicitly fails
before credentials enter its unverified transport. Imported podcasts plus RSS,
books and deliberate offline downloads with storage controls remain required
release work. Read-only VM capacity and Caddy/Docker inventory are recorded;
deployment is blocked by the absent configured music source and still needs
verified media access, certificate/hostname, backup coverage and exact reviewed
live configuration.

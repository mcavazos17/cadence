# Decisions and approval record — 2026-11-17

## Explicit implementation approval

Mikey approved **Midnight Signal v1**, exact artifact `cadence-mobile-review-v1`,
on November17 with no requested revisions. See [snapshot hashes](design-review-record.md).
He selected a container inside the media VM and requested native playback proof
and deployment preparation. Implementation now proceeds; live deployment/public
exposure/charges/disruption remain separate concrete approval steps. The audit
proposals below are historical context, not a claim that every release feature
or platform acceptance has been completed.

## Owner requirements and selected scope

The brief requires a fresh Expo/React Native TypeScript app, native development
builds, iOS/Android/Fold6, both themes, direct configurable HTTPS without a Cadence
relay dependency, and preservation of existing server clients/trust boundaries.
Owner explicitly selected during the audit:

- Imported podcast files **and** server RSS subscriptions.
- Deliberate offline downloads with storage controls in the first release.
- Personal audience, Android APK and iOS development build.
- Server is not running. Evaluate preparation for a dedicated tower VM or a
  container inside the media VM; no endpoint is currently deployed.

## Proposals awaiting design/implementation approval

| Decision | Proposal and reason | Evidence / boundary |
| --- | --- | --- |
| Visual direction | Midnight Signal recommended; Studio alternative | `design/review-v1/DESIGN.md`; exact artifact recorded after rendering |
| Framework | Stable Expo58 / RN0.88.1, generated native projects | Published package map in architecture; native builds not executed |
| Playback | Conditional expo-audio proof with narrow authenticated-playlist fix and native lifecycle adapter | Released Android playlist drops headers; no engine acceptance yet |
| Native auth | Additive mobile-only ingress/device sessions before playback proof | Existing native owner key must not enter app |
| Media data | First-class books/parts/chapters and shows/episodes; additive migrations | Current schema11 has music foundations, no typed long-form/listening service |
| Resume | Server revision + listening epoch, idempotent actions, explicit stale-write conflict | Canonical proposal in server capability audit |
| Queue | Durable on-device queue first; one native authority | Cross-device queue/remote-control deferral proposed |
| Connectivity | Cloudflare DNS-only + existing Caddy ingress pattern | No public Tunnel audio exemption assumed; exact host/exposure unapproved |
| Deployment | Constrained media-VM container provisionally preferred | Dedicated VM alternative in deployment audit; capacity unverified |
| Administration | Keep filesystem/import/peer/relay and infrastructure admin in server UI | Listener-safe status and device/logout settings in mobile |
| Other deferrals | Multi-server switching, car integration, casting, lyrics, EQ, social/recommendations | Explicitly presented for scope review, not silently removed |

**Historical preapproval boundary (superseded by the explicit approval above):** No production scaffold, native build, server behavior,
migration, live deployment, public exposure or paid service has been approved by
selection of release-scope answers. The owner explicitly required design approval
before implementation. Live exposure/charges/disruption have a separate gate.

When approved, record direction, `cadence-mobile-review-v1` artifact/version,
source/board hashes, date and requested revisions here and in the vault. A revision
request requires revised artifacts and another explicit approval. Never infer
approval from silence, opening a preview or choosing RSS/offline scope.

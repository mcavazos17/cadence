# Direct HTTPS infrastructure audit — 2026-11-17

**Inspection/proposal only. No live changes or native endpoint proof.**

## Findings

Loaded server commit `05294cb` has isolated loopback Docker defaults and private-LAN
HTTPS. No Cloudflare/Cadence hostname deployment was found in these repositories.
Owner confirmed during this audit that Cadence Server is **not running**. There
is no deployed Cadence endpoint to verify. Current media count remains unverified.
See [deployment readiness](../../cadence-server/docs/mobile-audit/deployment-readiness.md)
for the requested dedicated-VM versus media-VM-container evaluation.

Relevant vault notes and located deployment copies agree on two distinct paths:

| Existing path | Evidence and meaning |
| --- | --- |
| Public home/auth/terminal | Cloudflare Tunnel → access VM105. Per-app Access audience/browser MFA; final 404. Local `private/tunnel-origins.example.json` lists only those three routes. |
| Public native Jellyfin | DNS-only A → ASUS TCP443 → media VM100 Caddy → Viewer gate → Jellyfin. Local `media/Caddyfile` confirms exact host, header sanitization/private artwork cache. This is a routing precedent, not reusable Cadence authorization. |
| Private management | Separate LAN/Tailscale path. Preserve existing recovery/access/media behavior. |

The vault Context/Source index locates deployment copies. Machine-specific paths
and secrets stay outside this repository. These copies are not live SSH readback.
No Cadence endpoint was invented. Select and prepare host/service/version/media
roots before native proof. Historical 26,035 tracks is a scale reference only.

## Cloudflare suitability

Official sources retrieved 2026-11-17:

- [Application service terms](https://www.cloudflare.com/service-specific-terms-application-services/), dated 2026-09-28: standard CDN may be limited for disproportionate audio/large-file delivery without specified services or arrangement.
- [Tunnel overview](https://developers.cloudflare.com/tunnel/), dated 2026-09-11: public Tunnel carries traffic through Cloudflare with CDN features applied.
- [DNS proxy status](https://developers.cloudflare.com/dns/proxy-status/), dated 2026-04-21: DNS-only resolves the origin and does not proxy HTTP media; origin IP is exposed and WAF/CDN protections do not apply.

Recommendation: do not assume disabling cache makes sustained audio on public
Tunnel/CDN suitable. No account-specific exemption was identified. Propose the
existing direct-media pattern with Cloudflare **DNS-only**, a separately approved
Cadence HTTPS virtual host, and native application authentication. No custom relay,
phone VPN, paid media service or infrastructure secret in the app. This engineering
recommendation does not assess an undisclosed account agreement.

## Required compatible server work

`Startup/StreamBoxApp.cs:320` admits loopback connections. LAN connections require
`Web/LanAccessOptions.cs:33`: private remote address, HTTPS, approved host and no
forwarded headers. A local proxy can reach loopback API-key routes, so universal
proxy rejection is an incorrect claim. Publishing the whole loopback app would
also undermine the existing owner boundary.

Propose a disabled-by-default mobile ingress/listener with exact host, mobile-route
allowlist, constrained proxy trust, and per-device authentication. Keep owner,
browser/admin, filesystem/import and peer management off public ingress. Proxy
transport metadata must never manufacture owner identity. Preserve existing LAN,
loopback and peer behavior.

Use native access/refresh credentials, secure device storage, rotation/revocation
and redacted diagnostics. Never embed owner keys or Cloudflare tokens. Audio/art
must return ordinary HTTP denial, not Access HTML redirects. Validate TLS at the
endpoint and upstream across host boundaries. Do not forward media credentials
across redirect hosts. Each byte-range request must authenticate.

## Preparation and later approval

After design approval, prepare local synthetic ingress/session/range tests and
the exact deployment diff. Public exposure requires separate explicit approval.
Verify actual host/port/firewall ownership first; extend existing TCP443 virtual
hosting rather than start a conflicting listener. Preserve rollback/recovery and
check Jellyfin/Streamyfin/dashboard before and after later deployment.

Acceptance: anonymous denial; revocation/expiry/refresh; private cache headers;
GET/HEAD/206/416 and validators; long-file seek; sustained locked-screen playback;
Wi-Fi/cellular reconnection. Browser health is insufficient. These are unverified.
No DNS, proxy, firewall, service, paid plan or public exposure changed.

# Cadence mobile

Read `docs/README.md` and the current audit/design handoff before work. This is a
fresh Expo + React Native TypeScript client; the older bTunes checkout is design
and compatibility history, not its implementation base.

The owner's local Codex configuration identifies the Home Lab Obsidian vault.
Read its `Context/Start here.md`, `Projects/Cadence mobile.md`, and linked current
state. Only the coordinator updates canonical vault status and the task roster;
workers return evidence and proposed updates. Keep machine-specific vault paths
and credentials out of tracked files.

Until explicit approval of an exact design version, changes are limited to
documentation and isolated prototypes in `design/`. Do not scaffold the app,
modify server behavior, run migrations, or change live infrastructure.

After approval, use native development builds, one authoritative playback state,
direct configurable HTTPS, protected per-device credentials, and isolated synthetic
fixtures. Preserve existing server clients and frozen protocol contracts. Do not
infer physical playback acceptance from browser screenshots or unit-test counts.

Delegate independent work with nonoverlapping ownership. Assign manifests,
lockfiles, shared contracts and generated types to one writer. Record files,
checks actually run, unresolved platform gates and approval status in handoffs.

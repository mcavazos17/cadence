# Cadence account sign-in

Design proposal for review · December 2, 2026

On a fresh Fold6 install, Cadence shows the destination library and offers Google, Apple and email. After the owner links their account once, signing in on another phone opens the same library. Firebase handles identity. Cadence decides who can listen and serves the media directly.

## Review screens

| Screen | What to review |
| --- | --- |
| [Choose a sign-in method](sign-in.png) | The remembered or preconfigured server is visible above the providers. Open Downloads remains reachable for an existing authorized device. |
| [Sign in with email](email.png) | A dedicated email/password form supports account creation, verification and password reset. The phone sends credentials to Firebase. |
| [Approve the owner account](owner-approval.png) | The authenticated local server dashboard shows the requesting account, provider, phone label and library profile. Approval links that account to the existing owner. |

## What happens on the phone

1. **First install.** Use the configured home server, or enter the HTTPS address from server settings. Read its current capabilities and confirm it is a trusted destination for the configured Firebase project. Display only the sign-in methods enabled for that deployment.
2. **Sign in.** Google opens the Android account chooser. Apple opens its provider flow and returns to Cadence. Email opens the form above. A new email user verifies their address before requesting access. Cancelling returns to the provider choices and retains the selected server. [Google](https://firebase.google.com/docs/auth/android/google-signin) · [Apple](https://firebase.google.com/docs/auth/android/apple) · [Email/password](https://firebase.google.com/docs/auth/android/password-auth)
3. **First association.** An unlinked account sees “Waiting for server approval,” the server name, Check again and Switch account. The owner opens Account access in the existing authenticated local admin context and approves the expected identity. The waiting phone retries when foregrounded, with bounded polling. An expired or declined request offers a fresh request or a change of account. An approval authorizes precisely one Firebase identity for the owner profile.
4. **Returning listener.** An approved identity receives a separate Cadence device session on each new installation and goes straight to Home. On an already-paired phone, prompt under Settings to link the existing connection in place. A cancelled or interrupted link leaves the paired session usable.

## Why preserve the current session

Today the loopback owner API creates a one-use, five-minute enrollment code. The phone reads server capabilities, posts the code and saves the returned session. Cadence already rotates refresh tokens, revokes devices independently and issues 15-minute access tokens. The current server assigns all mobile sessions to the personal principal `owner`. Server listening progress includes that principal in its storage key. The Android queue and offline listening scope also include the device session ID. A new session ID on an upgraded Fold6 could orphan its existing local state.

Keep the existing server ID, library ID, owner principal and device session ID when upgrading a paired phone. Associate the approved Firebase UID with the existing session only after verifying both the current Cadence session and the fresh Firebase identity. If either step fails, let the existing session continue. Give a newly installed phone its own new session ID. Verify local pending checkpoints before changing credentials. A reinstall can recover synchronized library data, while local-only audio and unsent checkpoints depend on the original installation.

## Proposed server contract

- Advertise an optional Firebase sign-in capability on the mobile endpoint. For the first release, configure the permitted HTTPS origin and expected Firebase project as a trusted pair in the signed app. A URL entered by a listener or advertised by an arbitrary server cannot expand that trust. Disable cross-origin redirects for token exchange. Additional self-hosted deployments need a deliberate trust configuration before enabling Firebase.
- Add a rate-limited exchange endpoint under the existing mobile ingress. It accepts a fresh Firebase **ID token**, verifies its signature, issuer, audience, expiry, UID, allowed provider and revocation/disabled-user state, and requires verified email for password accounts. Never log raw credentials. Use Firebase Admin for .NET with server-side credentials. [Verify Firebase ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Manage Firebase sessions](https://firebase.google.com/docs/auth/admin/manage-sessions)
- Persist the grant by **Firebase project ID and UID**, with the approved local principal and library. Verified email and provider are display fields. Apple private relay addresses work with this model. To add another provider to the same account, require a signed-in, reauthenticated linking flow. A matching email alone cannot merge two identities. [Link providers](https://firebase.google.com/docs/auth/android/account-linking)
- Issue a short-lived, deduplicated access request for an unlinked identity. Approving it requires the existing authenticated local owner context. Tie polling and completion to the requesting identity. Make approval and completion idempotent across retries and app restarts. For this personal-library release, changing an existing owner binding requires an explicit owner recovery or replacement action.
- An approved exchange issues the existing Cadence token envelope. The mobile session continues to handle streaming, casting, car controls, downloads and progress sync. On refresh of a Firebase-linked session, check the local grant and Firebase revocation state server-side. Revoking a grant terminates associated Cadence sessions. Revoking one device invalidates its session independently. Require fresh interactive sign-in for a new device grant after a revocation.
- Show a retry state during provider downtime. Existing valid Cadence access can continue until expiry, and existing authorized downloads follow Cadence's offline policy. New sign-in or refresh that requires Firebase verification waits for connectivity. Offer local owner recovery for a lost provider account.

## Delivery after approval

| Stage | Work | Acceptance |
| --- | --- | --- |
| Provider setup | Configure isolated development and production Firebase projects, register the Android package and release signing fingerprint, enable providers, configure Apple Developer Service ID, return URL and signing key, and configure email verification/reset templates. Use a native Expo development build to validate provider callbacks. | On Fold6, each provider returns to the correct server and account after success, cancellation or an interrupted browser callback. A signed APK passes Google sign-in with the production certificate. [Expo native Firebase options](https://docs.expo.dev/guides/using-firebase/) · [Apple setup](https://firebase.google.com/docs/auth/android/apple) |
| Server and owner UI | Implement verification, durable binding, pending approval, session exchange, account unlink and per-device revocation. Retain existing enrollment capability during rollout. | Unknown accounts wait for approval. Unverified email, wrong-project tokens and revoked identities cannot obtain a session. Repeated taps yield one binding. A local owner can recover access. |
| Mobile screens and migration | Add provider choices, email flows, approval state and linking in Settings. Keep the existing native session authority. Handle server mismatch, stale callbacks, account switches and offline launch. | Upgrading a paired Fold6 preserves its session ID, local downloads, pending listening progress and bookmarks. A fresh phone signing into the approved account sees the same server-side progress. |
| Rollout | Enable on an isolated server first, then opt in the personal server. Keep old-client enrollment available during the pilot. Verify a rollback to existing enrollment before enabling the feature on the live server. | Resume *Morning Star*, advance a chapter, play a download offline, reconnect and confirm the checkpoint. Revoke one test phone and verify the other can still listen. Verify credential recovery and Apple relay email in the signed build. |

**Decisions for approval.** Start with one owner account and one trusted personal deployment. Use verified email with a password and reset flow for the email choice. Household accounts with separate progress require distinct principals and a separate design. Firebase project ownership, Apple Developer access, and actual signing/provider callbacks are implementation prerequisites to confirm during the pilot.

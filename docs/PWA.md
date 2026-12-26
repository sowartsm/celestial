# Celestial PWA (v2)

Celestial can be installed as an online-only standalone app. No new dependencies, Supabase migration, service worker, offline data store, or notification permissions have been added in this phase. The manifest launches the public exact-UID lookup; the Workspace shortcut opens the existing sign-in route, which keeps its normal role checks.

## Local Windows test

1. In the v2 directory run `git pull --ff-only`, then `npx tsc --noEmit`.
2. Restart Next.js (PowerShell: `.\node_modules\.bin\next.cmd dev -H 0.0.0.0`).
3. Visit **http://127.0.0.1:3000** in a normal Chrome/Edge window. It must be localhost/loopback (not the LAN IP), or HTTPS.
4. In DevTools > Application > Manifest, check Celestial, standalone mode, and the 192/512 icons. The manifest also exposes a Workspace shortcut.
5. Use the browser's install option or, if available, the download icon in the public header. Launch Celestial from Start and sign in using the normal staging account.
6. Test exact UID lookup, admin/friend login, refresh and sign out. If testing on another local origin, note that sessions and installed-app identities are origin-specific.
7. Stop the local server when finished; the installed local app needs the server to be running.

## Mobile

Use a verified HTTPS staging deployment for actual PWA installation. The normal HTTP LAN URL can test responsive layout, but is not suitable for installability or secure credentials. On Android use Chrome's Install app menu; on iOS use Safari's Add to Home Screen. A localhost install does not update itself to a different production URL.

## Privacy

There is deliberately no service worker or custom cache in this milestone: player responses, history, notes and auth data must not be added to Cache Storage. Existing normal browser asset caching and session behavior are unchanged. Offline player access is not supported. Later, add only versioned immutable static assets to a scoped cache and test sign-out and revocation before enabling it. Deploy behind HTTPS before sharing with friends.

## Remember sign-in

On a secure origin (HTTPS or loopback), select **Keep me signed in on this device** when signing in. Supabase stores its session tokens in browser storage, not the password or player data. Use only on a trusted device. A standalone app with a remembered session opens the workspace at launch; the normal browser home page remains a public lookup. The server rechecks account identity and membership at every directory load. Temporary restore errors can be retried. Explicit sign-out removes the saved session on that origin. No database changes are needed.

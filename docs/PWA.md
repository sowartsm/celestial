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

## Performance and session retention update

- Keep me signed in is selected by default on secure origins; uncheck it on shared devices. The existing Supabase session storage and refresh flow are retained (not password storage, not an HttpOnly cookie). Clearing browser site data, revoking access or expiring the session still requires sign-in.
- If Auth is temporarily unavailable, retry the saved session rather than entering a password again. Authentication and role checks are still server-side on every protected request.
- Initial bootstrap checks current admin membership, and only if denied checks friend membership using the same verified user identity. The normal admin directory endpoint still denies friends. No SQL migration, dependency update, database write or access-policy change is required.
- The sign-in page now loads the appropriate workspace code only after access is verified. Profile details are bounded in memory (12 cached profiles including selected/prefetched profiles), with additional eviction while hidden. Existing lightweight directory rows, selected profile, drafts and pending saves are preserved. Search and activity can fetch evicted data again. No private data is stored in Cache Storage.
- For quickest reopening, open the installed app's Workspace shortcut or bookmark `/workspace/connect`. Keep the same HTTPS origin and browser profile.
- Use the production build (`npm run build`, then `npm run start`), not the Next.js development server, when evaluating memory and startup.

### Verification after deploy

1. Confirm your host deploys the `v2` branch, run `npm ci`, `node --test tests/optimization.test.mjs`, `npx tsc --noEmit`, and `npm run build`. Node 22.12+ is recommended; the tests use Node's TypeScript support (use Node 22.18+ or 24 for the test command). Optional: `node --test tests/optimization-api.test.mjs` builds a separate mock app in a temporary directory and verifies role boundaries and Auth outages without live credentials.
2. Deploy the existing environment configuration unchanged. There is no migration.
3. Sign in once, keep the checkbox selected, close the PWA/browser, and reopen from the same browser profile. Confirm no credential entry is needed. Uncheck on a shared device; confirm explicit sign-out clears the remembered session.
4. Test an admin and a friend account, plus the public exact-UID lookup. Confirm private notes, archive controls and writes are admin-only. Check search, categories, profile reopening, encounter edits, and Activity.
5. In Chrome/Edge task manager (Shift+Esc), measure the Celestial tab's Memory footprint and JavaScript memory before and after opening many profiles. Close it to release the renderer. The browser itself and other tabs may retain shared process memory.
6. In DevTools Network, select the workspace bootstrap response and inspect Server-Timing (auth, admin_directory, friend_directory when applicable, total). Distinguish server/database time from browser transfer and initial JS. No fixed RAM or login-time guarantee is possible without measuring your actual deployment.

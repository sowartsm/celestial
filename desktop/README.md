# Celestial Desktop (Tauri 2)

A lightweight Windows desktop client for the existing Celestial v2 deployment:
https://celestial-v2-beta.vercel.app/workspace/connect

The client displays the deployed site itself, not a duplicate frontend. Existing
admin/friend/public routes, UI, authentication, API calls, Supabase policies,
notes and player operations continue to use their original implementation.
Web updates are visible when the desktop client next loads the site. Internet
access is required; there is no local server, database or offline registry.

## Install from GitHub Actions

1. In Actions, open **Celestial Desktop (Windows)** and select a successful run
   for the desktop branch.
2. Download the **Celestial-Windows-x64** artifact, extract its ZIP, and run the
   NSIS setup EXE. The plain `celestial.exe` can also be launched directly if
   Microsoft Edge WebView2 is already installed.
3. The build is unsigned unless a signing certificate is configured later.
   Check the source/run and publisher before running the binary.
4. Sign in once with **Keep me signed in on this device** checked. The app has
   its own persistent WebView2 browser profile, separate from Chrome/Edge.
   Explicit sign-out, clearing its application data, session expiry or
   access revocation can require signing in again.

The performance/session changes on PR #1 must be deployed to the **same HTTPS
origin** to obtain their cache eviction, startup and default remember-sign-in
improvements. This desktop branch does not deploy or merge the web changes.

## Build on Windows (optional)

Use Windows x64 with Microsoft Visual Studio C++ Build Tools (Desktop
development with C++), stable Rust MSVC, Node.js 22+, and WebView2.

From a clone of this branch:

```powershell
cd desktop
npm ci
npm run build
```

Outputs:
- `src-tauri/target/release/celestial.exe` (portable client, requires WebView2)
- `src-tauri/target/release/bundle/nsis/*-setup.exe` (installer)

Run the navigation isolation test with:

```powershell
cargo test --release --manifest-path src-tauri/Cargo.toml
```

## Security and resource decisions

- Exactly one window and one renderer. Reopening while already running focuses
  that instance. Closing the window exits the application; no tray icon,
  background local server, updater service or extra renderer is created.
- Reuses the system-maintained WebView2 engine; does not embed Chromium or Node.
  Production Rust binary optimized for size. No custom browser flags that
  disable isolation, GPU acceleration, cache, or security checks.
- No native commands/capabilities exposed to the hosted page. Restricts top-level
  navigation to the exact HTTPS origin and denies additional windows. HTTPS
  requests from the existing page to its normal APIs remain available.
- Existing web authentication handles tokens and roles; the shell does not
  request passwords or store tokens independently. The stable, non-incognito
  WebView2 profile retains normal website storage between launches.
- Tauri cannot remove WebView2's renderer memory. Total memory depends on the
  existing website, active profiles, Windows and WebView2. Compare total app
  process-tree RAM rather than only the tiny Rust launcher process.

## Verify on your PC

1. Sign in as your admin account, close the app after **All changes saved**, then
   reopen. Confirm session restoration and the same player directory.
2. Check public UID lookup, friend access, search, categories, notes, archive,
   encounter edits, drag-select fields, keyboard shortcuts and Copy UID.
   Confirm a friend still cannot see admin/private fields.
3. Minimize and restore. Close fully and confirm the app and its WebView2
   subprocesses exit (other apps may share the system WebView2 runtime).
4. In Windows Task Manager, expand Celestial and record the combined RAM
   immediately after opening, after opening multiple profiles, and after idle.
   Compare to the same workspace in the PWA under equivalent conditions.
5. Do not close while background saves are pending. Desktop window-close
   behavior for the browser's unsaved-changes warning must be verified on
   Windows; avoid relying on it until tested.
6. Sign out and reopen, verifying the sign-in form returns.

No database migration, server API change or environment secret is required.

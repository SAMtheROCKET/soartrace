# Soartrace Native 0.1

A native iPhone/Android glider-flight recorder and 3D replay prototype. It uses React Native views, native location services, SQLite and SVG rendering. Optional online map views use an in-app WebView for map tiles; recording and the offline 3D track do not need it.

**This repository tracks source code; preview builds are not committed.** iOS installation requires an Apple-signed build. Account and subscription flows require your own backend and store configuration.

## The product flow

| Mode | What the pilot can do | Connection required |
| --- | --- | --- |
| Guest | Record GPS, pause/resume, replay in 3D, recover one draft | No, after installation and location permission |
| Free account | Keep up to 3 flights, export GPX/CSV/JSON, sync a private library | Registration and sync need internet; downloaded flights and exports work offline |
| Pro subscription | Increase the private archive to 1,000 flights | Store purchase/restore and cloud sync need internet |

The allowance is **current saved-flight slots**, not three flights per month. Deleting a saved flight frees a slot. These are editable starting defaults, not finalized pricing. Subscription prices and renewal periods come from the App Store/Play Store products you configure.

One durable guest draft is deliberate: an app interruption must not destroy a flight. Starting another flight requires an explicit decision to replace that draft. Registration is needed to put it in the permanent library or export it. Cloud upload happens only after the pilot chooses Save. Registration asks for email; display name is optional.

A subscription expiry blocks additional saves above the free allowance. It does not remove existing flights or block their replay, export or deletion.

## Included now

- Native iOS/Android UI: Flight, Library, Account; sample flight available immediately.
- Background GPS task writes latitude, longitude, device altitude, timestamp and accuracy into on-device SQLite.
- Pause/resume creates separate segments. Late/stale fixes are rejected. Replay does not bridge gaps over 15 seconds.
- Native 3D trajectory: orbit, zoom, time slider, pause/play, 1×/8×/32× speed.
- Offline 3D track with a reference grid; free online terrain and street tile views.
- Optional Google satellite and photorealistic 3D previews using a Maps Demo Key entered on the device.
- Authenticated archive/export gates; Supabase email-link sign-in with optional code entry.
- Server-enforced quotas, private per-user rows, idempotent uploads and account deletion.
- RevenueCat integration for native store purchase, restoration and management.
- Deployment source, configuration examples and meaningful automated tests.

This first version records coordinates only. It does not measure aircraft roll, pitch, yaw, airspeed, load factor, terrain clearance, or six-axis motion. The moving replay marker is a position marker, not a measured aircraft attitude.

## Try it on a laptop, then a phone

See **[docs/SETUP.md](docs/SETUP.md)** for the full sequence, including the Android emulator path on Windows. You do not need a Mac for an EAS cloud build; local Xcode and the iOS Simulator require macOS.

1. Install a supported Node.js LTS release (this project was checked with Node 24). Extract this folder and run `npm ci`.
2. Copy `.env.example` to `.env`. Choose your own app identifiers. Leave account/store keys blank for an initial guest-only test.
3. Create your Expo/EAS project and Apple developer signing setup. Register your iPhone for an internal build.
4. Run `npx eas-cli@latest build --platform ios --profile preview` and install the signed internal build from the link EAS gives you.
5. Explore the built-in sample. Then make a short ground recording, lock the screen, walk, reopen the app, stop and replay. Validate this before any flight use.

The `preview` build embeds the app bundle, so it starts without a browser or development server. **Expo Go is not the test environment for this project**: background location and real purchases require a native development/release build.

For Android, use `npx eas-cli@latest build --platform android --profile preview`. That profile creates an APK for a device or Android Studio emulator. Android Studio emulators can run on Windows, macOS or Linux. This is the PC simulation path; a separate Windows/macOS desktop app is not included.

## Development checks

```sh
npm ci
npm run typecheck
npm test
npm run bundle:check
```

`npm start` starts Metro for an already-installed native development build. It does not turn the project into a website. Use `npm run android` with a local Android SDK, or `npm run ios` on a Mac with Xcode, to generate and compile native projects locally.

See [docs/VERIFICATION.md](docs/VERIFICATION.md) for the exact validation performed and what still needs device testing.

## Where the important pieces live

| File/folder | Responsibility |
| --- | --- |
| `App.tsx` | Native screens, recorder controls, account and paywall UI |
| `src/components/Replay3D.tsx` | Perspective projection and native SVG trajectory |
| `src/core/` | GPS validation, time interpolation, exports, demo and local quota hints |
| `src/services/recorder.ts` | Top-level background task and permission flow |
| `src/services/db.ts` | SQLite persistence, one guest draft, offline archive |
| `src/services/auth.ts` | Email link/code sign-in and secure session-token storage |
| `src/services/cloud.ts` | Account-bound uploads, sync, downloads and deletion |
| `src/services/billing.ts` | Store purchases via RevenueCat |
| `supabase/migrations/20261110000000_soartrace.sql` | Private data, authoritative quota and immutable cloud saves |
| `supabase/functions/` | Subscription reconciliation/webhook and account deletion |
| `app.config.ts`, `eas.json` | Native permissions and build profiles |
| `tests/` | Track/replay rules plus tests of the actual PostgreSQL migration |

## Practical limits

- The native background service supports screen-locked recording, but force-quitting, device restart, OS restrictions, revoked permissions, low storage or battery loss can interrupt it. A phone is not a certified flight recorder.
- No fixed GPS sample rate is guaranteed. Android requests approximately one second; actual deliveries depend on the OS, reception and motion. iOS controls its sampling cadence.
- There is a 50,000-fix limit per flight. The recorder pauses at that limit. The cloud payload limit is 16 MB.
- Altitude is device reported, never assumed to be height above ground. Missing altitude is retained as missing; the replay marks those points separately. The reference grid is at the lowest known altitude, not terrain elevation.
- Temporary export files are kept so receiving apps can finish reading them. Files older than 24 hours are removed at the next app launch; signing out/deleting an account clears this temporary export folder.
- Local files are stored in the app sandbox, not encrypted by this app. Auth tokens use the OS secure store. Android automatic backup is disabled; iOS device backups may contain local recordings according to the user's OS settings. Cloud transport uses HTTPS. This is not end-to-end encryption.
- Sync retries every 30 seconds while the app is active and on foreground return. There is also a manual sync button. Cloud transfer in the background is not implemented.
- A cached Pro allowance is usable offline for at most 72 hours and never past its known expiry. After that, reconnect before saving beyond the free allowance. Existing files still open.
- Offline saves remain pending until the server accepts them. Concurrent use on another device can fill the quota. A rejected upload stays on the phone, with a message to free a slot or upgrade.
- “Sync & download library” downloads cloud flights onto that device. Large archives need storage and time. Local lists load summaries instead of all GPS arrays at once. On-demand per-flight cloud downloads are a later improvement.
- Deleting a cloud flight removes it from the initiating device. Other devices may retain previously downloaded copies until sign-out or explicit local cleanup; exports also remain. Remote deletion propagation to those copies is not implemented.
- Account creation, live subscription transactions, SMTP delivery and native OS background behavior have not been exercised against real services/devices here. Finish the acceptance checks before distributing to pilots.

## Before release

Read [docs/SETUP.md](docs/SETUP.md) and [docs/LAUNCH.md](docs/LAUNCH.md). You own and configure the backend/store projects. Do not place server secrets in the mobile app or share signing credentials in chat. No patent filing, trademark clearance, legal ownership assessment or app-store approval is implied by this source package.

Third-party packages keep their own licenses. No open-source license has been assigned to this application's original source.

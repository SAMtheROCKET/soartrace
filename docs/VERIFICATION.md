# Verification record

## 2026-11-11 live account and flight test

- A fresh Supabase email link opened the Android emulator app and signed in the test account. The signed-in Library showed the Free plan with 0 of 3 slots used.
- An emulator GPS route produced a six-fix test recording. Saving it showed `SYNCED` in the Library; a hosted Supabase query found one flight with six fixes. Deleting it in the app returned the Library to 0 of 3, and the hosted query returned zero flights and zero fixes.
- The first attempt to start recording encountered a transient SQLite `database is locked` error. The source now retries brief SQLite lock contention and explicitly removes child fixes inside exclusive transactions, whose connections do not inherit the original connection's foreign-key setting. TypeScript and all 21 local tests passed.
- The updated Android APK (Expo build `7338da27-2a5b-4006-b5bf-fa270fdf8786`) was installed over the emulator app. Recording started without a database error, captured seven synthetic GPS fixes, and stopped into a replayable draft. Replacing that draft started a clean zero-fix recording. A second synthetic flight saved and synced, then was deleted; the Library returned to 0/3 and the hosted database again held zero flights and fixes.
- An emulator review found two misleading recorder messages: the replacement prompt called a signed-in user's draft a guest draft, and the recording notice remained after stopping. Source copy and notice handling were corrected and typechecked; these copy changes are not in the installed APK yet.
- Subscription purchase/restore, account deletion, real-device background GPS, and iPhone installation remain untested or unconfigured.

## 2026-11-10 preview and hosted backend

- Expo Android preview APK and iOS simulator build completed. The Android APK was installed and visually checked in the Pixel 9 emulator: the sample flight, free terrain map, account screen, and sign-in email form rendered. The five selectable views were checked in the previous preview. The iOS artifact has not been visually checked because this workspace is Windows.
- The `soartrace-dev` Supabase migration was applied and recorded as version `20261110133350`. Hosted queries confirmed `plan_limits`, `entitlements`, and `flights`, with row security enabled on all three. Neither anonymous nor authenticated clients have direct INSERT permission. The free and Pro limits are 3 and 1,000.
- All three Edge Functions are active with gateway JWT verification disabled, as their own handlers validate user tokens or the webhook secret. Each returned HTTP 401 to an unauthenticated POST.
- The Android package resolves `soartrace://auth/callback` to Soartrace. A real email-link sign-in, cloud save/sync, purchases, and account deletion have not yet been tested end to end.
- TypeScript checks passed. The full Node test suite passed: 19 tests, 0 failures.

## 2026-10-31 source checks

Checked in the build workspace on 2026-10-31.

| Check | Result |
| --- | --- |
| TypeScript application/config/test checks | Passed with TypeScript 6.0.3 |
| Automated tests | 18 passed, 0 failed (Node test-runner count, including the PostgreSQL parent test) |
| PostgreSQL migration | Executed in PGlite, with Supabase-style auth roles and `auth.uid()` |
| Backend Edge Function type checks | All three passed `deno check` |
| Native app bundle export | Hermes bundles generated for iOS and Android |
| Native configuration inspection | iOS background location and Android background/foreground-service permissions present |
| Android billing return path | MainActivity configured with `singleTop` launch mode |
| Transport / backup configuration | iOS arbitrary HTTP disabled; Android automatic backup disabled |
| Expo dependency alignment | Matched the installed SDK recommendations using the offline check; a final online metadata request timed out |

The automated tests cover invalid GPS data, duplicate fixes, gaps and pause segments, missing altitude, distance measurement, dateline handling, exports, sample determinism, guest/free/Pro capacity rules, anonymous access denial, cross-account data isolation, direct-write prevention, idempotent saves, subscription expiry and deletion cascades.

The PostgreSQL tests run the actual migration SQL. They do not run independent hosted Postgres connections, real Supabase authentication, Edge network calls, RevenueCat or store transactions. Deno checks validate Edge Function types, not their live integrations.

At the time of these source checks, no IPA or APK had been compiled or signed, and no native emulator was available. The later preview and emulator checks are recorded above. Metro/Hermes output alone is not proof that store entitlements or background GPS behave correctly on a device.

The native screens still need visual/accessibility inspection on real devices. The phone's locked-screen recorder, permission prompts, file-sharing receivers, battery behavior, account emails and sandbox purchases must pass the acceptance checks in `LAUNCH.md` before pilot distribution.

## Commands used

```sh
npm run typecheck
npm test
npm run bundle:check
EXPO_OFFLINE=1 CI=1 npx expo install --check
npx expo config --type introspect --json
npx --yes deno check supabase/functions/revenuecat-webhook/index.ts supabase/functions/refresh-entitlement/index.ts supabase/functions/delete-account/index.ts
```

An early interpolation assertion was corrected to use a floating-point tolerance. The runtime track behavior was unchanged. Expo's recommended TypeScript version was adopted and explicit Node test types added. The final type check passed after these changes.

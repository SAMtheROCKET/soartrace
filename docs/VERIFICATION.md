# Verification record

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

**No IPA or APK has been compiled or signed here. No iPhone, Android device or native emulator was available for visual or sensor testing.** Metro/Hermes output is not proof that native platform compilation, store entitlements or background GPS behave correctly on a device.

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

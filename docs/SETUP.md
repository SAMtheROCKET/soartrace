# Build, configure and install

## Free iPhone Home Screen preview

For an iPhone test without Apple Developer Program membership or a Mac, open the independent [Soartrace iPhone preview](https://soartrace-iphone-web.expo.app) in **Safari** on your iPhone. Tap **Page Menu → Share** (or Share directly) → **Add to Home Screen**, turn on **Open as Web App**, then tap **Add**. The Soartrace icon then launches the web app from the Home Screen. Its source and limits are documented in [`iphone-web/README.md`](../iphone-web/README.md).

This web version includes a synthetic sample, map choices, replay, guest trials and account flight history. Anyone with the link can try a guest flight; it is deleted from Soartrace after one complete replay. Registered members get three cloud-saved flights, and the owner can approve free premium access from the Account screen. Public registration uses Google sign-in and needs the Google OAuth provider configured as below; the existing email/password route is limited by Supabase's built-in email sender. Free terrain, street map and low-detail NASA imagery need no map key, but do need internet. Google satellite and Google 3D require a Google Maps demo key entered on the iPhone under About. Open the Home Screen app once online and let it load; then sample replay, the 3D track, GPX import and local flights can open offline. Map tiles cannot. It can record GPS only while open with the screen awake. To record while the iPhone is locked or another app is open, use a native GPX recorder such as [Open GPX Tracker](https://apps.apple.com/us/app/open-gpx-tracker/id984503772), export to Files, then use **Library → Import GPX flight** for replay in Soartrace. This is a separate recorder, so the Soartrace web app itself still does not record in the background. Download a flight file before relying on local storage. Use the native installation steps below when signed iOS builds become available.

### Enable Google member sign-in

In [Google Auth Platform](https://console.cloud.google.com/auth), select or create a Google Cloud project. Set its audience to **External** and request only the basic identity scopes (email and profile). Open **Clients → Create client → Web application**. Add `https://soartrace-iphone-web.expo.app` under **Authorized JavaScript origins** and `https://cfagwvromtzzzshwaiwq.supabase.co/auth/v1/callback` under **Authorized redirect URIs**. In the `soartrace-dev` Supabase project, open **Authentication → Providers → Google**, enable Google and paste the client ID and client secret into the provider settings. Keep the secret in Google/Supabase, never in `.env`, browser code or Git. The client ID is public and can be placed in `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` in the local `.env` for the in-app Google button. The Supabase **Authentication → URL Configuration → Additional Redirect URLs** list must include `https://soartrace-iphone-web.expo.app/**` (already added during initial setup). Rebuild and redeploy the web app after adding the client ID; reload it to see the Google button. Test the full sign-in and profile save on a real iPhone before inviting club members. The Google Maps demo key is unrelated to this OAuth client.

## 1. Prepare the project

### Test profiles, groups and flight review on iPhone

After a new web deployment, fully close the Home Screen app from the iPhone app switcher and reopen it while online. Future versions also have **About → Reload latest version**. In **Account**, enter first name, optional middle name, last name and country; the greeting uses the first name. **Open my groups** lets a registered member create a uniquely named group or request entry using a manager's invite code. The manager approves members; members share a cloud-saved flight from **Library → Share to a group**. Ordinary members see only their own submitted tracks; managers and the app owner can review group tracks. The app owner can also view all cloud flight logs and download an owner JSON export from **Account → Member approvals**. Keep exported profile and location data private.

Before **Record a flight** starts, choose the launch method, enter a known field elevation above MSL in metres or feet, check GPS and confirm the glider is stationary at that elevation. The app uses a local altitude offset and estimates flight phases for later review. Pilot-reviewed release and lift markers can be added after recording. For an externally recorded GPX flight, confirm that its first point is on the ground during import to apply the same local elevation reference. These labels are estimates, not certified flight events or terrain clearance. The web recorder still pauses on screen lock; use a native GPX logger for a locked-screen flight.

Use Node 22/24 LTS as supported by Expo SDK 58; this delivery was tested with Node 24. Install Git for the build tools. From this folder:

```sh
npm ci
```

Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`; macOS/Linux: `cp .env.example .env`). Choose identifiers you control, for example `com.yourname.soartrace`. Register matching identifiers in your developer consoles. Do not ship the `com.example.soartrace` fallback.

All `EXPO_PUBLIC_*` values become part of the app bundle. Supabase's publishable key and RevenueCat's platform SDK keys are intended to be public. A Supabase service-role key, RevenueCat secret API key, webhook secret, SMTP credential or Apple signing secret must never appear in them.

## 2. Build a guest-only app first

An Expo account is needed for EAS cloud builds. An EAS iPhone device build or TestFlight distribution needs an Apple Developer Program membership for signing. Android APK testing does not require publishing to Google Play. A free Apple Account can sign a personal iPhone test through Xcode on a Mac; Apple's Personal Team provisioning lasts seven days and cannot distribute through TestFlight. The iOS simulator build cannot be installed on a physical iPhone.

```sh
npx eas-cli@latest login
npx eas-cli@latest init
```

This project uses dynamic `app.config.ts`. If `eas init` asks you to insert a project ID manually, put its UUID in `EXPO_PUBLIC_EAS_PROJECT_ID`. Set your public app configuration in the corresponding EAS environment as well: `.env` is deliberately excluded from uploads. In the Expo dashboard, configure `APP_IOS_BUNDLE_ID`, `APP_ANDROID_PACKAGE` and `EXPO_PUBLIC_EAS_PROJECT_ID` for `preview`. Leave backend/billing keys blank for the guest-only build. Use the same identifiers locally and in EAS.

For your iPhone:

```sh
npx eas-cli@latest device:create
npx eas-cli@latest build --platform ios --profile preview
```

Follow EAS's Apple signing and device registration steps in your own account. The resulting internal iOS build is signed for registered devices. Install it from EAS's build link on that iPhone. Register new devices and rebuild when needed.

For an Android phone or emulator:

```sh
npx eas-cli@latest build --platform android --profile preview
```

Download the resulting APK and install it on a test device or drag it into a running Android Studio emulator. The emulator can replay the supplied synthetic flight without a GPS route injection. Real GPS altitude/accuracy and background behavior require real hardware.

For live code changes, make the `development` profile build, install it and run `npm start`. For a self-contained offline app, use `preview` or `production`, not a development build that expects Metro.

No iOS simulator runs natively on Windows/Linux. A Mac can use the `simulator` profile. EAS cloud builds let a Windows/Linux developer obtain a signed app for a real iPhone without running local Xcode.

### Map preview choices

The Flight screen includes free 3D terrain, a street map, and the original offline 3D track. The online views use OpenFreeMap map tiles and Mapterhorn elevation tiles, with their attribution displayed on the map. They need internet access; the app does not prefetch or offer offline tile downloads.

Satellite and Google 3D are also selectable. For a local prototype, open [Google's Maps Demo Key page](https://developers.google.com/maps/documentation/javascript/demo-key) with a personal Google account, create a no-cost demo key, then paste it into the app when either Google view asks for it. The key stays on that device. Demo keys have daily limits and are for prototyping, not a public release. A production build needs a billed Google Maps project, an app-owned Maps JavaScript API key, and a key restriction plan for the WebView's page origin. If you supply that public key through `EXPO_PUBLIC_GOOGLE_MAPS_KEY` in EAS, it is embedded in the app bundle. Review [Google's WebView key guidance](https://developers.google.com/maps/api-security-best-practices) before release.

## 3. Configure your Supabase project

Create a project you own, choose an appropriate region and configure its email delivery. This gives you access to account registrations and private flight records through your own dashboard; do not expose that dashboard or its admin credentials in the app.

1. Use a fresh project for the first test. The database migration and Edge Functions are already in the Supabase CLI layout under `supabase/`. Review the migration before applying it to an existing project.
2. Email authentication is enabled by default. Under Authentication → URL Configuration, add `soartrace://auth/callback` to Additional Redirect URLs. The app handles the default Magic Link email when opened on the device. It also accepts an email code if you later use custom SMTP and change the Magic Link template to show `{{ .Token }}`.
3. Set up production SMTP, email abuse/rate controls and your sender domain before a public launch. Default hosted email limits are for evaluation, not an operational email service.
4. Put the project URL and **publishable** key in `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` locally and in the selected EAS environment.
5. The app's optional display name is stored as user metadata. Do not add address, date of birth, license number or other mandatory fields without a specific product need.

Install dependencies with `npm ci`, then use the included Supabase CLI from this project folder. The project reference is the ID in the dashboard URL. Check the target project printed by `db push` before confirming its changes:

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --remote
npx supabase functions deploy
```

`supabase/config.toml` sets `verify_jwt = false` for each function. Supabase's default hosted email service is suitable only for limited testing and may send only to project team addresses; configure your own SMTP before opening registration to others. If Windows Application Control blocks the CLI executable, use an approved development machine or deployment environment rather than changing security settings. Keep the migration history consistent: editing schema directly in the dashboard SQL editor bypasses the CLI's migration tracking.

For a dashboard-only test when the CLI is unavailable, `npm run dashboard:functions` prepares standalone copies of the three functions in `.tools/supabase-dashboard/` for the Dashboard Edge Functions editor. The source files in `supabase/functions/` remain authoritative. The dashboard editor has no version history; preserve this repository and verify each deployment. Apply the SQL migration only to a fresh test project, and reconcile its migration history before later using `db push`.

The gateway JWT check is disabled deliberately. The two user endpoints validate the supplied access token with `auth.getUser()` inside the function; the webhook validates its own secret. Do not remove those checks. Never deploy a user endpoint that trusts a user ID supplied in a request body.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` in the Edge runtime; the code also accepts the legacy `SUPABASE_SERVICE_ROLE_KEY` when the newer key map is unavailable. Add the RevenueCat secrets through Supabase's secrets interface, not the mobile `.env`. `delete-account` works without RevenueCat configured for early account tests; configure its secret before enabling purchases.

Change quotas by updating the singleton row in `public.plan_limits` using an administrator connection. The defaults are three free slots and 1,000 Pro slots. Update the initial UI fallback values in `src/core/policy.ts` and related copy if you change your offering; the server remains authoritative. Keep the Pro limit at 1,000 or below until cloud-list pagination is implemented.

## 4. Configure subscriptions

Use separate staging and production projects when possible.

1. Create your app in App Store Connect / Google Play Console with the exact bundle/package identifiers.
2. Create auto-renewable subscription products, such as `soartrace_pro_monthly` and `soartrace_pro_yearly`. Choose pricing, regions, tax and commercial settings in your store accounts. No live price is hard-coded in this project.
3. Create a RevenueCat project. Connect the store applications and import the products. Add both products to the entitlement named **`pro`**, and to the default/current offering.
4. Use the platform's public SDK key in `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`. Signing in to Soartrace sets the RevenueCat App User ID to the authenticated Supabase UUID. No guest purchasing is exposed.
5. Decide RevenueCat's restore/transfer policy for account changes. Test restoring to the original account and reject unintended transfer of another user's subscription. Configure store notification forwarding as RevenueCat instructs.
6. Add a **v1-compatible secret API key** as `REVENUECAT_SECRET_KEY` to the Supabase functions. The code retrieves the current subscriber state, including expiry and grace period. It does not trust a mobile “is Pro” flag.
7. Set a long random `REVENUECAT_WEBHOOK_AUTH` secret in Supabase. In RevenueCat's webhook configuration, put that exact value in the Authorization header and point to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/revenuecat-webhook`. Subscribe to all relevant events, including transfers.
8. In a staging backend only, set `ALLOW_SANDBOX_PURCHASES=true` for TestFlight/Play test purchases. Production should reject sandbox purchases by leaving it unset or false. Do not connect a public production app to a staging entitlement database.
9. Supply public HTTPS privacy/terms URLs before testing the paywall. `billingReady` stays false without them and without the relevant platform key.
10. Test buy, renewal, restore, refund, cancellation, expiry, grace period, account switching and account deletion. A cancellation normally leaves access until its effective expiry. Existing flights remain readable either way.

The webhook authenticates its caller and reads the provider's latest state instead of applying event deltas. A late webhook for a deleted Supabase user is ignored. Provider failures return a retryable failure. There is no billing reconciliation cron yet; configure webhook failure monitoring and reconciliation before scale. The refresh endpoint runs after purchase/restore, with a short request throttle.

Store purchases are real-money operations in production. Use test accounts/test tracks while validating. The source package itself does not charge anyone.

## 5. Policies, release and ownership

Set `EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_TERMS_URL` and `EXPO_PUBLIC_SUPPORT_EMAIL` to your own published resources. Provide the external account-deletion web resource Google Play requires. The in-app path is Account → Delete account and data. Deleting an account does not cancel its store subscription; the app offers a manage-subscription action before deletion.

Set the production EAS environment, then:

```sh
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest build --platform android --profile production
```

The production build hook rejects missing configuration and example app identifiers. It checks configuration presence, not whether your services, legal documents or store products are correctly set up.

After reviewing the actual build and completing device tests, use EAS Submit / App Store Connect for TestFlight and the App Store, and a Play internal test track before production. Store review and developer eligibility requirements still apply. This project has not been submitted.

Choose whether your individual business or club owns each developer account, backend project, domain and store listing before launch. A store account identity and a patent inventorship/ownership determination are separate matters.

## Official references checked 2026-11-10

- Expo native builds: https://docs.expo.dev/build/setup/
- Apple free personal-device testing and provisioning limits: https://developer.apple.com/help/account/basics/about-your-developer-account
- Expo iOS simulator build distinction: https://docs.expo.dev/build-reference/simulators/
- Expo location behavior and background limitations: https://docs.expo.dev/versions/latest/sdk/location/
- Supabase native auth: https://supabase.com/docs/guides/auth/quickstarts/react-native
- Supabase mobile email links: https://supabase.com/docs/guides/auth/native-mobile-deep-linking
- Supabase free-tier email template restriction: https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier
- Supabase per-user row security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase CLI project layout and migration deployment: https://supabase.com/docs/guides/local-development/cli-workflows and https://supabase.com/docs/guides/deployment/database-migrations
- Supabase function deployment: https://supabase.com/docs/guides/functions/deploy
- Supabase Edge Function secret keys: https://supabase.com/docs/guides/functions/secrets
- RevenueCat React Native: https://www.revenuecat.com/docs/getting-started/installation/reactnative
- RevenueCat current customer model: https://www.revenuecat.com/docs/api-v1/customer-info-model
- RevenueCat webhooks: https://www.revenuecat.com/docs/integrations/webhooks

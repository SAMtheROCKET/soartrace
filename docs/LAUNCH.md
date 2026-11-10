# Product and launch decisions

## Business model implemented

Free download and guest recording reduce friction. Registration creates a private account with cloud storage, device sync and data downloads. A paid subscription increases archive capacity. The initial 3/1,000-slot allowances are configurable and should be tested with your club before choosing a price.

An account is a continuing service relationship, not permission to send marketing. Only send marketing if you establish the appropriate separate consent. No marketing email, ads, analytics trackers, public social feed or sale of flight data is implemented.

Apple's account rules require a meaningful account purpose and relevant personal details. The cloud library/sync makes that purpose concrete. **Gating purely local file export or local retention behind registration may still draw review questions**; if required, allow local exports as a guest while retaining the paid cloud service. This delivery implements your requested gate, but does not guarantee review acceptance.

Subscriptions are wired through native store billing by default. Payment rules and permitted alternatives vary by storefront and program; confirm the rules for your actual release markets. RevenueCat is an implementation choice, not a requirement to own your product.

## Costs to budget

| Item | Why it exists |
| --- | --- |
| Apple Developer Program | Signing/distributing through TestFlight and the App Store; currently US$99 per membership year or applicable local price |
| Google Play developer registration | Publishing on Play; currently US$25 one-time registration fee |
| Cloud database, backups and email delivery | Accounts, flight storage, sync and sign-in emails; usage and service plan determine cost |
| Subscription service/store fees | RevenueCat usage terms and store commissions depend on your programs and revenue |
| Build service | EAS has a free offering; build quotas/priority and later plans may have costs |
| Support, policy hosting and monitoring | Needed to operate a paid service reliably |

Free for the pilot does not mean zero operating cost. There is no hardware purchase needed for the first prototype; validate your existing iPhone's reception and background behavior first.

## Release acceptance checks

Perform these on a real iPhone and at least one Android phone, not just an emulator:

1. Fresh installation: sample replay works offline and asks for no location permission.
2. GPS permission denied: sample replay still works; recording explains what is needed.
3. Record outdoors, lock screen for at least 20 minutes, reopen, stop, inspect timestamps and gaps. Test a longer session for battery and temperature.
4. Pause/resume, incoming call, OS interruption, app restart, permission revocation and low storage: show a recoverable draft and genuine gaps, never an invented continuous route.
5. Force-quit and reboot: no promise of continuous recording; recovery must not silently claim that it continued.
6. Poor GNSS reception / missing altitude: no zero-filled altitude masquerading as a real measurement.
7. Guest new-recording action: explicit replace/replay decision before overwriting the draft.
8. Account A saves; Account B cannot see, export or reassign those flights. Repeat while sync is pending and while switching accounts.
9. Fourth free save rejected by the server even using a modified client; an interrupted duplicate upload consumes only one slot.
10. Offline signed-in save stays pending, survives restart and retries when the app is active online. A quota rejection keeps the local copy.
11. Sandbox subscription buy/restore, expiry/refund and a grace period update server entitlement correctly. Expiry leaves saved flights available.
12. Export GPX, JSON and CSV to Files/another app; reopen and inspect the output. Exported GPX is a personal track, not a certified IGC competition log.
13. Account deletion removes database rows and provider customer data. Deletion failure can be retried. Store subscription cancellation is separate and clearly explained.
14. Screen reader labels, larger text, small screens, iPad layout and Japanese locale/time zone: verify layout and reading order. English UI is the first version; Japanese translation is not included yet.

## Operational work before public release

- Publish a real privacy policy and terms with the responsible business/club name, contact, data uses, providers, retention periods, deletion process and relevant international data handling.
- Complete App Store privacy disclosures and Google Play Data Safety declarations from the actual configured app/SDK behavior. Precise location linked to an account, email, optional display name and subscription/customer identifiers must be considered.
- Complete any background-location declarations/review material required by the stores. The permission screen must explain recording while the app is not visible.
- Provide a public account-deletion request page for Google Play and a working verified-identity deletion process; none is deployed by this package.
- Set operational retention and backup-expiry schedules. The account-deletion function removes live account rows; provider/backup retention depends on your configured services and legal obligations.
- Monitor auth abuse, email delivery, database storage, upload sizes, webhook failures and entitlement drift. Add a reconciliation job and audit trail appropriate to your release scale.
- Validate real concurrent saves on hosted PostgreSQL. The function uses a per-account advisory transaction lock; the local PGlite tests validate its quota behavior but do not simulate independent server connections.
- Add remote deletion propagation or device-local library cleanup controls before presenting cross-device deletion as immediate. Existing local copies and exported files can outlive a cloud deletion.
- Decide if cloud library download should become on-demand for larger archives. The prototype's explicit sync button downloads the library sequentially.
- App Store screenshots, Japanese translations, support content, rate-limit/CAPTCHA strategy and store-review access still need preparation.

## Official policy/cost references checked 2026-10-31

- Apple review (account requirements, data minimization, in-app purchase): https://developer.apple.com/app-store/review/guidelines/
- Apple account deletion: https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Google Play payments: https://support.google.com/googleplay/android-developer/answer/9858738
- Google Play account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Apple membership: https://developer.apple.com/help/account/membership/program-enrollment/
- Play registration: https://support.google.com/googleplay/android-developer/answer/6112435

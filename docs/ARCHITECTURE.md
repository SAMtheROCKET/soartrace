# Soartrace code map

## Entry points

- `index.ts` starts the Expo native app in `App.tsx`.
- `iphone-web/dist/index.html` loads the Home Screen web app. Its final
  deferred script is `app.js`, which connects controls and starts `init()`.
- `iphone-web/expo-host/scripts/overlay-pwa.mjs` copies the maintained web
  app into Expo's static web export after `expo export`.
- `scripts/render_icon.py` renders shared icon assets. It imports geometry
  from `scripts/icon_geometry.py` and runs only through its main guard.

## Native modules

- `src/core/` holds flight models, calculations, policy and demo data.
- `src/services/` owns recording, local storage, cloud sync, authentication,
  billing and exports. React views call these services rather than touching
  the storage or location APIs directly.
- `src/components/` holds reusable controls and map or replay views.
- `src/styles/appStyles.ts` holds the native palette and layout styles.

## Home Screen web modules

The web app uses deferred classic scripts so it works in the existing Expo
static host without an additional bundling step. The source order in
`index.html` is part of its module contract. `sw.js` lists each required
file for offline loading and uses a new cache name for each deployment.

- `flight-math.js` calculates route statistics, interpolation and demo data.
- `flight-store.js` is the IndexedDB adapter.
- `account.js` handles Supabase account and group requests.
- `gpx-import.js` parses imported tracks.
- `phase-analysis.js` estimates flight phases for pilot review.
- `map-view.js` renders selectable online map layers.
- `track3d-view.js` projects recorded fixes onto the offline orbit view.
- `recording.js` handles the visible-page GPS recording workflow.
- `flight-export.js` creates GPX, CSV and JSON downloads.
- `account-views.js` renders account, administrator and group screens.
- `app.js` owns the shared screen state, remaining UI rendering and event
  registration.

The web recorder pauses when the page leaves the foreground. This is an iOS
web platform limit; it must not be described as a background flight recorder.
The future Overland integration belongs on the separate feature branch and
needs its own ingest, authentication and track-quality checks before use.

## Refactor conventions

TypeScript uses descriptive names, explicit public input and output types,
and short single-purpose helpers. Python variables include a descriptive
type suffix, constants appear near the imports, and scripts use a main guard.
New functions should document their action, arguments, return value and
important limitations. Keep helpers around 40–50 lines and source lines
around 80 columns; split long branches into named operations.

## Verification

Run `npm run typecheck` and `npm test` for the native code. Run
`node --test --test-concurrency=1 iphone-web/tests/*.cjs` and
`npm run build:web --prefix iphone-web/expo-host` for the Home Screen app.
The web tests include a script-order and offline-manifest check. Native GPS
background behavior still requires a physical-device test; these commands
cannot establish its accuracy or reliability.

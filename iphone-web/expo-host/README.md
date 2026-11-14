# Expo Hosting wrapper

This small Expo Router project publishes the static Soartrace Home Screen app from `../dist/` on the owner's Expo account. Its exported placeholder page is replaced by `scripts/overlay-pwa.mjs`; the app's real source remains in `../dist/`.

From this directory, run `npm ci`, `npm run build:web`, then `npx eas-cli@latest deploy --prod`. The linked Expo project ID is in `app.json`. The production URL is <https://soartrace-iphone-web.expo.app>. Keep API secrets out of this static export.

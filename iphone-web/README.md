# Soartrace iPhone Home Screen preview

This is a small web app for testing Soartrace on a physical iPhone without Apple Developer Program enrollment. It is separate from the Expo native app in the repository root. The independent preview is published on the owner's free Expo Hosting account at <https://soartrace-iphone-web.expo.app>.

Open that link in Safari on the iPhone, then use Page Menu → Share (or Share directly) → Add to Home Screen. Turn on **Open as Web App** and tap Add. Tap the Soartrace icon to open it without Safari's address bar. Test the sample replay and map choices first. The free terrain and street map need internet. Satellite and Google 3D need a Google Maps demo key entered under About on that iPhone; demo keys are for prototyping and subject to Google limits.

The web app can record GPS while visible and the screen stays awake. iOS suspends web recording when the screen locks or the app leaves the foreground. It pauses the draft on page hide; resume it when back in the app. Flights are stored only in this web app's local IndexedDB, with GPX, JSON and CSV downloads for backup. This version does not use the native app's Supabase account, sync or subscriptions. Safari may remove local website data, so download flights you want to keep. It is for post-flight review, not navigation or safety use.

The buildless static source is in `dist/`. A static web server can serve it locally for development; HTTPS is needed for GPS on the iPhone. `expo-host/` wraps the static app for deployment to Expo Hosting under the owner's account. The older `.openai/hosting.json` identifies the private ChatGPT Sites backup; it is not the iPhone link. Keep API secrets out of this directory.

/** Validate required public values in production EAS builds. */

const REQUIRED_PRODUCTION_KEYS = [
  "APP_IOS_BUNDLE_ID",
  "APP_ANDROID_PACKAGE",
  "EXPO_PUBLIC_EAS_PROJECT_ID",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "EXPO_PUBLIC_REVENUECAT_IOS_KEY",
  "EXPO_PUBLIC_REVENUECAT_ANDROID_KEY",
  "EXPO_PUBLIC_PRIVACY_URL",
  "EXPO_PUBLIC_TERMS_URL",
  "EXPO_PUBLIC_SUPPORT_EMAIL",
];
const HTTPS_CONFIGURATION_KEYS = [
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_PRIVACY_URL",
  "EXPO_PUBLIC_TERMS_URL",
];
const APP_IDENTIFIER_KEYS = ["APP_IOS_BUNDLE_ID", "APP_ANDROID_PACKAGE"];

/**
 * Check that a build includes every required production setting.
 * @param {NodeJS.ProcessEnv} environment - Build environment values.
 * @returns {void} Nothing when all required values are present.
 * @warning This checks presence, not working services or store setup.
 */
function requireProductionSettings(environment) {
  const missingKeys = REQUIRED_PRODUCTION_KEYS.filter(
    (configurationKey) => !environment[configurationKey],
  );
  if (missingKeys.length > 0) {
    throw new Error(
      `Production setup incomplete: ${missingKeys.join(", ")}. ` +
        "Use the preview profile for guest-only tests.",
    );
  }
}

/**
 * Reject placeholder URLs and app identifiers in a production build.
 * @param {NodeJS.ProcessEnv} environment - Build environment values.
 * @returns {void} Nothing when the public identifiers look valid.
 * @warning This does not verify ownership of domains or identifiers.
 */
function rejectPlaceholderSettings(environment) {
  for (const configurationKey of HTTPS_CONFIGURATION_KEYS) {
    const configuredUrl = new URL(environment[configurationKey]);
    if (
      configuredUrl.protocol !== "https:" ||
      configuredUrl.hostname.endsWith("example.com")
    ) {
      throw new Error(`${configurationKey} needs a real HTTPS URL.`);
    }
  }
  for (const configurationKey of APP_IDENTIFIER_KEYS) {
    const identifier = environment[configurationKey];
    if (
      identifier.startsWith("com.example.") ||
      identifier.startsWith("com.yourcompany.")
    ) {
      throw new Error(`Choose your own ${configurationKey}.`);
    }
  }
}

/**
 * Run the EAS post-install configuration gate.
 * @returns {void} Nothing after reporting the selected build profile.
 * @warning Store setup and physical device testing remain separate gates.
 */
function main() {
  if (process.env.EAS_BUILD_PROFILE !== "production") {
    console.log(
      "Development/preview: account and store services may be unconfigured.",
    );
    return;
  }
  requireProductionSettings(process.env);
  rejectPlaceholderSettings(process.env);
  console.log(
    "Required production configuration is present. " +
      "Store setup and device testing are still required.",
  );
}

main();

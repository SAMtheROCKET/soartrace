const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");
module.exports = (config) =>
  withAndroidManifest(config, (mod) => {
    // Store verification may return through an external bank/payment activity.
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(
      mod.modResults,
    );
    activity.$["android:launchMode"] = "singleTop";
    return mod;
  });

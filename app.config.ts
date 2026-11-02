import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "Soartrace",
  owner: "sambitsupriyadash",
  slug: "soartrace-native",
  version: "0.1.0",
  scheme: "soartrace",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: process.env.APP_IOS_BUNDLE_ID || "com.example.soartrace",
    supportsTablet: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
        NSAllowsLocalNetworking: process.env.EAS_BUILD_PROFILE !== "production",
      },
    },
  },
  android: {
    allowBackup: false,
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
    package: process.env.APP_ANDROID_PACKAGE || "com.example.soartrace",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#081D27",
    },
  },
  plugins: [
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Soartrace records your position and altitude to replay a flight you start.",
        locationAlwaysAndWhenInUsePermission:
          "Allow background location so your flight continues recording when the screen is locked. Tracking stops when you stop the recording.",
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    ["expo-secure-store", { configureAndroidBackup: true }],
    "expo-sqlite",
    "./plugins/withBillingLaunchMode.js",
  ],
  extra: process.env.EXPO_PUBLIC_EAS_PROJECT_ID
    ? { eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID } }
    : {},
};
export default config;

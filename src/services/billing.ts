import { Platform, Linking } from "react-native";
import Purchases, { type PurchasesPackage } from "react-native-purchases";
import { supabase } from "./auth";
const key =
  Platform.OS === "ios"
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
export const billingReady =
  !!key &&
  !!process.env.EXPO_PUBLIC_PRIVACY_URL &&
  !!process.env.EXPO_PUBLIC_TERMS_URL;
let configured = false,
  currentUser: string | null = null;
export async function configureBilling(userId: string) {
  if (!billingReady)
    throw new Error(
      "Subscriptions are not configured in this build. No purchase will be charged.",
    );
  if (!configured) {
    Purchases.configure({ apiKey: key!, appUserID: userId });
    configured = true;
    currentUser = userId;
  } else if (currentUser !== userId) {
    await Purchases.logIn(userId);
    currentUser = userId;
  }
}
export async function offerings(userId: string) {
  await configureBilling(userId);
  return (
    (await Purchases.getOfferings()).current?.availablePackages ?? []
  ).filter((p) => !!p.product.subscriptionPeriod);
}
async function reconcile() {
  if (!supabase) throw new Error("Sign in to sync your subscription.");
  const { error } = await supabase.functions.invoke("refresh-entitlement");
  if (error)
    throw new Error(
      "Purchase received by the store. Connect and use Restore purchases to finish syncing your plan.",
    );
}
export async function purchase(userId: string, item: PurchasesPackage) {
  await configureBilling(userId);
  await Purchases.purchasePackage(item);
  await reconcile();
}
export async function restore(userId: string) {
  await configureBilling(userId);
  await Purchases.restorePurchases();
  await reconcile();
}
export async function manageSubscription(userId: string) {
  await configureBilling(userId);
  const info = await Purchases.getCustomerInfo();
  const url =
    info.managementURL ||
    (Platform.OS === "ios"
      ? "https://apps.apple.com/account/subscriptions"
      : "https://play.google.com/store/account/subscriptions");
  await Linking.openURL(url);
}
export async function billingSignOut() {
  if (configured) {
    await Purchases.logOut();
    currentUser = null;
  }
}

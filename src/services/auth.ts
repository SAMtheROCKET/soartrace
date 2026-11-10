import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { createClient, processLock } from "@supabase/supabase-js";
import { emailCallback, emailLinkTokens } from "../core/authLink";

// Split session values into small items. A new index is committed only after all chunks exist.
const storage = {
  async getItem(key: string) {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    const meta = JSON.parse(raw) as { generation: string; count: number };
    if (!Number.isInteger(meta.count) || meta.count < 1 || meta.count > 200)
      return null;
    const values = await Promise.all(
      Array.from({ length: meta.count }, (_, i) =>
        SecureStore.getItemAsync(`${key}.${meta.generation}.${i}`),
      ),
    );
    return values.every((v) => v !== null) ? values.join("") : null;
  },
  async setItem(key: string, value: string) {
    const old = await SecureStore.getItemAsync(key),
      generation = Crypto.randomUUID(),
      count = Math.ceil(value.length / 400);
    for (let i = 0; i < count; i++)
      await SecureStore.setItemAsync(
        `${key}.${generation}.${i}`,
        value.slice(i * 400, (i + 1) * 400),
        { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY },
      );
    await SecureStore.setItemAsync(key, JSON.stringify({ generation, count }), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    if (old) {
      const m = JSON.parse(old);
      await Promise.all(
        Array.from({ length: m.count }, (_, i) =>
          SecureStore.deleteItemAsync(`${key}.${m.generation}.${i}`),
        ),
      );
    }
  },
  async removeItem(key: string) {
    const old = await SecureStore.getItemAsync(key);
    await SecureStore.deleteItemAsync(key);
    if (old) {
      const m = JSON.parse(old);
      await Promise.all(
        Array.from({ length: m.count }, (_, i) =>
          SecureStore.deleteItemAsync(`${key}.${m.generation}.${i}`),
        ),
      );
    }
  },
};
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
  key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
export const backendReady = url.startsWith("https://") && key.length > 10;
export const supabase = backendReady
  ? createClient(url, key, {
      auth: {
        storage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        lock: processLock,
      },
    })
  : null;
if (supabase)
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
export async function sendCode(email: string, name = "") {
  if (!supabase)
    throw new Error(
      "Account service is not configured in this build. Guest recording and replay are available.",
    );
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("Enter a valid email address.");
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: emailCallback,
      data: name.trim() ? { display_name: name.trim().slice(0, 60) } : {},
    },
  });
  if (error) throw error;
}
export async function completeEmailLink(link: string) {
  if (!supabase) return null;
  const tokens = emailLinkTokens(link);
  if (!tokens) return null;
  const { data, error } = await supabase.auth.setSession(tokens);
  if (error) throw error;
  return data.user;
}
export async function verifyCode(email: string, token: string, name: string) {
  if (!supabase) throw new Error("Account service is unavailable.");
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });
  if (error) throw error;
  if (name.trim())
    await supabase.auth.updateUser({
      data: { display_name: name.trim().slice(0, 60) },
    });
  return data.user;
}

import { createClient } from "npm:@supabase/supabase-js@2.118.0";
export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
export function admin() {
  const availableKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = availableKeys
    ? (JSON.parse(availableKeys) as Record<string, string>).default
    : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("admin_key_unavailable");
  return createClient(Deno.env.get("SUPABASE_URL")!, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function authenticatedUser(req: Request) {
  const bearer = req.headers.get("Authorization");
  if (!bearer?.startsWith("Bearer ")) throw new Error("unauthorized");
  const { data, error } = await admin().auth.getUser(bearer.slice(7));
  if (error || !data.user) throw new Error("unauthorized");
  return data.user;
}
export const uuid = (s: unknown): s is string =>
  typeof s === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    s,
  );
export async function refreshEntitlement(userId: string) {
  if (!uuid(userId)) throw new Error("invalid_user");
  const { data: account, error: accountError } =
    await admin().auth.admin.getUserById(userId);
  if (accountError?.status === 404 || accountError?.code === "user_not_found")
    return { pro_until: null };
  if (accountError || !account.user) throw new Error("account_lookup_failed");
  const secret = Deno.env.get("REVENUECAT_SECRET_KEY");
  if (!secret) throw new Error("billing_not_configured");
  const res = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!res.ok) throw new Error("billing_provider_unavailable");
  const payload = await res.json();
  const entitlement = payload.subscriber?.entitlements?.pro;
  // This product sells recurring subscriptions only; non-expiring entitlements are not enabled.
  const expires = entitlement?.expires_date
    ? Date.parse(entitlement.expires_date)
    : NaN;
  const grace = entitlement?.grace_period_expires_date
    ? Date.parse(entitlement.grace_period_expires_date)
    : NaN;
  const until = Math.max(
    Number.isFinite(expires) ? expires : 0,
    Number.isFinite(grace) ? grace : 0,
  );
  const subscription = entitlement?.product_identifier
    ? payload.subscriber?.subscriptions?.[entitlement.product_identifier]
    : null;
  const sandbox = subscription?.is_sandbox === true;
  const allowed =
    !!subscription &&
    !subscription.refunded_at &&
    (!sandbox || Deno.env.get("ALLOW_SANDBOX_PURCHASES") === "true");
  const proUntil =
    allowed && until > Date.now() ? new Date(until).toISOString() : null;
  const { error } = await admin().from("entitlements").upsert({
    owner_id: userId,
    pro_until: proUntil,
    checked_at: new Date().toISOString(),
  });
  // Late delivery after account deletion is harmless. Do not recreate deleted users.
  if (error && error.code !== "23503")
    throw new Error("entitlement_write_failed");
  return { pro_until: proUntil };
}

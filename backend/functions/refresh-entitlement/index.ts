import {
  admin,
  authenticatedUser,
  cors,
  refreshEntitlement,
  respond,
} from "../_shared/server.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST")
    return respond({ error: "method_not_allowed" }, 405);
  try {
    const user = await authenticatedUser(req);
    // Rate-limit reconciliation to one provider request per user every ten seconds.
    const { data } = await admin()
      .from("entitlements")
      .select("checked_at,pro_until")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (data && Date.now() - Date.parse(data.checked_at) < 10000)
      return respond({ pro_until: data.pro_until });
    return respond(await refreshEntitlement(user.id));
  } catch (e) {
    const unauthorized = e instanceof Error && e.message === "unauthorized";
    return respond(
      {
        error: unauthorized
          ? "unauthorized"
          : "Could not refresh subscription. Retry shortly.",
      },
      unauthorized ? 401 : 503,
    );
  }
});

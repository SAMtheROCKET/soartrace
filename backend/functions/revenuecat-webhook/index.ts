import { refreshEntitlement, respond, uuid } from "../_shared/server.ts";
// Configure an Authorization header in RevenueCat. Never use this shared secret in the app.
Deno.serve(async (req) => {
  if (req.method !== "POST")
    return respond({ error: "method_not_allowed" }, 405);
  const expected = Deno.env.get("REVENUECAT_WEBHOOK_AUTH");
  if (!expected || req.headers.get("Authorization") !== expected)
    return respond({ error: "unauthorized" }, 401);
  try {
    const body = await req.json(),
      event = body.event;
    if (!event) return respond({ error: "invalid_event" }, 400);
    if (event.type === "TEST") return respond({ received: true });
    const ids = new Set(
      [
        event.app_user_id,
        event.original_app_user_id,
        ...(event.aliases ?? []),
        ...(event.transferred_from ?? []),
        ...(event.transferred_to ?? []),
      ].filter(uuid),
    );
    if (ids.size > 25) return respond({ error: "too_many_ids" }, 400);
    // Query the authoritative current subscriber state; do not apply out-of-order event deltas.
    for (const id of ids) await refreshEntitlement(id);
    return respond({ received: true });
  } catch {
    return respond({ error: "retry_later" }, 503);
  }
});

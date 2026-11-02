import { admin, authenticatedUser, cors, respond } from "../_shared/server.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST")
    return respond({ error: "method_not_allowed" }, 405);
  try {
    const user = await authenticatedUser(req),
      secret = Deno.env.get("REVENUECAT_SECRET_KEY");
    // Removing customer data does NOT cancel the store subscription; the app explains this.
    // Delete provider data before deleting auth, so a provider failure is safely retryable.
    if (secret) {
      const r = await fetch(
        `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!r.ok && r.status !== 404) throw new Error("provider_delete_failed");
    }
    const { error } = await admin().auth.admin.deleteUser(user.id);
    if (error) throw error;
    // flights and entitlements cascade with auth.users.
    return respond({ deleted: true });
  } catch (e) {
    const unauthorized = e instanceof Error && e.message === "unauthorized";
    return respond(
      {
        error: unauthorized
          ? "unauthorized"
          : "Deletion incomplete. Please retry.",
      },
      unauthorized ? 401 : 503,
    );
  }
});

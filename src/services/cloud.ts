import { supabase } from "./auth";
import {
  library,
  markSaved,
  markSynced,
  syncError,
  cachedStatus,
  cacheStatus,
  importCloud,
  readFlight,
  removeFlight,
  purgeAccount,
} from "./db";
import { canArchive } from "../core/policy";
import { fileFor, MAX_FIXES } from "../core/flight";
import type { FlightFile, LibraryStatus } from "../core/types";
const syncing = new Map<string, Promise<void>>();
function client() {
  if (!supabase) throw new Error("Account service is not configured.");
  return supabase;
}
export async function refreshStatus(owner: string): Promise<LibraryStatus> {
  const { data, error } = await client().rpc("library_status", {
    p_expected_owner: owner,
  });
  if (error) throw error;
  const s: LibraryStatus = {
    count: data.count,
    freeLimit: data.free_limit,
    proLimit: data.pro_limit,
    proUntil: data.pro_until ? Date.parse(data.pro_until) : null,
    checkedAt: Date.now(),
  };
  await cacheStatus(owner, s);
  return s;
}
export async function saveToLibrary(id: string, owner: string) {
  const f = await readFlight(id);
  if (!f || f.state !== "ready")
    throw new Error("Stop the recording before saving.");
  if (f.ownerId && f.ownerId !== owner)
    throw new Error("This flight belongs to another account.");
  if (f.fixes.length < 2)
    throw new Error("A flight needs at least two recorded fixes.");
  if (!f.saved) {
    let status = await cachedStatus(owner);
    try {
      status = await refreshStatus(owner);
    } catch {
      /* Offline saves remain pending until the server accepts them. */
    }
    const gate = canArchive(owner, (await library(owner)).length, status);
    if (!gate.allowed)
      throw new Error(
        `Your plan has ${gate.limit} saved-flight slots. Delete a saved flight to free a slot, or upgrade your plan.`,
      );
    await markSaved(id, owner);
  }
  await syncPending(owner);
}
export function syncPending(owner: string) {
  const pending = syncing.get(owner);
  if (pending) return pending;
  const work = (async () => {
    for (const entry of await library(owner)) {
      if (!entry.pendingSync) continue;
      const f = await readFlight(entry.id);
      if (!f) continue;
      const { error } = await client().rpc("save_flight", {
        p_id: f.id,
        p_document: fileFor(f),
        p_expected_owner: owner,
      });
      if (error) {
        await syncError(
          f.id,
          error.message.includes("quota_exceeded")
            ? "Cloud library is full. This flight remains on this phone. Free a slot or upgrade, then sync."
            : "Sync pending. This flight remains on this phone. Connect and retry.",
        );
        continue;
      }
      await markSynced(f.id);
    }
    try {
      await refreshStatus(owner);
    } catch {
      /* Cached quota only affects new saves, never access to existing flights. */
    }
  })().finally(() => syncing.delete(owner));
  syncing.set(owner, work);
  return work;
}
export async function pullLibrary(owner: string) {
  await syncPending(owner);
  // Fetch one flight at a time: a large archive should not load all raw tracks in one response.
  const { data: ids, error } = await client()
    .from("flights")
    .select("id")
    .eq("owner_id", owner)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  for (const row of ids ?? []) {
    const existing = await readFlight(row.id);
    if (existing) continue;
    const { data, error: e } = await client()
      .from("flights")
      .select("document")
      .eq("id", row.id)
      .eq("owner_id", owner)
      .single();
    if (e) throw e;
    const file = data.document as FlightFile;
    if (
      file.schema === "soartrace/1" &&
      Array.isArray(file.fixes) &&
      file.fixes.length <= MAX_FIXES
    )
      await importCloud(owner, file);
  }
}
export async function deleteSavedFlight(id: string, owner: string) {
  const f = await readFlight(id);
  if (!f || f.ownerId !== owner)
    throw new Error("Flight not found in your library.");
  // Always confirm deletion online, even for an interrupted save that has not yet been acknowledged locally.
  const { error } = await client()
    .from("flights")
    .delete()
    .eq("id", id)
    .eq("owner_id", owner);
  if (error) throw error;
  await removeFlight(id);
  await refreshStatus(owner);
}
export async function deleteAccount(owner: string) {
  const { error } = await client().functions.invoke("delete-account");
  if (error)
    throw new Error(
      "Account deletion could not finish. Check your connection and try again.",
    );
  await purgeAccount(owner);
  await client().auth.signOut({ scope: "local" });
}

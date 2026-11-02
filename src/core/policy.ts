import type { LibraryStatus } from "./types";
export const DEFAULT_FREE_LIMIT = 3;
export const DEFAULT_PRO_LIMIT = 1000;
export const OFFLINE_STATUS_TTL = 72 * 60 * 60 * 1000;
export function activePro(status: LibraryStatus | null, now = Date.now()) {
  return (
    !!status &&
    status.proUntil !== null &&
    status.proUntil > now &&
    status.checkedAt <= now &&
    now - status.checkedAt < OFFLINE_STATUS_TTL
  );
}
export function canArchive(
  userId: string | null,
  localCount: number,
  status: LibraryStatus | null,
  now = Date.now(),
) {
  if (!userId) return { allowed: false, reason: "account" as const, limit: 0 };
  const limit = activePro(status, now)
    ? status!.proLimit
    : (status?.freeLimit ?? DEFAULT_FREE_LIMIT);
  return {
    allowed: Math.max(localCount, status?.count ?? 0) < limit,
    reason: "quota" as const,
    limit,
  };
}
// The client is a convenience gate. The database RPC separately enforces every cloud save.

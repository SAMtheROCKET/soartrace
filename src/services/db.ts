import * as SQLite from "expo-sqlite";
import * as Crypto from "expo-crypto";
import type {
  Fix,
  Flight,
  FlightState,
  LibraryStatus,
  FlightFile,
  FlightSummary,
} from "../core/types";
import { cleanFix, MAX_FIXES, normalizeFixes } from "../core/flight";
import { retryBusy } from "../core/sqlite-retry";

type Row = {
  id: string;
  name: string;
  created_at: number;
  state: FlightState;
  owner_id: string | null;
  saved: number;
  pending_sync: number;
  cloud_saved: number;
  demo: number;
  error: string | null;
  eligible_from: number;
  segment_pending: number;
};
let database: Promise<SQLite.SQLiteDatabase> | undefined;
export function db() {
  return (database ??= (async () => {
    const d = await SQLite.openDatabaseAsync("soartrace-v1.db");
    await d.execAsync(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS flights(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at INTEGER NOT NULL,state TEXT NOT NULL,owner_id TEXT,saved INTEGER NOT NULL DEFAULT 0,pending_sync INTEGER NOT NULL DEFAULT 0,cloud_saved INTEGER NOT NULL DEFAULT 0,demo INTEGER NOT NULL DEFAULT 0,error TEXT,eligible_from INTEGER NOT NULL,segment_pending INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS fixes(flight_id TEXT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,t INTEGER NOT NULL,lat REAL NOT NULL,lon REAL NOT NULL,alt REAL,accuracy REAL,altitude_accuracy REAL,ground_speed REAL,segment_start INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(flight_id,t));
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
    return d;
  })());
}
export async function setSetting(key: string, value: string) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync(
      "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
      key,
      value,
    ),
  );
}
export async function setting(key: string) {
  return (
    (
      await (
        await db()
      ).getFirstAsync<{ value: string }>(
        "SELECT value FROM settings WHERE key=?",
        key,
      )
    )?.value ?? null
  );
}
export async function createRecording(replace: boolean) {
  const d = await db(),
    id = Crypto.randomUUID(),
    now = Date.now();
  await retryBusy(() =>
    d.withExclusiveTransactionAsync(async (tx) => {
      const old = await tx.getFirstAsync<Row>(
        "SELECT * FROM flights WHERE saved=0 LIMIT 1",
      );
      if (old?.state === "recording")
        throw new Error("Stop the current recording before starting another.");
      if (old && !replace)
        throw new Error(
          "An unsaved draft is available. Replay or replace it first.",
        );
      if (old) {
        // Expo's exclusive transaction connection does not inherit foreign_keys.
        await tx.runAsync("DELETE FROM fixes WHERE flight_id=?", old.id);
        await tx.runAsync("DELETE FROM flights WHERE id=?", old.id);
      }
      await tx.runAsync(
        "INSERT INTO flights(id,name,created_at,state,eligible_from) VALUES(?,?,?,?,?)",
        id,
        `Flight · ${new Date(now).toLocaleDateString()}`,
        now,
        "recording",
        now,
      );
      await tx.runAsync(
        "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
        "active_flight",
        id,
      );
    }),
  );
  return id;
}
export async function appendLocations(fixes: Fix[]) {
  const d = await db();
  let reachedLimit = false;
  await retryBusy(() =>
    d.withExclusiveTransactionAsync(async (tx) => {
      reachedLimit = false;
      const row = await tx.getFirstAsync<Row>(
        "SELECT * FROM flights WHERE id=(SELECT value FROM settings WHERE key='active_flight') AND state='recording'",
      );
      if (!row) return;
      const count =
        (
          await tx.getFirstAsync<{ n: number }>(
            "SELECT COUNT(*) n FROM fixes WHERE flight_id=?",
            row.id,
          )
        )?.n ?? 0;
      const last =
        (
          await tx.getFirstAsync<{ t: number }>(
            "SELECT MAX(t) t FROM fixes WHERE flight_id=?",
            row.id,
          )
        )?.t ?? 0;
      let added = 0,
        prev = last;
      for (const raw of fixes) {
        const p = cleanFix(raw);
        if (
          !p ||
          p.t < row.eligible_from ||
          p.t <= prev ||
          p.t > Date.now() + 60_000
        )
          continue;
        if (count + added >= MAX_FIXES) {
          reachedLimit = true;
          await tx.runAsync(
            "UPDATE flights SET state='paused',error=? WHERE id=?",
            "Point limit reached. Stop and save this flight.",
            row.id,
          );
          break;
        }
        await tx.runAsync(
          "INSERT OR IGNORE INTO fixes VALUES(?,?,?,?,?,?,?,?,?)",
          row.id,
          p.t,
          p.lat,
          p.lon,
          p.alt,
          p.accuracy,
          p.altitudeAccuracy,
          p.groundSpeed,
          !last || (row.segment_pending && added === 0) || p.t - prev > 15_000
            ? 1
            : 0,
        );
        prev = p.t;
        added++;
      }
      if (added && !reachedLimit)
        await tx.runAsync(
          "UPDATE flights SET segment_pending=0,error=NULL WHERE id=?",
          row.id,
        );
    }),
  );
  return reachedLimit;
}
export async function setRecordingState(
  state: FlightState,
  error: string | null = null,
) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync(
      "UPDATE flights SET state=?,error=?,eligible_from=?,segment_pending=1 WHERE id=(SELECT value FROM settings WHERE key=?)",
      state,
      error,
      Date.now(),
      "active_flight",
    ),
  );
  if (state === "ready")
    await retryBusy(() =>
      d.runAsync("DELETE FROM settings WHERE key=?", "active_flight"),
    );
}
export async function activeId() {
  return setting("active_flight");
}
export async function readFlight(id: string): Promise<Flight | null> {
  const d = await db(),
    r = await d.getFirstAsync<Row>("SELECT * FROM flights WHERE id=?", id);
  if (!r) return null;
  const rows = await d.getAllAsync<{
    t: number;
    lat: number;
    lon: number;
    alt: number | null;
    accuracy: number | null;
    altitude_accuracy: number | null;
    ground_speed: number | null;
    segment_start: number;
  }>("SELECT * FROM fixes WHERE flight_id=? ORDER BY t", id);
  return {
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    state: r.state,
    ownerId: r.owner_id,
    saved: !!r.saved,
    pendingSync: !!r.pending_sync,
    cloudSaved: !!r.cloud_saved,
    demo: !!r.demo,
    error: r.error,
    fixes: normalizeFixes(
      rows.map((p) => ({
        t: p.t,
        lat: p.lat,
        lon: p.lon,
        alt: p.alt,
        accuracy: p.accuracy,
        altitudeAccuracy: p.altitude_accuracy,
        groundSpeed: p.ground_speed,
        segmentStart: !!p.segment_start,
      })),
    ),
  };
}
export async function draft() {
  const r = await (
    await db()
  ).getFirstAsync<{ id: string }>(
    "SELECT id FROM flights WHERE saved=0 ORDER BY created_at DESC LIMIT 1",
  );
  return r ? readFlight(r.id) : null;
}
export async function library(owner: string): Promise<FlightSummary[]> {
  const rows = await (
    await db()
  ).getAllAsync<Row & { fix_count: number; duration_seconds: number }>(
    `SELECT f.*,COUNT(p.t) fix_count,coalesce((MAX(p.t)-MIN(p.t))/1000.0,0) duration_seconds
     FROM flights f LEFT JOIN fixes p ON p.flight_id=f.id
     WHERE f.owner_id=? AND f.saved=1 GROUP BY f.id ORDER BY f.created_at DESC`,
    owner,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    state: r.state,
    ownerId: r.owner_id,
    saved: !!r.saved,
    pendingSync: !!r.pending_sync,
    cloudSaved: !!r.cloud_saved,
    demo: !!r.demo,
    error: r.error,
    fixCount: r.fix_count,
    durationSeconds: r.duration_seconds,
  }));
}
export async function markSaved(id: string, owner: string) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync(
      "UPDATE flights SET owner_id=?,saved=1,pending_sync=1,error=NULL WHERE id=? AND state='ready' AND (owner_id IS NULL OR owner_id=?)",
      owner,
      id,
      owner,
    ),
  );
}
export async function markSynced(id: string) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync(
      "UPDATE flights SET cloud_saved=1,pending_sync=0,error=NULL WHERE id=?",
      id,
    ),
  );
}
export async function syncError(id: string, message: string) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync("UPDATE flights SET error=? WHERE id=?", message, id),
  );
}
export async function removeFlight(id: string) {
  const d = await db();
  await retryBusy(() =>
    d.runAsync("DELETE FROM flights WHERE id=? AND state<>?", id, "recording"),
  );
}
export async function purgeAccount(owner: string) {
  const d = await db();
  await retryBusy(() =>
    d.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync(
        "DELETE FROM fixes WHERE flight_id IN (SELECT id FROM flights WHERE owner_id=?)",
        owner,
      );
      await tx.runAsync("DELETE FROM flights WHERE owner_id=?", owner);
      await tx.runAsync("DELETE FROM settings WHERE key=?", `status:${owner}`);
    }),
  );
}
export async function cachedStatus(
  owner: string,
): Promise<LibraryStatus | null> {
  const raw = await setting(`status:${owner}`);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export async function cacheStatus(owner: string, status: LibraryStatus) {
  await setSetting(`status:${owner}`, JSON.stringify(status));
}
export async function importCloud(owner: string, file: FlightFile) {
  const d = await db(),
    existing = await readFlight(file.id);
  if (existing?.pendingSync || existing?.state === "recording") return;
  // Do not overwrite a row belonging to a different account, even if a remote ID collides.
  if (existing && existing.ownerId !== owner) return;
  const fixes = normalizeFixes(file.fixes);
  await retryBusy(() =>
    d.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync("DELETE FROM fixes WHERE flight_id=?", file.id);
      await tx.runAsync("DELETE FROM flights WHERE id=?", file.id);
      await tx.runAsync(
        "INSERT INTO flights(id,name,created_at,state,owner_id,saved,pending_sync,cloud_saved,demo,eligible_from) VALUES(?,?,?,?,?,1,0,1,?,?)",
        file.id,
        file.name,
        file.createdAt,
        "ready",
        owner,
        file.demo ? 1 : 0,
        file.createdAt,
      );
      for (const p of fixes)
        await tx.runAsync(
          "INSERT INTO fixes VALUES(?,?,?,?,?,?,?,?,?)",
          file.id,
          p.t,
          p.lat,
          p.lon,
          p.alt,
          p.accuracy,
          p.altitudeAccuracy,
          p.groundSpeed,
          p.segmentStart ? 1 : 0,
        );
    }),
  );
}

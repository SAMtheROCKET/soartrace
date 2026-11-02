import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import type { Flight } from "../core/types";
import { fileFor, toGPX, toCSV } from "../core/flight";
export async function exportFlight(
  flight: Flight,
  userId: string | null,
  format: "json" | "gpx" | "csv",
) {
  if (!userId) throw new Error("Create an account to download flights.");
  if (flight.ownerId && flight.ownerId !== userId)
    throw new Error("Sign in to the account that owns this flight.");
  if (flight.state !== "ready")
    throw new Error("Stop recording before exporting.");
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("File sharing is not available on this device.");
  const dir = FileSystem.cacheDirectory;
  if (!dir) throw new Error("Temporary file storage is unavailable.");
  const folder = `${dir}soartrace-exports/`;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const path = `${folder}${Date.now()}-${flight.id}.${format}`;
  const text =
    format === "gpx"
      ? toGPX(flight)
      : format === "csv"
        ? toCSV(flight)
        : JSON.stringify(fileFor(flight), null, 2);
  await FileSystem.writeAsStringAsync(path, text);
  // Android receivers may read the shared URI after the share sheet resolves.
  // Retain the temporary file until a later cleanup instead of deleting it immediately.
  await Sharing.shareAsync(path, {
    mimeType:
      format === "gpx"
        ? "application/gpx+xml"
        : format === "csv"
          ? "text/csv"
          : "application/json",
    dialogTitle: "Export flight",
  });
}

export async function cleanupExports(all = false) {
  const root = FileSystem.cacheDirectory;
  if (!root) return;
  const folder = `${root}soartrace-exports/`;
  const info = await FileSystem.getInfoAsync(folder);
  if (!info.exists) return;
  for (const name of await FileSystem.readDirectoryAsync(folder)) {
    const path = folder + name;
    const file = await FileSystem.getInfoAsync(path);
    if (
      all ||
      (file.exists && file.modificationTime * 1000 < Date.now() - 86400000)
    )
      await FileSystem.deleteAsync(path, { idempotent: true });
  }
}

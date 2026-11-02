import type { Fix, Flight, FlightFile } from "./types";
export const MAX_GAP_MS = 15_000;
export const MAX_FIXES = 50_000;
const RAD = Math.PI / 180;
export const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
export const nonnegative = (n: unknown) => (finite(n) && n >= 0 ? n : null);
export function cleanFix(x: Fix): Fix | null {
  if (
    !finite(x.t) ||
    x.t < 0 ||
    !finite(x.lat) ||
    Math.abs(x.lat) > 90 ||
    !finite(x.lon) ||
    Math.abs(x.lon) > 180
  )
    return null;
  return {
    t: Math.round(x.t),
    lat: x.lat,
    lon: x.lon,
    alt: finite(x.alt) ? x.alt : null,
    accuracy: nonnegative(x.accuracy),
    altitudeAccuracy: nonnegative(x.altitudeAccuracy),
    groundSpeed: nonnegative(x.groundSpeed),
    segmentStart: !!x.segmentStart,
  };
}
export function normalizeFixes(input: Fix[]): Fix[] {
  const sorted = input
    .map(cleanFix)
    .filter((x): x is Fix => x !== null)
    .sort((a, b) => a.t - b.t);
  const result: Fix[] = [];
  for (const f of sorted) {
    const prev = result.at(-1);
    if (prev?.t === f.t) continue;
    result.push({
      ...f,
      segmentStart: !prev || f.segmentStart || f.t - prev.t > MAX_GAP_MS,
    });
  }
  return result;
}
export function distance(a: Fix, b: Fix) {
  const dlat = (b.lat - a.lat) * RAD,
    dlon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dlon / 2) ** 2;
  return (
    6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
  );
}
export function stats(fixes: Fix[]) {
  let meters = 0,
    segments = 0,
    knownAlt = 0,
    maxAlt: number | null = null;
  for (let i = 0; i < fixes.length; i++) {
    const f = fixes[i]!;
    const prev = fixes[i - 1];
    if (!prev || f.segmentStart || f.t - prev.t > MAX_GAP_MS) segments++;
    else meters += distance(prev, f);
    if (f.alt !== null) {
      knownAlt++;
      maxAlt = maxAlt === null ? f.alt : Math.max(maxAlt, f.alt);
    }
  }
  return {
    meters,
    seconds: fixes.length > 1 ? (fixes.at(-1)!.t - fixes[0]!.t) / 1000 : 0,
    maxAlt,
    knownAlt,
    segments,
  };
}
export function sampleAt(
  fixes: Fix[],
  t: number,
): { fix: Fix | null; gap: boolean } {
  if (!fixes.length) return { fix: null, gap: false };
  if (t <= fixes[0]!.t) return { fix: fixes[0]!, gap: false };
  if (t >= fixes.at(-1)!.t) return { fix: fixes.at(-1)!, gap: false };
  let lo = 0,
    hi = fixes.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (fixes[m]!.t <= t) lo = m;
    else hi = m;
  }
  const a = fixes[lo]!,
    b = fixes[hi]!;
  if (t === a.t) return { fix: a, gap: false };
  if (b.segmentStart || b.t - a.t > MAX_GAP_MS) return { fix: null, gap: true };
  const r = (t - a.t) / (b.t - a.t);
  const mix = (x: number, y: number) => x + (y - x) * r;
  // Unwrap longitude so a dateline crossing takes the short path.
  const delta = ((b.lon - a.lon + 540) % 360) - 180;
  return {
    gap: false,
    fix: {
      ...a,
      t,
      lat: mix(a.lat, b.lat),
      lon: ((a.lon + delta * r + 540) % 360) - 180,
      alt: a.alt === null || b.alt === null ? null : mix(a.alt, b.alt),
      groundSpeed:
        a.groundSpeed === null || b.groundSpeed === null
          ? null
          : mix(a.groundSpeed, b.groundSpeed),
    },
  };
}
export function localPoint(f: Fix, origin: Fix) {
  const dlon = ((f.lon - origin.lon + 540) % 360) - 180;
  return {
    x: 6371008.8 * dlon * RAD * Math.cos(origin.lat * RAD),
    y: 6371008.8 * (f.lat - origin.lat) * RAD,
    z: f.alt,
  };
}
export function fileFor(f: Flight): FlightFile {
  return {
    schema: "soartrace/1",
    id: f.id,
    name: f.name,
    createdAt: f.createdAt,
    demo: f.demo,
    altitudeReference: "device-reported",
    fixes: f.fixes,
  };
}
const xml = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
export function toGPX(f: Flight): string {
  let content = "",
    open = false;
  for (const [i, p] of f.fixes.entries()) {
    if (i === 0 || p.segmentStart || p.t - f.fixes[i - 1]!.t > MAX_GAP_MS) {
      if (open) content += "</trkseg>";
      content += "<trkseg>";
      open = true;
    }
    content += `<trkpt lat="${p.lat}" lon="${p.lon}">${p.alt === null ? "" : `<ele>${p.alt}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`;
  }
  if (open) content += "</trkseg>";
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Soartrace" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>Device altitude; not terrain clearance. ${f.demo ? "SIMULATED FLIGHT." : ""}</desc></metadata><trk><name>${xml(f.name)}</name>${content}</trk></gpx>`;
}
export function toCSV(f: Flight): string {
  return [
    "time_utc,latitude,longitude,device_altitude_m,horizontal_accuracy_m,vertical_accuracy_m,ground_speed_m_s,segment_start",
    ...f.fixes.map((p) =>
      [
        new Date(p.t).toISOString(),
        p.lat,
        p.lon,
        p.alt ?? "",
        p.accuracy ?? "",
        p.altitudeAccuracy ?? "",
        p.groundSpeed ?? "",
        p.segmentStart ? 1 : 0,
      ].join(","),
    ),
  ].join("\n");
}
export const timeLabel = (s: number) =>
  `${Math.floor(s / 3600) > 0 ? `${Math.floor(s / 3600)}:` : ""}${Math.floor(
    (s / 60) % 60,
  )
    .toString()
    .padStart(2, "0")}:${Math.floor(s % 60)
    .toString()
    .padStart(2, "0")}`;

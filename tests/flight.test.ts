import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanFix,
  distance,
  normalizeFixes,
  sampleAt,
  stats,
  toGPX,
  toCSV,
  fileFor,
  localPoint,
} from "../src/core/flight";
import { activePro, canArchive, OFFLINE_STATUS_TTL } from "../src/core/policy";
import { demoFlight } from "../src/core/demo";
import type { Fix, LibraryStatus } from "../src/core/types";
const point = (t: number, changes: Partial<Fix> = {}): Fix => ({
  t,
  lat: 36,
  lon: 139,
  alt: 100,
  accuracy: 4,
  altitudeAccuracy: 6,
  groundSpeed: 25,
  ...changes,
});

test("invalid fixes are rejected; missing altitude stays missing", () => {
  assert.equal(cleanFix(point(1, { lat: 91 })), null);
  assert.equal(cleanFix(point(NaN)), null);
  const p = cleanFix(point(1, { alt: NaN, accuracy: -1, groundSpeed: -1 }));
  assert.equal(p?.alt, null);
  assert.equal(p?.accuracy, null);
  assert.equal(p?.groundSpeed, null);
});
test("normalization sorts, deduplicates, and preserves restart segments", () => {
  const f = normalizeFixes([
    point(2000),
    point(1000),
    point(2000),
    point(3000, { segmentStart: true }),
    point(20000),
  ]);
  assert.deepEqual(
    f.map((p) => p.t),
    [1000, 2000, 3000, 20000],
  );
  assert.deepEqual(
    f.map((p) => p.segmentStart),
    [true, false, true, true],
  );
});
test("replay interpolates time and altitude but never bridges recording gaps", () => {
  const f = normalizeFixes([
    point(1000),
    point(3000, { lat: 36.02, alt: 200 }),
    point(6000, { segmentStart: true }),
  ]);
  assert.equal(sampleAt(f, 2000).fix?.alt, 150);
  assert.ok(Math.abs(sampleAt(f, 2000).fix!.lat - 36.01) < 1e-10);
  assert.equal(sampleAt(f, 4000).gap, true);
  assert.equal(sampleAt(f, 4000).fix, null);
  assert.equal(sampleAt(f, 6000).fix?.t, 6000);
});
test("unknown altitude is never fabricated from a known neighbor", () => {
  const f = [point(1000), point(3000, { alt: null })];
  assert.equal(sampleAt(f, 2000).fix?.alt, null);
  assert.equal(stats(f).knownAlt, 1);
});
test("distance excludes gaps and is ground distance, not distance inferred from altitude", () => {
  const a = point(0),
    b = point(1000, { lat: 36.01, alt: 3000 }),
    c = point(2000, { lat: 38, segmentStart: true });
  assert.ok(Math.abs(distance(a, b) - 1111.95) < 1);
  assert.ok(Math.abs(stats([a, b, c]).meters - distance(a, b)) < 0.001);
});
test("dateline interpolation and projection follow the short route", () => {
  const a = point(0, { lon: 179.9 }),
    b = point(1000, { lon: -179.9 });
  assert.ok(Math.abs(sampleAt([a, b], 500).fix!.lon) > 179.99);
  assert.ok(Math.abs(localPoint(b, a).x) < 20000);
});
test("GPX escapes labels, preserves segments, and omits unknown elevations", () => {
  const f = {
    ...demoFlight(),
    name: "A & <B>",
    fixes: normalizeFixes([
      point(1000, { alt: null }),
      point(2000),
      point(4000, { segmentStart: true }),
    ]),
  };
  const gpx = toGPX(f);
  assert.ok(gpx.includes("A &amp; &lt;B&gt;"));
  assert.equal((gpx.match(/<trkseg>/g) ?? []).length, 2);
  assert.equal((gpx.match(/<ele>/g) ?? []).length, 2);
  assert.ok(!gpx.includes("NaN"));
  assert.equal(toCSV(f).split("\n").length, 4);
  assert.equal(fileFor(f).altitudeReference, "device-reported");
});
test("sample flight is deterministic, labelled simulated, and closes at its origin", () => {
  const f = demoFlight();
  assert.equal(f.demo, true);
  assert.equal(stats(f.fixes).seconds, 1080);
  assert.equal(f.fixes.length, 361);
  assert.ok(distance(f.fixes[0]!, f.fixes.at(-1)!) < 1);
  assert.deepEqual(demoFlight(), f);
});
const now = 1_000_000_000;
const status: LibraryStatus = {
  count: 2,
  freeLimit: 3,
  proLimit: 1000,
  proUntil: null,
  checkedAt: now,
};
test("guest cannot archive; free account gets three current archive slots", () => {
  assert.equal(canArchive(null, 0, status, now).allowed, false);
  assert.equal(canArchive("user", 2, status, now).allowed, true);
  assert.equal(canArchive("user", 3, status, now).allowed, false);
  assert.equal(
    canArchive("user", 0, { ...status, count: 3 }, now).allowed,
    false,
  );
});
test("expired, stale, or future-clock subscription cache cannot unlock extra offline capacity", () => {
  const pro = { ...status, proUntil: now + OFFLINE_STATUS_TTL * 2 };
  assert.equal(activePro(pro, now), true);
  assert.equal(canArchive("u", 10, pro, now).allowed, true);
  assert.equal(activePro(pro, now + OFFLINE_STATUS_TTL), false);
  assert.equal(activePro({ ...pro, checkedAt: now + 1 }, now), false);
  assert.equal(activePro({ ...pro, proUntil: now }, now), false);
  assert.equal(
    canArchive("u", 10, { ...pro, proUntil: now }, now).allowed,
    false,
  );
});

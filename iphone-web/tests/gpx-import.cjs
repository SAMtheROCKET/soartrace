const assert = require("node:assert/strict");
const {DOMParser} = require("../expo-host/node_modules/@xmldom/xmldom");
const {parseGpxFlight} = require("../dist/gpx-import.js");

const gpx = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Club flight</name><trkseg><trkpt lat="36.1" lon="139.2"><ele>320</ele><time>2026-11-14T01:00:00Z</time></trkpt><trkpt lat="36.2" lon="139.3"><time>2026-11-14T01:00:10Z</time></trkpt></trkseg><trkseg><trkpt lat="36.3" lon="139.4"><ele>400</ele><time>2026-11-14T01:01:00Z</time></trkpt></trkseg></trk></gpx>`;
const flight = parseGpxFlight(gpx, "fallback.gpx", DOMParser);
assert.equal(flight.name, "Club flight");
assert.equal(flight.source, "gpx");
assert.equal(flight.fixes.length, 3);
assert.deepEqual(flight.fixes.map(point => point.segmentStart), [true,false,true]);
assert.deepEqual(flight.fixes.map(point => point.alt), [320,null,400]);
assert.equal(flight.createdAt, Date.parse("2026-11-14T01:00:00Z"));
assert.throws(() => parseGpxFlight("<html></html>", "bad.gpx", DOMParser), /valid GPX/);
assert.throws(() => parseGpxFlight(gpx.replace(/<time>[^<]+<\/time>/g,""), "bad.gpx", DOMParser), /at least two/);
console.log("GPX import checks passed");

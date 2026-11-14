"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const trackElement = { innerHTML: "" };
const fixes = [
  { t: 0, lat: 35, lon: 139, alt: 100, segmentStart: true },
  { t: 1000, lat: 35.001, lon: 139.001, alt: 120 },
  { t: 30000, lat: 35.002, lon: 139.002, alt: null,
    segmentStart: true },
  { t: 31000, lat: 35.003, lon: 139.003, alt: 150 },
];
const context = vm.createContext({
  flight: { fixes },
  mapOrbit: { yaw: -0.7, tilt: 0.72, zoom: 1 },
  MAX_GAP_MS: 15000,
  $: () => trackElement,
});
const source = fs.readFileSync(
  path.resolve(__dirname, "..", "dist", "track3d-view.js"),
  "utf8",
);
vm.runInContext(source, context);
vm.runInContext("renderTrack3d(flight.fixes[1], false)", context);

const knownPath = trackElement.innerHTML.match(/<path d="([^"]+)"/)?.[1];
assert.ok(knownPath, "known-altitude path is drawn");
assert.equal((knownPath.match(/M/g) || []).length, 2);
assert.match(trackElement.innerHTML, /stroke="#f0ba72"/);
assert.match(trackElement.innerHTML, /<circle/);

vm.runInContext("renderTrack3d(flight.fixes[2], true)", context);
assert.doesNotMatch(trackElement.innerHTML, /<circle/);
console.log("3D track gap and replay cursor checks passed");

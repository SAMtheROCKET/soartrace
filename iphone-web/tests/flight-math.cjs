"use strict";

const assert = require("node:assert/strict");
const {
  makeDemo,
  routeData,
  sampleAt,
  stats,
} = require("../dist/flight-math.js");

const sampleFlight = makeDemo();
assert.equal(sampleFlight.demo, true);
assert.equal(sampleFlight.fixes.length, 361);
assert.equal(stats(sampleFlight.fixes).segments, 1);
assert.ok(stats(sampleFlight.fixes).meters > 10000);
assert.ok(routeData(sampleFlight.fixes).lines.length > 0);

const interruptedFixes = [
  { t: 0, lat: 36, lon: 139, alt: 100, segmentStart: true },
  { t: 1000, lat: 36.001, lon: 139.001, alt: 110 },
  { t: 30000, lat: 36.002, lon: 139.002, alt: 120 },
];
assert.equal(stats(interruptedFixes).segments, 2);
assert.equal(sampleAt(interruptedFixes, 15000).gap, true);
assert.equal(sampleAt(interruptedFixes, 500).fix.alt, 105);

console.log("Flight math and gap checks passed");

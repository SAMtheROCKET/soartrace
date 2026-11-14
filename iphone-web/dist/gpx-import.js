"use strict";

const MAX_GPX_POINTS = 50000;

/** Read one GPX point while rejecting invalid coordinates or times. */
function readGpxPoint(point, previousFix, segmentStart) {
  const latitudeText = point.getAttribute("lat");
  const longitudeText = point.getAttribute("lon");
  const latitude = latitudeText === null ? NaN : Number(latitudeText);
  const longitude = longitudeText === null ? NaN : Number(longitudeText);
  const timeText = point
    .getElementsByTagNameNS("*", "time")[0]
    ?.textContent?.trim();
  const timestamp = timeText ? Date.parse(timeText) : NaN;
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180 ||
    !Number.isFinite(timestamp) ||
    (previousFix && timestamp <= previousFix.t)
  )
    return null;
  const elevationText = point
    .getElementsByTagNameNS("*", "ele")[0]
    ?.textContent?.trim();
  const elevation = elevationText === undefined ? NaN : Number(elevationText);
  return {
    t: timestamp,
    lat: latitude,
    lon: longitude,
    alt: Number.isFinite(elevation) ? elevation : null,
    accuracy: null,
    altitudeAccuracy: null,
    groundSpeed: null,
    segmentStart,
  };
}

/** Collect valid time-ordered fixes from GPX track segments. */
function collectGpxFixes(tracks) {
  const fixes = [];
  for (const track of tracks) {
    for (const segment of Array.from(
      track.getElementsByTagNameNS("*", "trkseg"),
    )) {
      let firstInSegment = true;
      for (const point of Array.from(
        segment.getElementsByTagNameNS("*", "trkpt"),
      )) {
        if (fixes.length >= MAX_GPX_POINTS) {
          throw new Error("This GPX track has too many points (limit 50,000).");
        }
        const fix = readGpxPoint(point, fixes.at(-1), firstInSegment);
        if (!fix) continue;
        fixes.push(fix);
        firstInSegment = false;
      }
    }
  }
  return fixes;
}

/** Choose the GPX track title or a name derived from the file. */
function chooseGpxName(tracks, fileName) {
  const trackName =
    tracks[0] &&
    Array.from(tracks[0].childNodes)
      .find((child) => child.nodeType === 1 && child.localName === "name")
      ?.textContent?.trim();
  return (
    trackName ||
    fileName.replace(/\.gpx$/i, "") ||
    "Imported flight"
  ).slice(0, 80);
}

/**
 * Parse a GPX file into a locally saved flight.
 * @param {string} xml - GPX XML text.
 * @param {string} fileName - Source file name.
 * @param {typeof DOMParser} Parser - XML parser implementation.
 * @returns {object} A flight with chronological valid fixes.
 * @warning Invalid points are skipped; fewer than two fixes is an error.
 */
function parseGpxFlight(xml, fileName, Parser = DOMParser) {
  const document = new Parser().parseFromString(xml, "application/xml");
  if (
    document.getElementsByTagName("parsererror").length ||
    document.documentElement?.localName !== "gpx"
  ) {
    throw new Error("This file is not a valid GPX track.");
  }
  const tracks = Array.from(document.getElementsByTagNameNS("*", "trk"));
  const fixes = collectGpxFixes(tracks);
  if (fixes.length < 2)
    throw new Error(
      "The GPX file needs at least two track points with valid times.",
    );
  return {
    id: crypto.randomUUID(),
    name: chooseGpxName(tracks, fileName),
    createdAt: fixes[0].t,
    state: "ready",
    demo: false,
    saved: true,
    source: "gpx",
    fixes,
  };
}

if (typeof module !== "undefined") module.exports = { parseGpxFlight };

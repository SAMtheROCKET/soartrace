"use strict";

function parseGpxFlight(xml, fileName, Parser = DOMParser) {
  const document = new Parser().parseFromString(xml, "application/xml");
  if (
    document.getElementsByTagName("parsererror").length ||
    document.documentElement?.localName !== "gpx"
  ) {
    throw new Error("This file is not a valid GPX track.");
  }
  const tracks = Array.from(document.getElementsByTagNameNS("*", "trk"));
  const fixes = [];
  for (const track of tracks) {
    for (const segment of Array.from(
      track.getElementsByTagNameNS("*", "trkseg"),
    )) {
      let firstInSegment = true;
      for (const point of Array.from(
        segment.getElementsByTagNameNS("*", "trkpt"),
      )) {
        if (fixes.length >= 50000)
          throw new Error("This GPX track has too many points (limit 50,000).");
        const latText = point.getAttribute("lat");
        const lonText = point.getAttribute("lon");
        const lat = latText === null ? NaN : Number(latText);
        const lon = lonText === null ? NaN : Number(lonText);
        const timeText = point
          .getElementsByTagNameNS("*", "time")[0]
          ?.textContent?.trim();
        const t = timeText ? Date.parse(timeText) : NaN;
        if (
          !Number.isFinite(lat) ||
          Math.abs(lat) > 90 ||
          !Number.isFinite(lon) ||
          Math.abs(lon) > 180 ||
          !Number.isFinite(t) ||
          (fixes.length && t <= fixes.at(-1).t)
        )
          continue;
        const elevationText = point
          .getElementsByTagNameNS("*", "ele")[0]
          ?.textContent?.trim();
        const elevation =
          elevationText === undefined ? NaN : Number(elevationText);
        fixes.push({
          t,
          lat,
          lon,
          alt: Number.isFinite(elevation) ? elevation : null,
          accuracy: null,
          altitudeAccuracy: null,
          groundSpeed: null,
          segmentStart: firstInSegment,
        });
        firstInSegment = false;
      }
    }
  }
  if (fixes.length < 2)
    throw new Error(
      "The GPX file needs at least two track points with valid times.",
    );
  const trackName =
    tracks[0] &&
    Array.from(tracks[0].childNodes)
      .find((child) => child.nodeType === 1 && child.localName === "name")
      ?.textContent?.trim();
  const name = (
    trackName ||
    fileName.replace(/\.gpx$/i, "") ||
    "Imported flight"
  ).slice(0, 80);
  return {
    id: crypto.randomUUID(),
    name,
    createdAt: fixes[0].t,
    state: "ready",
    demo: false,
    saved: true,
    source: "gpx",
    fixes,
  };
}

if (typeof module !== "undefined") module.exports = { parseGpxFlight };

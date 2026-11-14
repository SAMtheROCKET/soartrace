"use strict";

/** @typedef {{t:number,lat:number,lon:number,alt:number|null,
 * segmentStart?:boolean,groundSpeed?:number}} FlightFix */

const webFlightMath = (() => {
  const EARTH_RADIUS_M = 6371008.8;
  const MAX_GAP_MS = 15000;
  const ROUTE_POINT_LIMIT = 1200;
  const DEMO_START_MS = Date.UTC(2026, 4, 3, 1, 0);
  const DEMO_DURATION_SECONDS = 1080;
  const DEMO_STEP_SECONDS = 3;

  /**
   * Build the synthetic sample flight shown to new visitors.
   * @returns {object} A ready flight with timestamped GPS fixes.
   * @warning This route is simulated and must not be treated as a log.
   */
  function makeDemo() {
    const fixes = [];
    for (
      let elapsedSeconds = 0;
      elapsedSeconds <= DEMO_DURATION_SECONDS;
      elapsedSeconds += DEMO_STEP_SECONDS
    ) {
      const progress = elapsedSeconds / DEMO_DURATION_SECONDS;
      const headingAngle = progress * 5 * Math.PI;
      const climb = Math.min(1, elapsedSeconds / 190);
      const descent = Math.min(
        1,
        (DEMO_DURATION_SECONDS - elapsedSeconds) / 220,
      );
      fixes.push({
        t: DEMO_START_MS + elapsedSeconds * 1000,
        lat:
          36.25 + 0.015 * Math.sin(headingAngle) * Math.sin(progress * Math.PI),
        lon:
          139.68 +
          0.025 * Math.sin(progress * Math.PI) +
          0.009 * Math.sin(headingAngle * 1.3) * Math.sin(progress * Math.PI),
        alt:
          25 +
          Math.max(0, Math.min(climb, descent)) *
            (600 + 120 * Math.sin(progress * 3 * Math.PI)),
        accuracy: 5,
        altitudeAccuracy: 8,
        groundSpeed: 22 + 4 * Math.sin(headingAngle),
        segmentStart: elapsedSeconds === 0,
      });
    }
    return {
      id: "demo",
      name: "Tochigi · sample flight",
      createdAt: DEMO_START_MS,
      state: "ready",
      demo: true,
      saved: false,
      fixes,
    };
  }

  /**
   * Format elapsed seconds for a replay control.
   * @param {number} elapsedSeconds - Duration in seconds.
   * @returns {string} A zero-padded minutes:seconds label.
   * @warning Durations above one hour remain in total minutes.
   */
  function timeLabel(elapsedSeconds) {
    const minutes = Math.floor(elapsedSeconds / 60);
    const seconds = Math.floor(elapsedSeconds % 60);
    return (
      `${String(minutes).padStart(2, "0")}:` +
      `${String(seconds).padStart(2, "0")}`
    );
  }

  /**
   * Check whether a fix has usable coordinates and a timestamp.
   * @param {FlightFix|undefined} fix - Candidate GPS fix.
   * @returns {boolean} Whether the fix is geographically valid.
   * @warning Altitude and accuracy are checked separately.
   */
  function validFix(fix) {
    return (
      Number.isFinite(fix?.lat) &&
      Math.abs(fix.lat) <= 90 &&
      Number.isFinite(fix?.lon) &&
      Math.abs(fix.lon) <= 180 &&
      Number.isFinite(fix?.t)
    );
  }

  /**
   * Measure ground distance between two GPS fixes.
   * @param {FlightFix} firstFix - Start of the interval.
   * @param {FlightFix} secondFix - End of the interval.
   * @returns {number} Great-circle distance in meters.
   * @warning This is ground distance, not distance through the air.
   */
  function distance(firstFix, secondFix) {
    const radiansPerDegree = Math.PI / 180;
    const latitudeChange = (secondFix.lat - firstFix.lat) * radiansPerDegree;
    const longitudeChange = (secondFix.lon - firstFix.lon) * radiansPerDegree;
    const haversine =
      Math.sin(latitudeChange / 2) ** 2 +
      Math.cos(firstFix.lat * radiansPerDegree) *
        Math.cos(secondFix.lat * radiansPerDegree) *
        Math.sin(longitudeChange / 2) ** 2;
    return (
      EARTH_RADIUS_M *
      2 *
      Math.atan2(Math.sqrt(haversine), Math.sqrt(Math.max(0, 1 - haversine)))
    );
  }

  /**
   * Summarize flight duration, path length, and recording gaps.
   * @param {FlightFix[]} fixes - Ordered flight fixes.
   * @returns {object} Distance, duration, segment count, and altitude count.
   * @warning Gaps and segment starts do not add path distance.
   */
  function stats(fixes) {
    let meters = 0;
    let segments = 0;
    let knownAlt = 0;
    for (let fixIndex = 0; fixIndex < fixes.length; fixIndex++) {
      const fix = fixes[fixIndex];
      const previousFix = fixes[fixIndex - 1];
      if (
        !previousFix ||
        fix.segmentStart ||
        fix.t - previousFix.t > MAX_GAP_MS
      ) {
        segments++;
      } else {
        meters += distance(previousFix, fix);
      }
      if (fix.alt !== null) knownAlt++;
    }
    return {
      meters,
      seconds: fixes.length > 1 ? (fixes.at(-1).t - fixes[0].t) / 1000 : 0,
      segments,
      knownAlt,
    };
  }

  /**
   * Find the replay position without bridging recording gaps.
   * @param {FlightFix[]} fixes - Ordered flight fixes.
   * @param {number} timestampMs - Desired replay time in milliseconds.
   * @returns {{fix:FlightFix|null,gap:boolean}} Position or gap marker.
   * @warning Longitude interpolation takes the shortest dateline path.
   */
  function sampleAt(fixes, timestampMs) {
    if (!fixes.length) return { fix: null, gap: false };
    if (timestampMs <= fixes[0].t) {
      return { fix: fixes[0], gap: false };
    }
    if (timestampMs >= fixes.at(-1).t) {
      return { fix: fixes.at(-1), gap: false };
    }
    let lowerIndex = 0;
    let upperIndex = fixes.length - 1;
    while (lowerIndex + 1 < upperIndex) {
      const midpointIndex = (lowerIndex + upperIndex) >> 1;
      if (fixes[midpointIndex].t <= timestampMs) {
        lowerIndex = midpointIndex;
      } else {
        upperIndex = midpointIndex;
      }
    }
    const firstFix = fixes[lowerIndex];
    const secondFix = fixes[upperIndex];
    if (secondFix.segmentStart || secondFix.t - firstFix.t > MAX_GAP_MS) {
      return { fix: null, gap: true };
    }
    const fraction = (timestampMs - firstFix.t) / (secondFix.t - firstFix.t);
    const interpolate = (firstValue, secondValue) =>
      firstValue + (secondValue - firstValue) * fraction;
    const longitudeDelta = ((secondFix.lon - firstFix.lon + 540) % 360) - 180;
    return {
      gap: false,
      fix: {
        ...firstFix,
        t: timestampMs,
        lat: interpolate(firstFix.lat, secondFix.lat),
        lon: ((firstFix.lon + longitudeDelta * fraction + 540) % 360) - 180,
        alt:
          firstFix.alt === null || secondFix.alt === null
            ? null
            : interpolate(firstFix.alt, secondFix.alt),
      },
    };
  }

  /**
   * Build simplified ground-track lines and map bounds.
   * @param {FlightFix[]} fixes - Ordered flight fixes.
   * @returns {object} Map lines, first-fix center, and route bounds.
   * @warning This does not correct map bounds across the dateline.
   */
  function routeData(fixes) {
    const stride = Math.max(1, Math.ceil(fixes.length / ROUTE_POINT_LIMIT));
    const lines = [];
    let currentLine = [];
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (let fixIndex = 0; fixIndex < fixes.length; fixIndex++) {
      const fix = fixes[fixIndex];
      if (!validFix(fix)) continue;
      if (
        fix.segmentStart ||
        (fixIndex > 0 && fix.t - fixes[fixIndex - 1].t > MAX_GAP_MS)
      ) {
        if (currentLine.length > 1) lines.push(currentLine);
        currentLine = [];
      }
      west = Math.min(west, fix.lon);
      east = Math.max(east, fix.lon);
      south = Math.min(south, fix.lat);
      north = Math.max(north, fix.lat);
      if (fixIndex % stride === 0 || fixIndex === fixes.length - 1) {
        currentLine.push([fix.lon, fix.lat]);
      }
    }
    if (currentLine.length > 1) lines.push(currentLine);
    return {
      lines,
      center: validFix(fixes[0])
        ? [fixes[0].lon, fixes[0].lat]
        : [139.68, 36.25],
      bounds: Number.isFinite(west)
        ? [
            [west, south],
            [east, north],
          ]
        : null,
    };
  }

  return {
    MAX_GAP_MS,
    makeDemo,
    timeLabel,
    validFix,
    distance,
    stats,
    sampleAt,
    routeData,
  };
})();

if (typeof module !== "undefined") module.exports = webFlightMath;

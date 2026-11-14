"use strict";

const TRACK_EARTH_RADIUS_M = 6371008.8;
const TRACK_POINT_LIMIT = 900;

/** Convert a geographical fix into metres around the track origin. */
function toLocalTrackPoint(fix, origin) {
  const wrappedLongitude = ((fix.lon - origin.lon + 540) % 360) - 180;
  return {
    x: TRACK_EARTH_RADIUS_M * wrappedLongitude * Math.PI / 180 *
      Math.cos(origin.lat * Math.PI / 180),
    y: TRACK_EARTH_RADIUS_M * (fix.lat - origin.lat) * Math.PI / 180,
    z: fix.alt,
    fix,
  };
}

/** Measure the horizontal and vertical span of the track. */
function measureTrackBounds(points) {
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
    if (point.z !== null) {
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
  }
  if (!Number.isFinite(minZ)) {
    minZ = 0;
    maxZ = 0;
  }
  return {
    minZ,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    extent: Math.max(150, maxX - minX, maxY - minY, maxZ - minZ),
  };
}

/** Project a local track point onto the orbiting SVG plane. */
function projectTrackPoint(x, y, z, bounds) {
  const centeredX = x - bounds.centerX;
  const centeredY = y - bounds.centerY;
  const centeredZ = z - bounds.minZ;
  const rotatedX = centeredX * Math.cos(mapOrbit.yaw) -
    centeredY * Math.sin(mapOrbit.yaw);
  const rotatedY = centeredX * Math.sin(mapOrbit.yaw) +
    centeredY * Math.cos(mapOrbit.yaw);
  const vertical = rotatedY * Math.sin(mapOrbit.tilt) +
    centeredZ * Math.cos(mapOrbit.tilt);
  const depth = rotatedY * Math.cos(mapOrbit.tilt) -
    centeredZ * Math.sin(mapOrbit.tilt);
  const scale = (260 * mapOrbit.zoom) / bounds.extent /
    (1 + depth / (bounds.extent * 4));
  return { x: 300 + rotatedX * scale, y: 220 - vertical * scale };
}

/** Draw the five-line reference grid below the flight track. */
function makeTrackGrid(bounds) {
  let grid = "";
  const half = bounds.extent * 0.6;
  for (let gridIndex = -2; gridIndex <= 2; gridIndex++) {
    const offset = (gridIndex * half) / 2;
    for (const axis of [0, 1]) {
      const firstPoint = projectTrackPoint(
        bounds.centerX + (axis ? offset : -half),
        bounds.centerY + (axis ? -half : offset),
        bounds.minZ, bounds,
      );
      const secondPoint = projectTrackPoint(
        bounds.centerX + (axis ? offset : half),
        bounds.centerY + (axis ? half : offset),
        bounds.minZ, bounds,
      );
      grid += `<line x1="${firstPoint.x}" y1="${firstPoint.y}" ` +
        `x2="${secondPoint.x}" y2="${secondPoint.y}" ` +
        'stroke="#26424c" stroke-width="1"/>';
    }
  }
  return grid;
}

/** Build separate SVG paths for known and missing altitude samples. */
function makeTrackPaths(points, bounds) {
  const stride = Math.max(1, Math.ceil(points.length / TRACK_POINT_LIMIT));
  let knownPath = "";
  let missingPath = "";
  let known = false;
  let breakNext = true;
  for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
    const point = points[pointIndex];
    if (
      point.fix.segmentStart || point.z === null ||
      (pointIndex > 0 &&
        point.fix.t - points[pointIndex - 1].fix.t > MAX_GAP_MS)
    ) breakNext = true;
    if (pointIndex % stride !== 0 && pointIndex !== points.length - 1) {
      continue;
    }
    const projected = projectTrackPoint(
      point.x, point.y, point.z ?? bounds.minZ, bounds,
    );
    if (point.z === null) {
      missingPath +=
        `M${projected.x - 3},${projected.y}h6` +
        `M${projected.x},${projected.y - 3}v6`;
      known = false;
      continue;
    }
    knownPath +=
      `${!known || breakNext ? "M" : "L"}` +
      `${projected.x.toFixed(1)},${projected.y.toFixed(1)} `;
    known = true;
    breakNext = false;
  }
  return { knownPath, missingPath };
}

/** Draw the replay marker when the cursor is on a known segment. */
function makeTrackCursor(cursor, gap, origin, bounds) {
  if (!cursor || gap) return "";
  const point = toLocalTrackPoint(cursor, origin);
  const marker = projectTrackPoint(
    point.x, point.y, point.z ?? bounds.minZ, bounds,
  );
  const fillColor = cursor.alt === null ? "#f0ba72" : "#ecfff8";
  return `<circle cx="${marker.x}" cy="${marker.y}" r="12" ` +
    'fill="#7be0c0" opacity=".18"/>' +
    `<circle cx="${marker.x}" cy="${marker.y}" r="5" ` +
    `fill="${fillColor}" stroke="#081d27" stroke-width="2"/>`;
}

/**
 * Render the offline 3D track and current replay position.
 * @param {object|null} cursor - Current replay fix, if any.
 * @param {boolean} gap - Whether the cursor is in a recording gap.
 * @returns {void} Writes the SVG markup to the track view.
 * @warning This reference plane is not terrain elevation.
 */
function renderTrack3d(cursor = null, gap = false) {
  const fixes = flight.fixes;
  const origin = fixes[0] ?? { lat: 36.25, lon: 139.68, alt: 0 };
  const points = fixes.map((fix) => toLocalTrackPoint(fix, origin));
  const bounds = measureTrackBounds(points);
  const { knownPath, missingPath } = makeTrackPaths(points, bounds);
  const grid = makeTrackGrid(bounds);
  const marker = makeTrackCursor(cursor, gap, origin, bounds);
  $("track3d").innerHTML =
    `${grid}<path d="${knownPath}" fill="none" ` +
    'stroke="#7be0c0" stroke-width="3" ' +
    'stroke-linejoin="round"/>' +
    `<path d="${missingPath}" fill="none" ` +
    'stroke="#f0ba72" stroke-width="2"/>' +
    marker +
    '<text x="18" y="340" fill="#a3c6ce" font-size="14" ' +
    'font-family="sans-serif">Drag to orbit · device altitude</text>';
}

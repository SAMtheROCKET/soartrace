import type { Flight, Fix } from "./types";
export function demoFlight(): Flight {
  const start = Date.UTC(2026, 4, 3, 1, 0),
    fixes: Fix[] = [];
  for (let s = 0; s <= 1080; s += 3) {
    const u = s / 1080,
      theta = u * 5 * Math.PI;
    const climb = Math.min(1, s / 190),
      descent = Math.min(1, (1080 - s) / 220);
    fixes.push({
      t: start + s * 1000,
      lat: 36.25 + 0.015 * Math.sin(theta) * Math.sin(u * Math.PI),
      lon:
        139.68 +
        0.025 * Math.sin(u * Math.PI) +
        0.009 * Math.sin(theta * 1.3) * Math.sin(u * Math.PI),
      alt:
        25 +
        Math.max(0, Math.min(climb, descent)) *
          (600 + 120 * Math.sin(u * 3 * Math.PI)),
      accuracy: 5,
      altitudeAccuracy: 8,
      groundSpeed: 22 + 4 * Math.sin(theta),
      segmentStart: s === 0,
    });
  }
  return {
    id: "demo",
    name: "Tochigi · sample flight",
    createdAt: start,
    state: "ready",
    ownerId: null,
    saved: false,
    pendingSync: false,
    cloudSaved: false,
    demo: true,
    error: null,
    fixes,
  };
}

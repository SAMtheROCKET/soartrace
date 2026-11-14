"use strict";

const phaseAnalysis = (() => {
  const rad = Math.PI / 180;
  function distance(a, b) {
    const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) * rad) / 2),
      y = (b.lat - a.lat) * rad;
    return 6371008.8 * Math.hypot(x, y);
  }
  function speed(fixes, i) {
    if (Number.isFinite(fixes[i].groundSpeed)) return fixes[i].groundSpeed;
    if (i < 1 || fixes[i].segmentStart) return 0;
    const dt = (fixes[i].t - fixes[i - 1].t) / 1000;
    return dt > 0 && dt < 30 ? distance(fixes[i - 1], fixes[i]) / dt : 0;
  }
  function bearing(a, b) {
    return Math.atan2(
      (b.lon - a.lon) * Math.cos(((a.lat + b.lat) * rad) / 2),
      b.lat - a.lat,
    );
  }
  function analyze(fixes, calibration, manualEvents = []) {
    if (!Array.isArray(fixes) || !fixes.length) return [];
    const ground = Number(calibration?.fieldElevationM);
    const hasGround =
      Number.isFinite(ground) && calibration?.confirmed === true;
    const agl = (i) =>
      hasGround && Number.isFinite(fixes[i]?.alt)
        ? fixes[i].alt - ground
        : null;
    const events = [];
    function add(type, label, i, confidence = "estimated") {
      if (i < 0 || i >= fixes.length || events.some((e) => e.type === type))
        return;
      events.push({
        type,
        label,
        t: fixes[i].t,
        index: i,
        lat: fixes[i].lat,
        lon: fixes[i].lon,
        confidence,
      });
    }
    add(
      hasGround ? "ground_reference" : "track_start",
      hasGround
        ? "Ground reference confirmed"
        : "Track start (no ground calibration)",
      0,
      hasGround ? "pilot confirmed" : "recorded",
    );
    let roll = -1,
      liftoff = -1;
    for (let i = 1; i < fixes.length; i++) {
      const h = agl(i),
        v = speed(fixes, i);
      if (
        roll < 0 &&
        v >= 1 &&
        v < 4 &&
        (h === null || h < 15) &&
        i + 2 < fixes.length &&
        speed(fixes, i + 1) >= 1 &&
        speed(fixes, i + 2) >= 1
      )
        add(
          "ground_movement",
          "Ground movement / possible taxi",
          i,
          "low confidence",
        );
      if (roll < 0 && v >= 4 && (h === null || h < 20)) {
        if (i + 1 < fixes.length && speed(fixes, i + 1) >= 4) {
          roll = i;
          add("ground_roll", "Launch ground roll", i);
        }
      }
      if (
        liftoff < 0 &&
        roll >= 0 &&
        h !== null &&
        h > 18 &&
        v >= 7 &&
        i + 1 < fixes.length &&
        agl(i + 1) > 18
      ) {
        liftoff = i;
        add("liftoff", "Liftoff and initial climb", i);
      }
    }
    if (liftoff >= 0) {
      const climb = fixes.findIndex((_, i) => i > liftoff && agl(i) > 60);
      if (climb >= 0) add("launch_climb", "Launch climb", climb);
      const launchType = calibration?.launchType;
      if (["winch", "aerotow", "car_tow", "bungee"].includes(launchType)) {
        for (
          let i = Math.max(liftoff + 5, climb + 1);
          i < Math.min(fixes.length - 5, liftoff + 400);
          i++
        ) {
          const j = Math.max(liftoff, i - 5),
            dt = (fixes[i].t - fixes[j].t) / 1000;
          if (
            dt > 0 &&
            agl(i) > 80 &&
            (fixes[i].alt - fixes[j].alt) / dt < 0.3
          ) {
            add(
              "possible_release",
              "Possible launch end / release — review",
              i,
              "low confidence",
            );
            break;
          }
        }
      }
      for (let i = liftoff + 8; i < fixes.length - 2; i++) {
        const start = Math.max(liftoff, i - 20),
          dt = (fixes[i].t - fixes[start].t) / 1000;
        if (
          dt < 35 ||
          dt > 180 ||
          agl(i) < 80 ||
          fixes[i].alt - fixes[start].alt < 20
        )
          continue;
        let turn = 0;
        for (let j = start + 2; j <= i; j++) {
          let delta =
            bearing(fixes[j - 1], fixes[j]) -
            bearing(fixes[j - 2], fixes[j - 1]);
          while (delta > Math.PI) delta -= 2 * Math.PI;
          while (delta < -Math.PI) delta += 2 * Math.PI;
          turn += delta;
        }
        if (Math.abs(turn) > Math.PI * 1.6) {
          add("thermalling", "Possible thermalling", start, "low confidence");
          break;
        }
      }
      const finalTime = fixes.at(-1).t,
        firstTime = fixes[0].t;
      for (let i = liftoff + 3; i < fixes.length - 2; i++) {
        const h = agl(i),
          prev = agl(i - 3);
        if (
          h !== null &&
          prev !== null &&
          h > 200 &&
          h < prev - 18 &&
          fixes[i].t > firstTime + (finalTime - firstTime) * 0.5
        ) {
          add(
            "final_glide",
            "Possible final glide / descent",
            i,
            "low confidence",
          );
          break;
        }
      }
      let approach = -1;
      for (let i = liftoff + 1; i < fixes.length - 2; i++) {
        const h = agl(i),
          prev = agl(i - 2);
        if (
          h !== null &&
          prev !== null &&
          h < 200 &&
          h > 20 &&
          h < prev - 8 &&
          fixes[i].t > firstTime + (finalTime - firstTime) * 0.55
        ) {
          approach = i;
          add("approach", "Approach / circuit", i);
          break;
        }
      }
      if (approach >= 0) {
        const lastHigh = fixes.findLastIndex((_, i) => agl(i) > 35);
        for (let i = approach + 1; i < fixes.length - 1; i++) {
          if (agl(i) !== null && agl(i) < 12 && speed(fixes, i) > 2) {
            if (lastHigh < i) {
              add("touchdown", "Possible touchdown", i, "low confidence");
              if (i + 1 < fixes.length && speed(fixes, i + 1) > 2)
                add("landing_roll", "Landing ground roll", i + 1);
              const stopped = fixes.findIndex(
                (_, j) =>
                  j > i &&
                  speed(fixes, j) < 2 &&
                  j + 1 < fixes.length &&
                  speed(fixes, j + 1) < 2,
              );
              if (stopped > i) add("stop", "Stopped", stopped);
              break;
            }
          }
        }
      }
    }
    for (const mark of Array.isArray(manualEvents) ? manualEvents : []) {
      if (!Number.isFinite(mark?.t) || typeof mark.label !== "string") continue;
      const i = fixes.findIndex((f) => f.t >= mark.t);
      const at = i < 0 ? fixes.length - 1 : i;
      events.push({
        type: mark.type || "manual",
        label: mark.label.slice(0, 80),
        t: mark.t,
        index: at,
        lat: fixes[at].lat,
        lon: fixes[at].lon,
        confidence: "pilot marked",
      });
    }
    return events.sort((a, b) => a.t - b.t);
  }
  return { analyze };
})();
if (typeof module !== "undefined") module.exports = phaseAnalysis;

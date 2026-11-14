"use strict";

/** @typedef {{t:number,lat:number,lon:number,alt?:number,
 * groundSpeed?:number,segmentStart?:boolean}} PhaseFix */

const phaseAnalysis = (() => {
  const RADIANS_PER_DEGREE = Math.PI / 180;
  const EARTH_RADIUS_M = 6371008.8;

  /** Find the ground distance between two fixes in metres. */
  function groundDistance(firstFix, secondFix) {
    const longitudeDelta =
      (secondFix.lon - firstFix.lon) *
      RADIANS_PER_DEGREE *
      Math.cos(((firstFix.lat + secondFix.lat) * RADIANS_PER_DEGREE) / 2);
    const latitudeDelta = (secondFix.lat - firstFix.lat) * RADIANS_PER_DEGREE;
    return EARTH_RADIUS_M * Math.hypot(longitudeDelta, latitudeDelta);
  }

  /** Estimate speed from adjacent fixes when device speed is missing. */
  function groundSpeed(fixes, fixIndex) {
    const currentFix = fixes[fixIndex];
    if (Number.isFinite(currentFix.groundSpeed)) {
      return currentFix.groundSpeed;
    }
    if (fixIndex < 1 || currentFix.segmentStart) return 0;
    const previousFix = fixes[fixIndex - 1];
    const elapsedSeconds = (currentFix.t - previousFix.t) / 1000;
    return elapsedSeconds > 0 && elapsedSeconds < 30
      ? groundDistance(previousFix, currentFix) / elapsedSeconds
      : 0;
  }

  /** Find the planar heading between nearby geographical fixes. */
  function routeBearing(firstFix, secondFix) {
    return Math.atan2(
      (secondFix.lon - firstFix.lon) *
        Math.cos(((firstFix.lat + secondFix.lat) * RADIANS_PER_DEGREE) / 2),
      secondFix.lat - firstFix.lat,
    );
  }

  /** Build a context that appends one estimated event of each type. */
  function createAnalysisContext(fixes, calibration) {
    const fieldElevation = Number(calibration?.fieldElevationM);
    const calibrated =
      Number.isFinite(fieldElevation) && calibration?.confirmed === true;
    const events = [];
    const heightAboveGround = (fixIndex) =>
      calibrated && Number.isFinite(fixes[fixIndex]?.alt)
        ? fixes[fixIndex].alt - fieldElevation
        : null;
    const addEvent = (
      eventType,
      eventLabel,
      fixIndex,
      confidence = "estimated",
    ) => {
      if (
        fixIndex < 0 ||
        fixIndex >= fixes.length ||
        events.some((event) => event.type === eventType)
      )
        return;
      const selectedFix = fixes[fixIndex];
      events.push({
        type: eventType,
        label: eventLabel,
        t: selectedFix.t,
        index: fixIndex,
        lat: selectedFix.lat,
        lon: selectedFix.lon,
        confidence,
      });
    };
    return { fixes, events, calibrated, heightAboveGround, addEvent };
  }

  /** Mark ground movement, launch roll and the first probable liftoff. */
  function detectLaunch(context) {
    const { fixes, heightAboveGround, addEvent } = context;
    let rollIndex = -1;
    let liftoffIndex = -1;
    for (let fixIndex = 1; fixIndex < fixes.length; fixIndex++) {
      const height = heightAboveGround(fixIndex);
      const speed = groundSpeed(fixes, fixIndex);
      if (
        rollIndex < 0 &&
        speed >= 1 &&
        speed < 4 &&
        (height === null || height < 15) &&
        fixIndex + 2 < fixes.length &&
        groundSpeed(fixes, fixIndex + 1) >= 1 &&
        groundSpeed(fixes, fixIndex + 2) >= 1
      ) {
        addEvent(
          "ground_movement",
          "Ground movement / possible taxi",
          fixIndex,
          "low confidence",
        );
      }
      if (
        rollIndex < 0 &&
        speed >= 4 &&
        (height === null || height < 20) &&
        fixIndex + 1 < fixes.length &&
        groundSpeed(fixes, fixIndex + 1) >= 4
      ) {
        rollIndex = fixIndex;
        addEvent("ground_roll", "Launch ground roll", fixIndex);
      }
      if (
        liftoffIndex < 0 &&
        rollIndex >= 0 &&
        height !== null &&
        height > 18 &&
        speed >= 7 &&
        fixIndex + 1 < fixes.length &&
        heightAboveGround(fixIndex + 1) > 18
      ) {
        liftoffIndex = fixIndex;
        addEvent("liftoff", "Liftoff and initial climb", fixIndex);
      }
    }
    return liftoffIndex;
  }

  /** Mark launch climb and a possible tow or cable release. */
  function detectLaunchEnd(context, calibration, liftoffIndex) {
    const { fixes, heightAboveGround, addEvent } = context;
    const climbIndex = fixes.findIndex(
      (_fix, fixIndex) =>
        fixIndex > liftoffIndex && heightAboveGround(fixIndex) > 60,
    );
    if (climbIndex >= 0) {
      addEvent("launch_climb", "Launch climb", climbIndex);
    }
    const launchType = calibration?.launchType;
    if (!["winch", "aerotow", "car_tow", "bungee"].includes(launchType)) {
      return;
    }
    const searchStart = Math.max(liftoffIndex + 5, climbIndex + 1);
    const searchEnd = Math.min(fixes.length - 5, liftoffIndex + 400);
    for (let fixIndex = searchStart; fixIndex < searchEnd; fixIndex++) {
      const earlierIndex = Math.max(liftoffIndex, fixIndex - 5);
      const elapsedSeconds = (fixes[fixIndex].t - fixes[earlierIndex].t) / 1000;
      if (
        elapsedSeconds > 0 &&
        heightAboveGround(fixIndex) > 80 &&
        (fixes[fixIndex].alt - fixes[earlierIndex].alt) / elapsedSeconds < 0.3
      ) {
        addEvent(
          "possible_release",
          "Possible launch end / release — review",
          fixIndex,
          "low confidence",
        );
        break;
      }
    }
  }

  /** Sum signed heading changes across a candidate thermal turn. */
  function accumulatedTurn(fixes, startIndex, endIndex) {
    let turnRadians = 0;
    for (let fixIndex = startIndex + 2; fixIndex <= endIndex; fixIndex++) {
      let headingDelta =
        routeBearing(fixes[fixIndex - 1], fixes[fixIndex]) -
        routeBearing(fixes[fixIndex - 2], fixes[fixIndex - 1]);
      while (headingDelta > Math.PI) headingDelta -= 2 * Math.PI;
      while (headingDelta < -Math.PI) headingDelta += 2 * Math.PI;
      turnRadians += headingDelta;
    }
    return turnRadians;
  }

  /** Mark the first plausible climb while circling. */
  function detectThermalling(context, liftoffIndex) {
    const { fixes, heightAboveGround, addEvent } = context;
    for (
      let fixIndex = liftoffIndex + 8;
      fixIndex < fixes.length - 2;
      fixIndex++
    ) {
      const startIndex = Math.max(liftoffIndex, fixIndex - 20);
      const elapsedSeconds = (fixes[fixIndex].t - fixes[startIndex].t) / 1000;
      if (
        elapsedSeconds < 35 ||
        elapsedSeconds > 180 ||
        heightAboveGround(fixIndex) < 80 ||
        fixes[fixIndex].alt - fixes[startIndex].alt < 20
      )
        continue;
      if (
        Math.abs(accumulatedTurn(fixes, startIndex, fixIndex)) >
        Math.PI * 1.6
      ) {
        addEvent(
          "thermalling",
          "Possible thermalling",
          startIndex,
          "low confidence",
        );
        break;
      }
    }
  }

  /** Mark the first plausible late descent from altitude. */
  function detectFinalGlide(context, liftoffIndex) {
    const { fixes, heightAboveGround, addEvent } = context;
    const firstTime = fixes[0].t;
    const finalTime = fixes.at(-1).t;
    for (
      let fixIndex = liftoffIndex + 3;
      fixIndex < fixes.length - 2;
      fixIndex++
    ) {
      const height = heightAboveGround(fixIndex);
      const previousHeight = heightAboveGround(fixIndex - 3);
      if (
        height !== null &&
        previousHeight !== null &&
        height > 200 &&
        height < previousHeight - 18 &&
        fixes[fixIndex].t > firstTime + (finalTime - firstTime) * 0.5
      ) {
        addEvent(
          "final_glide",
          "Possible final glide / descent",
          fixIndex,
          "low confidence",
        );
        break;
      }
    }
  }

  /** Find a late low descent that may be an approach. */
  function detectApproach(context, liftoffIndex) {
    const { fixes, heightAboveGround, addEvent } = context;
    const firstTime = fixes[0].t;
    const finalTime = fixes.at(-1).t;
    for (
      let fixIndex = liftoffIndex + 1;
      fixIndex < fixes.length - 2;
      fixIndex++
    ) {
      const height = heightAboveGround(fixIndex);
      const previousHeight = heightAboveGround(fixIndex - 2);
      if (
        height !== null &&
        previousHeight !== null &&
        height < 200 &&
        height > 20 &&
        height < previousHeight - 8 &&
        fixes[fixIndex].t > firstTime + (finalTime - firstTime) * 0.55
      ) {
        addEvent("approach", "Approach / circuit", fixIndex);
        return fixIndex;
      }
    }
    return -1;
  }

  /** Mark touchdown, landing roll and the first sustained stop. */
  function detectLanding(context, approachIndex) {
    if (approachIndex < 0) return;
    const { fixes, heightAboveGround, addEvent } = context;
    const lastHighIndex = fixes.findLastIndex(
      (_fix, fixIndex) => heightAboveGround(fixIndex) > 35,
    );
    for (
      let fixIndex = approachIndex + 1;
      fixIndex < fixes.length - 1;
      fixIndex++
    ) {
      const height = heightAboveGround(fixIndex);
      if (
        height === null ||
        height >= 12 ||
        groundSpeed(fixes, fixIndex) <= 2 ||
        lastHighIndex >= fixIndex
      )
        continue;
      addEvent("touchdown", "Possible touchdown", fixIndex, "low confidence");
      if (fixIndex + 1 < fixes.length && groundSpeed(fixes, fixIndex + 1) > 2)
        addEvent("landing_roll", "Landing ground roll", fixIndex + 1);
      const stoppedIndex = fixes.findIndex(
        (_fix, candidateIndex) =>
          candidateIndex > fixIndex &&
          groundSpeed(fixes, candidateIndex) < 2 &&
          candidateIndex + 1 < fixes.length &&
          groundSpeed(fixes, candidateIndex + 1) < 2,
      );
      if (stoppedIndex > fixIndex) {
        addEvent("stop", "Stopped", stoppedIndex);
      }
      break;
    }
  }

  /** Add pilot-marked events without deduplicating their labels. */
  function addManualEvents(context, manualEvents) {
    const { fixes, events } = context;
    for (const markedEvent of Array.isArray(manualEvents) ? manualEvents : []) {
      if (
        !Number.isFinite(markedEvent?.t) ||
        typeof markedEvent.label !== "string"
      )
        continue;
      const matchingIndex = fixes.findIndex((fix) => fix.t >= markedEvent.t);
      const fixIndex = matchingIndex < 0 ? fixes.length - 1 : matchingIndex;
      events.push({
        type: markedEvent.type || "manual",
        label: markedEvent.label.slice(0, 80),
        t: markedEvent.t,
        index: fixIndex,
        lat: fixes[fixIndex].lat,
        lon: fixes[fixIndex].lon,
        confidence: "pilot marked",
      });
    }
  }

  /**
   * Estimate reviewable gliding phases from a calibrated GPS track.
   * @param {PhaseFix[]} fixes - Chronological flight positions.
   * @param {object} calibration - Confirmed field reference and launch type.
   * @param {object[]} manualEvents - Pilot-marked observations.
   * @returns {object[]} Chronological phase events with confidence labels.
   * @warning All automatic labels are estimates, never certified events.
   */
  function analyze(fixes, calibration, manualEvents = []) {
    if (!Array.isArray(fixes) || fixes.length === 0) return [];
    const context = createAnalysisContext(fixes, calibration);
    context.addEvent(
      context.calibrated ? "ground_reference" : "track_start",
      context.calibrated
        ? "Ground reference confirmed"
        : "Track start (no ground calibration)",
      0,
      context.calibrated ? "pilot confirmed" : "recorded",
    );
    const liftoffIndex = detectLaunch(context);
    if (liftoffIndex >= 0) {
      detectLaunchEnd(context, calibration, liftoffIndex);
      detectThermalling(context, liftoffIndex);
      detectFinalGlide(context, liftoffIndex);
      const approachIndex = detectApproach(context, liftoffIndex);
      detectLanding(context, approachIndex);
    }
    addManualEvents(context, manualEvents);
    return context.events.sort(
      (firstEvent, secondEvent) => firstEvent.t - secondEvent.t,
    );
  }

  return { analyze };
})();

if (typeof module !== "undefined") module.exports = phaseAnalysis;

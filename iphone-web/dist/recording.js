"use strict";

function pauseWebRecording(reason) {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  if (flight.state === "recording") {
    flight.state = "paused";
    void putFlight(flight).catch(() =>
      notify("Could not store the draft on this iPhone."),
    );
    renderFlight();
    if (reason) notify(reason);
  }
}
function beginWatch() {
  if (!window.isSecureContext) {
    pauseWebRecording(
      "Location needs HTTPS. Open the published Soartrace link.",
    );
    return;
  }
  if (!navigator.geolocation) {
    pauseWebRecording("This browser does not offer location recording.");
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (flight.state !== "recording") return;
      const c = position.coords,
        previous = flight.fixes.at(-1),
        t = Math.round(position.timestamp);
      if (
        !Number.isFinite(c.latitude) ||
        !Number.isFinite(c.longitude) ||
        Math.abs(c.latitude) > 90 ||
        Math.abs(c.longitude) > 180 ||
        (previous && t <= previous.t)
      )
        return;
      const rawAlt = Number.isFinite(c.altitude) ? c.altitude : null;
      const offset = flight.calibration?.offsetM;
      const alt =
        rawAlt === null
          ? null
          : Number.isFinite(offset)
            ? rawAlt + offset
            : flight.calibration?.confirmed
              ? null
              : rawAlt;
      const fix = {
        t,
        lat: c.latitude,
        lon: c.longitude,
        rawAlt,
        alt,
        accuracy: Number.isFinite(c.accuracy) ? c.accuracy : null,
        altitudeAccuracy: Number.isFinite(c.altitudeAccuracy)
          ? c.altitudeAccuracy
          : null,
        groundSpeed: Number.isFinite(c.speed) ? c.speed : null,
        segmentStart: !previous || t - previous.t > MAX_GAP_MS,
      };
      flight.fixes.push(fix);
      replayMs = stats(flight.fixes).seconds * 1000;
      void putFlight(flight).catch(() =>
        notify("Could not store the latest GPS points."),
      );
      $("detail-body").textContent =
        `${flight.fixes.length.toLocaleString()} fixes · ${stats(flight.fixes).segments} segments · ${stats(flight.fixes).knownAlt} altitude readings.`;
      updateReplay();
      renderMap();
    },
    (error) => {
      pauseWebRecording(
        error.code === 1
          ? "Location permission was denied. Allow location in Safari settings to record."
          : `Location paused: ${error.message}`,
      );
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
  );
}
function preflightSetup() {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "dialog-backdrop";
    const panel = document.createElement("div");
    panel.className = "dialog preflight-dialog";
    panel.innerHTML =
      '<h2>Preflight ground check</h2><p>Choose the launch method and enter the known airfield elevation above mean sea level. Stay stationary on the ground while GPS is checked.</p><label>Launch method<select id="preflight-launch"><option value="winch">Winch</option><option value="aerotow">Aerotow</option><option value="self_launch">Self-launch</option><option value="car_tow">Car tow</option><option value="bungee">Bungee</option><option value="other">Other / unknown</option></select></label><label>Field elevation above MSL<input id="preflight-elevation" type="number" step="1" required /></label><label>Unit<select id="preflight-unit"><option value="m">metres</option><option value="ft">feet</option></select></label><button id="preflight-check" class="secondary">Check phone GPS</button><p id="preflight-status" role="status"></p><label class="check-line"><input id="preflight-confirm-ground" type="checkbox" /> Yes, the glider is stationary on the ground at this field elevation.</label><button id="preflight-confirm" class="primary" disabled>Confirm ground reference and record</button><button id="preflight-cancel" class="text-button">Cancel</button>';
    backdrop.append(panel);
    document.body.append(backdrop);
    let position = null,
      checkedElevationM = null;
    const close = (value) => {
      backdrop.remove();
      resolve(value);
    };
    panel
      .querySelector("#preflight-cancel")
      .addEventListener("click", () => close(null));
    panel.querySelector("#preflight-check").addEventListener("click", () => {
      const enteredElevation = Number(
        panel.querySelector("#preflight-elevation").value,
      );
      const fieldElevationM =
        panel.querySelector("#preflight-unit").value === "ft"
          ? enteredElevation * 0.3048
          : enteredElevation;
      if (
        !panel.querySelector("#preflight-elevation").value ||
        !Number.isFinite(fieldElevationM) ||
        fieldElevationM < -500 ||
        fieldElevationM > 9000
      ) {
        panel.querySelector("#preflight-status").textContent =
          "Enter a valid known field elevation above MSL.";
        return;
      }
      if (!navigator.geolocation) {
        panel.querySelector("#preflight-status").textContent =
          "This browser has no GPS location access.";
        return;
      }
      panel.querySelector("#preflight-status").textContent =
        "Checking location…";
      navigator.geolocation.getCurrentPosition(
        (result) => {
          position = result;
          checkedElevationM = fieldElevationM;
          const c = result.coords,
            alt = Number.isFinite(c.altitude)
              ? `${Math.round(c.altitude)} m above WGS84 ellipsoid`
              : `unavailable`;
          const vertical = Number.isFinite(c.altitudeAccuracy)
            ? `; vertical accuracy about ${Math.round(c.altitudeAccuracy)} m`
            : "";
          panel.querySelector("#preflight-status").textContent =
            `GPS fix: horizontal accuracy about ${Math.round(c.accuracy)} m${vertical}; device altitude ${alt}. The known field elevation will set the MSL reference. Review this before confirming.`;
          panel.querySelector("#preflight-elevation").disabled = true;
          panel.querySelector("#preflight-unit").disabled = true;
          panel.querySelector("#preflight-launch").disabled = true;
          panel.querySelector("#preflight-confirm").disabled = false;
        },
        (error) =>
          (panel.querySelector("#preflight-status").textContent =
            `GPS check failed: ${error.message}`),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    });
    panel.querySelector("#preflight-confirm").addEventListener("click", () => {
      if (!position) return;
      if (!panel.querySelector("#preflight-confirm-ground").checked) {
        panel.querySelector("#preflight-status").textContent =
          "Confirm the glider is stationary on the ground first.";
        return;
      }
      close({
        position,
        launchType: panel.querySelector("#preflight-launch").value,
        fieldElevationM: checkedElevationM,
      });
    });
  });
}
async function startRecording() {
  stopReplay();
  const setup = await preflightSetup();
  if (!setup) return;
  if (
    !flight.demo &&
    !flight.saved &&
    flight.fixes.length &&
    !confirm(
      "Replace the current unsaved draft? Download it first if you want to keep it.",
    )
  )
    return;
  if (!flight.demo && !flight.saved) await removeFlight(flight.id);
  flight = {
    id: crypto.randomUUID(),
    name: `Flight · ${new Date().toLocaleDateString()}`,
    createdAt: Date.now(),
    state: "recording",
    demo: false,
    saved: false,
    ownerId: account.state.user?.id || null,
    cloudSaved: false,
    fixes: [],
  };
  const c = setup.position.coords;
  const rawGroundAltitude = Number.isFinite(c.altitude) ? c.altitude : null;
  const offsetM =
    rawGroundAltitude === null
      ? null
      : setup.fieldElevationM - rawGroundAltitude;
  flight.launchType = setup.launchType;
  flight.calibration = {
    confirmed: true,
    launchType: setup.launchType,
    fieldElevationM: setup.fieldElevationM,
    rawGroundAltitude,
    offsetM,
    checkedAt: setup.position.timestamp,
    horizontalAccuracyM: c.accuracy,
    verticalAccuracyM: c.altitudeAccuracy,
  };
  flight.manualEvents = [];
  flight.fixes.push({
    t: Math.round(setup.position.timestamp),
    lat: c.latitude,
    lon: c.longitude,
    rawAlt: rawGroundAltitude,
    alt: setup.fieldElevationM,
    accuracy: c.accuracy,
    altitudeAccuracy: c.altitudeAccuracy,
    groundSpeed: 0,
    segmentStart: true,
  });
  replayMs = 0;
  await putFlight(flight);
  renderFlight();
  beginWatch();
}
function pauseOrResume() {
  if (flight.state === "recording") {
    pauseWebRecording("Recording paused. Keep the app open when you resume.");
    return;
  }
  if (flight.state === "paused") {
    flight.state = "recording";
    void putFlight(flight);
    renderFlight();
    beginWatch();
  }
}
async function stopRecording() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  flight.state = "ready";
  await putFlight(flight);
  replayMs = 0;
  renderFlight();
  notify("Recording stopped. Review and save this draft.");
}
async function saveRecording() {
  if (flight.fixes.length < 2) {
    notify("Record at least two GPS points before saving.");
    return;
  }
  flight.saved = true;
  await putFlight(flight);
  await loadLibrary();
  if (flight.ownerId) {
    await syncPendingFlights();
    notify("Flight saved. Cloud sync runs when connected.");
  } else
    notify(
      "Guest flight kept until its first complete replay. Register to keep it.",
    );
}

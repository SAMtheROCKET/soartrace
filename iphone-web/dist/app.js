"use strict";

const { MAX_GAP_MS, makeDemo, timeLabel, stats, sampleAt, routeData } =
  webFlightMath;
const { dbAction, putFlight, removeFlight } = webFlightStore;
const $ = (id) => document.getElementById(id);
const GOOGLE_KEY_NAME = "soartrace-web-google-demo-key";
const VIEW_NAMES = {
  terrain: "3D TERRAIN",
  streets: "STREET MAP",
  nasa: "NASA IMAGERY",
  satellite: "GOOGLE SATELLITE",
  google3d: "GOOGLE 3D",
  track3d: "3D TRACK",
};
const demo = makeDemo();
let flight = demo;
let view = "terrain";
let map = null;
let mapMarker = null;
let googleMap = null;
let googleMarker = null;
let mapGeneration = 0;
let playTimer = null;
let replayMs = 0;
let replaySpeed = 8;
let watchId = null;
let toastTimer = null;
let mapOrbit = { yaw: -0.7, tilt: 0.72, zoom: 1 };
let library = [];
let loadedAccountId = null;
let syncingCloud = false;

async function loadLibrary() {
  const all = await dbAction("readonly", (store) => store.getAll());
  const owner = account.state.user?.id;
  const visible = (item) => !item.ownerId || item.ownerId === owner;
  library = all
    .filter((item) => item.saved && visible(item))
    .sort((a, b) => b.createdAt - a.createdAt);
  const draft = all.find((item) => !item.saved && visible(item));
  if (draft && (flight.demo || flight.id === draft.id)) {
    flight = draft;
    if (draft.state === "recording") {
      flight.state = "paused";
      await putFlight(flight);
    }
  }
  renderLibrary();
  renderFlight();
}
function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4400);
}
function selectTab(tab) {
  for (const screen of document.querySelectorAll(".screen"))
    screen.classList.toggle("active", screen.id === `${tab}-screen`);
  for (const button of document.querySelectorAll(".tabbar button"))
    button.classList.toggle("active", button.dataset.tab === tab);
  window.scrollTo({ top: 0, behavior: "instant" });
  if (tab === "flight" && map) requestAnimationFrame(() => map.resize());
  if (tab === "groups")
    void renderGroups().catch(
      (error) => ($("group-status").textContent = error.message),
    );
}
function selectFlight(item) {
  if (flight.state === "recording") {
    notify("Stop recording before opening another flight.");
    return;
  }
  stopReplay();
  flight = item;
  replayMs = 0;
  renderFlight();
  selectTab("flight");
}
function renderPhases() {
  const visible = !flight.demo && flight.fixes.length >= 2;
  $("phase-card").classList.toggle("hidden", !visible);
  if (!visible) return;
  const calibrated =
    flight.calibration?.confirmed &&
    Number.isFinite(flight.calibration.fieldElevationM);
  $("phase-note").textContent = calibrated
    ? `Launch: ${String(flight.launchType || "unknown").replace(/_/g, " ")} · Field reference: ${flight.calibration.fieldElevationM} m MSL. GPS phase labels are estimates for review, not confirmed flight events.`
    : "No field calibration in this track. Altitude-based phase estimates are unavailable; add pilot-reviewed points below.";
  const list = $("phase-list");
  list.replaceChildren();
  for (const event of phaseAnalysis.analyze(
    flight.fixes,
    flight.calibration,
    flight.manualEvents || [],
  )) {
    const row = document.createElement("button");
    row.className = "phase-entry";
    const label = document.createElement("strong");
    label.textContent = event.label;
    row.append(label);
    const meta = document.createElement("small");
    meta.className = "phase-meta";
    meta.textContent = `${new Date(event.t).toLocaleTimeString()} · ${event.confidence}`;
    row.append(meta);
    row.addEventListener("click", () => {
      replayMs = Math.max(0, event.t - flight.fixes[0].t);
      updateReplay();
    });
    list.append(row);
  }
  $("manual-phase").disabled =
    flight.ownerId && flight.ownerId !== account.state.user?.id;
  $("add-phase").disabled =
    flight.ownerId && flight.ownerId !== account.state.user?.id;
}
function renderFlight() {
  const isDemo = flight.demo,
    fixes = flight.fixes,
    total = stats(fixes);
  $("flight-eyebrow").textContent = isDemo
    ? "EXPLORE A SAMPLE"
    : flight.state === "recording"
      ? "RECORDING NOW"
      : "YOUR FLIGHT";
  $("flight-heading").textContent = isDemo
    ? "See your flight unfold."
    : flight.state === "recording"
      ? "Capture the moment."
      : "Relive the route.";
  $("flight-name").textContent = flight.name;
  $("flight-badge").textContent = isDemo
    ? "SIMULATED"
    : flight.state === "recording"
      ? "LIVE"
      : flight.saved
        ? "SAVED"
        : "DRAFT";
  $("detail-heading").textContent = isDemo
    ? "A free first flight"
    : flight.source === "gpx"
      ? "Imported GPX flight"
      : "Recording details";
  $("detail-body").textContent = isDemo
    ? "This 18-minute synthetic flight lets you try replay without an account or GPS permission. Open the Home Screen app once online and let it load before using the sample offline."
    : `${fixes.length.toLocaleString()} fixes · ${total.segments} segments · ${total.knownAlt} altitude readings.`;
  $("replay-position").max = String(Math.max(1, total.seconds));
  $("replay-total").textContent = timeLabel(total.seconds);
  $("replay-card").classList.toggle("hidden", flight.state === "recording");
  $("record-live-actions").classList.toggle(
    "hidden",
    flight.state !== "recording" && flight.state !== "paused",
  );
  $("record-idle-actions").classList.toggle(
    "hidden",
    flight.state === "recording",
  );
  $("record-ready-actions").classList.toggle(
    "hidden",
    isDemo || flight.state !== "ready" || flight.saved || fixes.length < 2,
  );
  $("record-pause").textContent =
    flight.state === "paused" ? "Resume" : "Pause";
  $("record-start").textContent =
    flight.state === "paused" ? "● New flight" : "● Record a flight";
  $("record-status").textContent =
    flight.state === "recording"
      ? "Recording in the foreground. Keep this web app open and the screen awake."
      : flight.state === "paused"
        ? "Paused. Resume while the web app is open, or stop and review."
        : !isDemo && !flight.ownerId
          ? "Guest flight: it disappears after one complete replay. Sign in to keep it."
          : "";
  updateReplay();
  renderMap();
  renderPhases();
}
function updateReplay() {
  const total = stats(flight.fixes),
    duration = total.seconds * 1000;
  replayMs = Math.min(replayMs, duration);
  const position = flight.fixes.length
    ? sampleAt(flight.fixes, flight.fixes[0].t + replayMs)
    : { fix: null, gap: false };
  $("replay-position").value = String(Math.floor(replayMs / 1000));
  $("replay-current").textContent = timeLabel(replayMs / 1000);
  $("stat-time").textContent = timeLabel(replayMs / 1000);
  $("stat-alt").textContent =
    position.fix?.alt == null ? "—" : `${Math.round(position.fix.alt)} m`;
  $("stat-dist").textContent = `${(total.meters / 1000).toFixed(1)} km`;
  $("stat-alt-label").textContent = flight.calibration?.confirmed
    ? "CALIBRATED MSL"
    : flight.source === "gpx"
      ? "GPX ALTITUDE"
      : "DEVICE ALTITUDE";
  $("replay-toggle").disabled = flight.fixes.length < 2;
  updateMapCursor(position.fix, position.gap);
}
function stopReplay() {
  if (playTimer) {
    cancelAnimationFrame(playTimer);
    playTimer = null;
  }
  $("replay-toggle").textContent = "▶ Replay flight";
}
function toggleReplay() {
  if (playTimer) {
    stopReplay();
    return;
  }
  const duration = stats(flight.fixes).seconds * 1000;
  if (replayMs >= duration) replayMs = 0;
  let last = performance.now();
  $("replay-toggle").textContent = "Pause replay";
  const tick = (now) => {
    const delta = now - last;
    last = now;
    replayMs = Math.min(duration, replayMs + delta * replaySpeed);
    updateReplay();
    if (replayMs >= duration) {
      stopReplay();
      void finishGuestReplay();
    } else playTimer = requestAnimationFrame(tick);
  };
  playTimer = requestAnimationFrame(tick);
}
async function finishGuestReplay() {
  if (flight.demo || flight.ownerId) return;
  const finished = flight;
  await removeFlight(finished.id);
  flight = demo;
  replayMs = 0;
  await loadLibrary();
  selectTab("account");
  notify(
    "Guest replay finished. Its flight data was removed. Register to keep future flights.",
  );
}

function renderLibrary() {
  $("library-count").textContent = String(library.length);
  $("library-intro-text").textContent = account.state.user
    ? "Your signed-in flights sync to your private account history when online. Guest flights remain on this device until one complete replay. Download a backup to Files."
    : "Guest flights stay only on this device and disappear after one complete replay. Create an account to keep a private cloud history.";
  const list = $("library-list");
  list.replaceChildren();
  for (const item of library) {
    const card = document.createElement("div");
    card.className = "card flight-item";
    const title = document.createElement("h2");
    title.textContent = item.name;
    card.append(title);
    const meta = document.createElement("div");
    meta.className = "flight-meta";
    meta.textContent = `${new Date(item.createdAt).toLocaleString()} · ${timeLabel(stats(item.fixes).seconds)} · ${item.fixes.length} fixes · ${item.ownerId ? (item.cloudSaved ? "Cloud saved" : item.syncError || "Cloud sync pending") : "One guest replay"}`;
    card.append(meta);
    const row = document.createElement("div");
    row.className = "button-row";
    const replay = document.createElement("button");
    replay.className = "secondary";
    replay.textContent = "Replay";
    replay.addEventListener("click", () => selectFlight(item));
    row.append(replay);
    if (!item.ownerId && account.state.user) {
      const keep = document.createElement("button");
      keep.className = "secondary";
      keep.textContent = "Keep in my account";
      keep.addEventListener(
        "click",
        () =>
          void keepGuestFlight(item).catch((error) => notify(error.message)),
      );
      row.append(keep);
    }
    const download = document.createElement("button");
    download.className = "secondary";
    download.textContent = "Download";
    download.addEventListener("click", () => chooseExport(item));
    row.append(download);
    card.append(row);
    if (item.ownerId === account.state.user?.id && item.cloudSaved) {
      const share = document.createElement("button");
      share.className = "secondary";
      share.textContent = "Share to a group";
      share.addEventListener(
        "click",
        () =>
          void shareFlightToGroup(item).catch((error) => notify(error.message)),
      );
      card.append(share);
    }
    const remove = document.createElement("button");
    remove.className = "delete-button";
    remove.textContent = item.cloudSaved
      ? "Delete flight from account and iPhone"
      : "Delete from this iPhone";
    remove.addEventListener("click", async () => {
      if (
        !confirm("Delete this flight? Download a backup first if you need it.")
      )
        return;
      try {
        if (item.cloudSaved) await account.deleteFlight(item.id);
        await removeFlight(item.id);
        if (flight.id === item.id) {
          flight = demo;
          replayMs = 0;
        }
        await loadLibrary();
        notify("Flight deleted.");
      } catch (error) {
        notify(`Could not delete: ${error.message}`);
      }
    });
    card.append(remove);
    list.append(card);
  }
}

function importedCalibration(item) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "dialog-backdrop";
    const panel = document.createElement("div");
    panel.className = "dialog preflight-dialog";
    const raw = item.fixes[0]?.alt;
    panel.innerHTML =
      '<h2>Review imported ground point</h2><p>If the first GPX point was recorded stationary on the airfield, enter its known elevation to estimate MSL altitude and flight phases. Skip if the track begins in the air.</p><label>Launch method<select id="import-launch"><option value="winch">Winch</option><option value="aerotow">Aerotow</option><option value="self_launch">Self-launch</option><option value="car_tow">Car tow</option><option value="bungee">Bungee</option><option value="other">Other / unknown</option></select></label><label>Field elevation above MSL<input id="import-elevation" type="number" step="1" /></label><label>Unit<select id="import-unit"><option value="m">metres</option><option value="ft">feet</option></select></label><label class="check-line"><input id="import-confirm" type="checkbox" /> Yes, the first GPX point is stationary on the ground.</label><p id="import-status" role="status"></p><button id="import-calibrate" class="primary">Apply ground reference</button><button id="import-skip" class="text-button">Import without calibration</button>';
    backdrop.append(panel);
    document.body.append(backdrop);
    const close = (value) => {
      backdrop.remove();
      resolve(value);
    };
    if (!Number.isFinite(raw))
      panel.querySelector("#import-status").textContent =
        "The first GPX point has no altitude; phase estimates will be limited.";
    panel
      .querySelector("#import-skip")
      .addEventListener("click", () => close(null));
    panel.querySelector("#import-calibrate").addEventListener("click", () => {
      const entered = Number(panel.querySelector("#import-elevation").value),
        fieldElevationM =
          panel.querySelector("#import-unit").value === "ft"
            ? entered * 0.3048
            : entered;
      if (!Number.isFinite(raw)) {
        panel.querySelector("#import-status").textContent =
          "This GPX track has no altitude at its first point. Choose import without calibration.";
        return;
      }
      if (!panel.querySelector("#import-confirm").checked) {
        panel.querySelector("#import-status").textContent =
          "Confirm the first point was on the ground.";
        return;
      }
      if (
        !panel.querySelector("#import-elevation").value ||
        !Number.isFinite(fieldElevationM) ||
        fieldElevationM < -500 ||
        fieldElevationM > 9000
      ) {
        panel.querySelector("#import-status").textContent =
          "Enter a valid known field elevation.";
        return;
      }
      close({
        launchType: panel.querySelector("#import-launch").value,
        fieldElevationM,
        rawGroundAltitude: raw,
      });
    });
  });
}
async function importGpx(file) {
  if (!file) return;
  if (flight.state === "recording")
    throw new Error("Stop the current recording before importing a flight.");
  if (file.size > 25 * 1024 * 1024)
    throw new Error("Choose a GPX file smaller than 25 MB.");
  const imported = parseGpxFlight(await file.text(), file.name);
  const setup = await importedCalibration(imported);
  if (setup) {
    const offsetM = setup.fieldElevationM - setup.rawGroundAltitude;
    imported.launchType = setup.launchType;
    imported.calibration = {
      confirmed: true,
      source: "gpx-first-point",
      launchType: setup.launchType,
      fieldElevationM: setup.fieldElevationM,
      rawGroundAltitude: setup.rawGroundAltitude,
      offsetM,
      checkedAt: imported.fixes[0].t,
    };
    imported.fixes = imported.fixes.map((fix) => ({
      ...fix,
      rawAlt: fix.alt,
      alt: fix.alt === null ? null : fix.alt + offsetM,
    }));
  }
  imported.ownerId = account.state.user?.id || null;
  imported.cloudSaved = false;
  await putFlight(imported);
  await loadLibrary();
  $("gpx-import-status").textContent =
    `Imported ${imported.name} with ${imported.fixes.length.toLocaleString()} GPS points.`;
  selectFlight(imported);
  if (imported.ownerId) {
    await syncPendingFlights();
    notify("GPX imported. Cloud sync runs when connected.");
  } else notify("GPX imported for one guest replay. Sign in to keep it.");
}

async function keepGuestFlight(item) {
  if (!account.state.user)
    throw new Error("Sign in first to keep this flight.");
  item.ownerId = account.state.user.id;
  item.cloudSaved = false;
  await putFlight(item);
  await loadLibrary();
  await syncPendingFlights();
  notify(
    "Flight added to your account. Check its cloud sync status in History.",
  );
}
async function syncPendingFlights() {
  if (
    syncingCloud ||
    !account.state.user ||
    !account.state.profile ||
    !navigator.onLine
  )
    return;
  syncingCloud = true;
  try {
    for (const item of [...library]) {
      if (item.ownerId !== account.state.user.id || item.cloudSaved) continue;
      try {
        await account.saveFlight(item);
        item.cloudSaved = true;
        item.syncError = null;
      } catch (error) {
        item.syncError = error.message.includes("quota_exceeded")
          ? "Free cloud limit reached (3 flights)"
          : "Cloud sync pending";
      }
      await putFlight(item);
    }
  } finally {
    syncingCloud = false;
    await loadLibrary();
  }
}
async function pullCloudFlights() {
  if (!account.state.user || !navigator.onLine) return;
  for (const remote of await account.cloudFlights()) {
    const local = await dbAction("readonly", (store) => store.get(remote.id));
    if (local) {
      local.cloudSaved = true;
      local.syncError = null;
      await putFlight(local);
    } else await putFlight(remote);
  }
  await loadLibrary();
}
async function onAccountChanged() {
  renderAccount();
  const owner = account.state.user?.id || null;
  if (flight.ownerId && flight.ownerId !== owner) {
    stopReplay();
    flight = demo;
    replayMs = 0;
  }
  const changed = loadedAccountId !== owner;
  loadedAccountId = owner;
  await loadLibrary();
  if (changed && owner && !account.state.profile) selectTab("account");
  if (changed && owner) {
    await pullCloudFlights();
    await syncPendingFlights();
  }
}

function setupAccountEntryEvents() {
  document
    .querySelectorAll(".tabbar button")
    .forEach((button) =>
      button.addEventListener("click", () => selectTab(button.dataset.tab)),
    );
  $("google-sign-in").addEventListener("click", () => {
    $("account-status").textContent = "Opening Google sign-in…";
    void account
      .signInWithGoogle()
      .catch((error) => ($("account-status").textContent = error.message));
  });
  $("account-login-form").addEventListener("submit", (event) => {
    event.preventDefault();
    $("account-status").textContent = "Signing in…";
    void account
      .signIn($("login-email").value, $("login-password").value)
      .then(() => {
        $("account-status").textContent = "Signed in. Your history is ready.";
        selectTab("library");
      })
      .catch((error) => ($("account-status").textContent = error.message));
  });
  $("account-email-link").addEventListener(
    "click",
    () =>
      void account
        .sendLink($("login-email").value)
        .then(
          () =>
            ($("account-status").textContent =
              "Check your email for the sign-in link. Open it in Safari, then set a password in Account."),
        )
        .catch((error) => ($("account-status").textContent = error.message)),
  );
  $("account-profile-form").addEventListener("submit", (event) => {
    event.preventDefault();
    $("account-status").textContent = "Saving registration…";
    void account
      .saveProfile({
        first_name: $("profile-first-name").value,
        middle_name: $("profile-middle-name").value,
        last_name: $("profile-last-name").value,
        country: $("profile-country").value,
        phone: $("profile-phone").value,
      })
      .then(() => {
        $("account-status").textContent = account.state.profile
          ? "Profile saved. Cloud flight history is ready."
          : "Profile could not be confirmed. Please try again.";
        if (account.state.profile) void syncPendingFlights();
      })
      .catch((error) => ($("account-status").textContent = error.message));
  });
}

function setupGroupEvents() {
  $("groups-open").addEventListener("click", () => selectTab("groups"));
  $("groups-back").addEventListener("click", () => selectTab("account"));
  $("group-create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    $("group-status").textContent = "Creating group…";
    void account
      .createGroup($("group-name").value)
      .then(() => {
        $("group-name").value = "";
        $("group-status").textContent =
          "Group created. Share its invite code privately.";
        return renderGroups();
      })
      .catch((error) => ($("group-status").textContent = error.message));
  });
  $("group-join-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void account
      .joinGroup($("group-code").value)
      .then((name) => {
        $("group-code").value = "";
        $("group-status").textContent =
          `Membership requested for ${name}. A group manager must approve it.`;
        return renderGroups();
      })
      .catch((error) => ($("group-status").textContent = error.message));
  });
}

function setupAccountManagementEvents() {
  $("admin-export").addEventListener("click", () => {
    void account
      .adminExport()
      .then((data) => {
        downloadFile(
          `soartrace-owner-export-${new Date().toISOString().slice(0, 10)}.json`,
          "application/json",
          JSON.stringify(data),
        );
        $("account-status").textContent =
          "Owner export downloaded. Keep this file private.";
      })
      .catch((error) => ($("account-status").textContent = error.message));
  });
  $("admin-view-flights").addEventListener(
    "click",
    () =>
      void renderAdminFlights().catch(
        (error) => ($("account-status").textContent = error.message),
      ),
  );
  $("account-password-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void account
      .setPassword($("profile-password").value)
      .then(() => {
        $("profile-password").value = "";
        $("account-status").textContent =
          "Password saved. You can sign in from the Home Screen app.";
      })
      .catch((error) => ($("account-status").textContent = error.message));
  });
  $("account-refresh").addEventListener(
    "click",
    () =>
      void account
        .refresh()
        .then(pullCloudFlights)
        .then(syncPendingFlights)
        .then(() => notify("Flight history refreshed."))
        .catch((error) => notify(error.message)),
  );
  $("account-sign-out").addEventListener(
    "click",
    () =>
      void account
        .signOut()
        .then(() =>
          notify("Signed out. Account flights are hidden on this device."),
        )
        .catch((error) => notify(error.message)),
  );
  $("account-delete").addEventListener("click", () => {
    if (
      !confirm(
        "Permanently delete your account and cloud flights? Download backups first. This cannot be undone.",
      )
    )
      return;
    void account
      .deleteAccount()
      .then(async (owner) => {
        const all = await dbAction("readonly", (store) => store.getAll());
        for (const item of all)
          if (item.ownerId === owner) await removeFlight(item.id);
        flight = demo;
        await loadLibrary();
        notify("Account and cloud history deleted.");
      })
      .catch((error) => notify(error.message));
  });
  $("premium-request").addEventListener(
    "click",
    () =>
      void account
        .requestPremium()
        .then(() => notify("Premium request sent to the club owner."))
        .catch((error) => notify(error.message)),
  );
}

function setupMapAndReplayEvents() {
  window.addEventListener(
    "online",
    () =>
      void pullCloudFlights()
        .then(syncPendingFlights)
        .catch(() => {}),
  );
  document.querySelectorAll(".view-button").forEach((button) =>
    button.addEventListener("click", () => {
      view = button.dataset.view;
      document
        .querySelectorAll(".view-button")
        .forEach((b) => b.classList.toggle("active", b === button));
      renderMap();
    }),
  );
  $("replay-toggle").addEventListener("click", toggleReplay);
  $("replay-speed").addEventListener("click", () => {
    replaySpeed = replaySpeed === 1 ? 8 : replaySpeed === 8 ? 32 : 1;
    $("replay-speed").textContent = `${replaySpeed}×`;
  });
}

function setupPhaseReviewEvents() {
  $("add-phase").addEventListener(
    "click",
    () =>
      void (async () => {
        if (flight.demo || flight.fixes.length < 2) return;
        if (flight.ownerId && flight.ownerId !== account.state.user?.id)
          throw new Error("Only the pilot can add reviewed points.");
        const type = $("manual-phase").value;
        const labels = {
          tow_release: "Tow or cable release",
          thermal: "Thermalling",
          ridge: "Ridge lift",
          wave: "Wave lift",
          cruise: "Cruise",
          outlanding: "Outlanding",
          other: "Other point",
        };
        const mark = {
          type,
          label: labels[type],
          t: flight.fixes[0].t + replayMs,
        };
        const old = flight.manualEvents || [];
        flight.manualEvents = [...old, mark];
        try {
          if (flight.cloudSaved)
            await account.saveReview(flight.id, flight.manualEvents);
          await putFlight(flight);
          renderPhases();
          const source = map?.getSource("phase-points");
          if (source)
            source.setData({
              type: "FeatureCollection",
              features: phaseAnalysis
                .analyze(flight.fixes, flight.calibration, flight.manualEvents)
                .map((event) => ({
                  type: "Feature",
                  geometry: {
                    type: "Point",
                    coordinates: [event.lon, event.lat],
                  },
                  properties: {
                    label: event.label,
                    t: event.t,
                    reviewed: event.confidence === "pilot marked",
                  },
                })),
            });
          notify("Pilot-reviewed point saved.");
        } catch (error) {
          flight.manualEvents = old;
          notify(error.message);
        }
      })().catch((error) => notify(error.message)),
  );
}

function setupRecordingEvents() {
  $("replay-position").addEventListener("input", (event) => {
    stopReplay();
    replayMs = Number(event.target.value) * 1000;
    updateReplay();
  });
  $("record-start").addEventListener(
    "click",
    () =>
      void startRecording().catch((error) =>
        notify(`Could not start recording: ${error.message}`),
      ),
  );
  $("record-pause").addEventListener("click", pauseOrResume);
  $("record-stop").addEventListener(
    "click",
    () =>
      void stopRecording().catch((error) =>
        notify(`Could not stop: ${error.message}`),
      ),
  );
  $("record-save").addEventListener(
    "click",
    () =>
      void saveRecording().catch((error) =>
        notify(`Could not save: ${error.message}`),
      ),
  );
  $("record-download").addEventListener("click", () => chooseExport(flight));
  $("record-background-guide").addEventListener("click", () => {
    if (flight.state === "recording") {
      notify(
        "Stop the web recording before switching to the background recorder.",
      );
      return;
    }
    selectTab("library");
    $("background-recording-guide").scrollIntoView({
      block: "center",
      behavior: "smooth",
    });
  });
  $("gpx-import-button").addEventListener("click", () => $("gpx-file").click());
  $("gpx-file").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    void importGpx(file).catch((error) => {
      $("gpx-import-status").textContent = error.message;
      notify(error.message);
    });
  });
}

function setupSettingsEvents() {
  $("google-key-save").addEventListener("click", () => {
    const key = $("google-key").value.trim();
    if (key.length < 20) {
      notify("Paste a valid demo key first.");
      return;
    }
    localStorage.setItem(GOOGLE_KEY_NAME, key);
    $("google-key").value = "";
    notify("Key saved on this iPhone. Choose Satellite or Google 3D.");
    if (view === "satellite" || view === "google3d") renderMap();
  });
  $("refresh-web-app").addEventListener("click", () => {
    if (flight.state === "recording") {
      notify("Stop recording before reloading the app.");
      return;
    }
    if (!navigator.onLine) {
      notify("Connect to the internet to check for an update.");
      return;
    }
    void Promise.resolve(navigator.serviceWorker?.getRegistration?.())
      .then((registration) => registration?.update())
      .finally(() => window.location.reload());
  });
  $("google-key-clear").addEventListener("click", () => {
    localStorage.removeItem(GOOGLE_KEY_NAME);
    $("google-key").value = "";
    notify("Google key removed from this iPhone.");
    if (view === "satellite" || view === "google3d") renderMap();
  });
}

function setupBackgroundAndGestureEvents() {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && flight.state === "recording")
      pauseWebRecording(
        "The web recorder paused when the app left the screen. Resume while it stays open.",
      );
  });
  let drag = null;
  const svg = $("track3d");
  svg.addEventListener("pointerdown", (event) => {
    drag = {
      x: event.clientX,
      y: event.clientY,
      yaw: mapOrbit.yaw,
      tilt: mapOrbit.tilt,
    };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag) return;
    mapOrbit.yaw = drag.yaw + (event.clientX - drag.x) * 0.008;
    mapOrbit.tilt = Math.max(
      0.2,
      Math.min(1.4, drag.tilt + (event.clientY - drag.y) * 0.006),
    );
    const position = flight.fixes.length
      ? sampleAt(flight.fixes, flight.fixes[0].t + replayMs)
      : { fix: null, gap: false };
    renderTrack3d(position.fix, position.gap);
  });
  svg.addEventListener("pointerup", () => (drag = null));
  svg.addEventListener("pointercancel", () => (drag = null));
}

/** Register each screen's controls before loading user data. */
function setupEvents() {
  setupAccountEntryEvents();
  setupGroupEvents();
  setupAccountManagementEvents();
  setupMapAndReplayEvents();
  setupPhaseReviewEvents();
  setupRecordingEvents();
  setupSettingsEvents();
  setupBackgroundAndGestureEvents();
}

async function init() {
  setupEvents();
  renderFlight();
  try {
    await loadLibrary();
  } catch (error) {
    notify("Local flight storage is unavailable in this browser.");
  }
  try {
    await account.init(
      () =>
        void onAccountChanged().catch((error) =>
          notify(`Account history unavailable: ${error.message}`),
        ),
    );
  } catch (error) {
    $("account-status").textContent =
      `Account connection unavailable: ${error.message}`;
  }
  if ("serviceWorker" in navigator && window.isSecureContext)
    navigator.serviceWorker.register("./sw.js").catch(() => {});
}
void init();

"use strict";

function downloadFile(name, type, body) {
  const blob = new Blob([body], { type }),
    url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function safeName(name) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "flight"
  );
}
function xmlEscape(value) {
  return String(value).replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
}
function gpxFor(item) {
  let segments = "",
    open = false;
  item.fixes.forEach((p, i) => {
    if (i === 0 || p.segmentStart || p.t - item.fixes[i - 1].t > MAX_GAP_MS) {
      if (open) segments += "</trkseg>";
      segments += "<trkseg>";
      open = true;
    }
    segments += `<trkpt lat="${p.lat}" lon="${p.lon}">${p.alt === null ? "" : `<ele>${p.alt}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`;
  });
  if (open) segments += "</trkseg>";
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Soartrace Web Preview" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>${item.calibration?.confirmed ? "Estimated MSL altitude calibrated to pilot-entered field elevation" : item.source === "gpx" ? "Imported GPX altitude" : "Device altitude"}; not terrain clearance. ${item.demo ? "SIMULATED FLIGHT." : ""}</desc></metadata><trk><name>${xmlEscape(item.name)}</name>${segments}</trk></gpx>`;
}
function csvFor(item) {
  return [
    "time_utc,latitude,longitude,altitude_m,raw_device_altitude_m,field_elevation_msl_m,horizontal_accuracy_m,vertical_accuracy_m,ground_speed_m_s,segment_start",
    ...item.fixes.map((p) =>
      [
        new Date(p.t).toISOString(),
        p.lat,
        p.lon,
        p.alt ?? "",
        p.rawAlt ?? "",
        item.calibration?.fieldElevationM ?? "",
        p.accuracy ?? "",
        p.altitudeAccuracy ?? "",
        p.groundSpeed ?? "",
        p.segmentStart ? 1 : 0,
      ].join(","),
    ),
  ].join("\n");
}
function exportFlight(item, format) {
  const name = safeName(item.name);
  if (format === "gpx")
    downloadFile(`${name}.gpx`, "application/gpx+xml", gpxFor(item));
  if (format === "csv") downloadFile(`${name}.csv`, "text/csv", csvFor(item));
  if (format === "json")
    downloadFile(
      `${name}.json`,
      "application/json",
      JSON.stringify(
        {
          schema: "soartrace/1",
          id: item.id,
          name: item.name,
          createdAt: item.createdAt,
          demo: item.demo,
          launchType: item.launchType || null,
          calibration: item.calibration || null,
          altitudeReference: item.calibration?.confirmed
            ? "pilot-field-msl-calibrated"
            : item.source === "gpx"
              ? "imported-gpx"
              : "device-reported",
          manualEvents: item.manualEvents || [],
          phaseEvents: phaseAnalysis.analyze(
            item.fixes,
            item.calibration,
            item.manualEvents || [],
          ),
          fixes: item.fixes,
        },
        null,
        2,
      ),
    );
  notify("Download started. Check Files or Safari Downloads on your iPhone.");
}
function chooseExport(item) {
  const backdrop = document.createElement("div");
  backdrop.className = "dialog-backdrop";
  const panel = document.createElement("div");
  panel.className = "dialog";
  const heading = document.createElement("h2");
  heading.textContent = "Download flight";
  panel.append(heading);
  for (const format of ["gpx", "json", "csv"]) {
    const button = document.createElement("button");
    button.textContent = format.toUpperCase();
    button.addEventListener("click", () => {
      backdrop.remove();
      exportFlight(item, format);
    });
    panel.append(button);
  }
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => backdrop.remove());
  panel.append(cancel);
  backdrop.append(panel);
  document.body.append(backdrop);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) backdrop.remove();
  });
}

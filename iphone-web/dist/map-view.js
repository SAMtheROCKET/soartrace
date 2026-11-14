"use strict";

function clearMap() {
  mapGeneration++;
  if (map) {
    map.remove();
    map = null;
  }
  mapMarker = null;
  googleMarker = null;
  googleMap = null;
  $("map").replaceChildren();
  $("map").style.display = "block";
  $("track3d").classList.remove("active");
  $("map-overlay").classList.remove("show");
}
function showMapMessage(message) {
  $("map-overlay").textContent = message;
  $("map-overlay").classList.add("show");
}
function renderMap() {
  clearMap();
  const generation = mapGeneration,
    route = routeData(flight.fixes);
  $("map-badge").textContent = VIEW_NAMES[view];
  $("map-credit").textContent =
    view === "terrain"
      ? "© Mapterhorn | OpenFreeMap © OpenMapTiles · OpenStreetMap"
      : view === "streets"
        ? "© OpenFreeMap © OpenMapTiles · OpenStreetMap"
        : view === "nasa"
          ? "NASA GIBS · NASA Earth Observatory (Blue Marble, 2004)"
          : view === "track3d"
            ? ""
            : "© Google";
  $("map-note").textContent =
    view === "track3d"
      ? "Drag to orbit the route. This grid is a reference plane, not terrain."
      : view === "nasa"
        ? "Keyless NASA imagery shows a broad 2004 satellite mosaic. It has limited detail and needs internet."
        : "Map line shows the ground route; device altitude is shown below. Map tiles need internet.";
  if (view === "track3d") {
    $("map").style.display = "none";
    $("track3d").classList.add("active");
    renderTrack3d();
    return;
  }
  if (view === "satellite" || view === "google3d") {
    void renderGoogle(route, generation);
    return;
  }
  if (!window.maplibregl) {
    showMapMessage(
      "Map renderer is unavailable. Check your connection or choose 3D track.",
    );
    return;
  }
  const terrain = view === "terrain",
    nasa = view === "nasa";
  const nasaStyle = {
    version: 8,
    sources: {
      nasa: {
        type: "raster",
        tiles: [
          "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg",
        ],
        tileSize: 256,
        maxzoom: 8,
      },
    },
    layers: [{ id: "nasa", type: "raster", source: "nasa" }],
  };
  showMapMessage("Loading map tiles…");
  try {
    map = new maplibregl.Map({
      container: "map",
      style: nasa
        ? nasaStyle
        : `https://tiles.openfreemap.org/styles/${terrain ? "liberty" : "bright"}`,
      center: route.center,
      zoom: nasa ? 8 : 12,
      pitch: terrain ? 60 : 0,
      bearing: terrain ? -28 : 0,
      attributionControl: false,
      antialias: true,
    });
    map.on("load", () => {
      if (generation !== mapGeneration || !map) return;
      try {
        if (terrain) {
          map.addSource("terrain", {
            type: "raster-dem",
            url: "https://tiles.mapterhorn.com/tilejson.json",
            encoding: "terrarium",
          });
          map.setTerrain({ source: "terrain", exaggeration: 1 });
        }
        map.addSource("route", {
          type: "geojson",
          data: {
            type: "Feature",
            geometry: { type: "MultiLineString", coordinates: route.lines },
            properties: {},
          },
        });
        map.addLayer({
          id: "route-halo",
          type: "line",
          source: "route",
          paint: {
            "line-color": "#07383b",
            "line-width": 8,
            "line-opacity": 0.8,
          },
        });
        map.addLayer({
          id: "route-line",
          type: "line",
          source: "route",
          paint: { "line-color": "#49e6be", "line-width": 4 },
        });
        map.addSource("cursor", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "cursor-dot",
          type: "circle",
          source: "cursor",
          paint: {
            "circle-radius": 7,
            "circle-color": "#e8fff7",
            "circle-stroke-color": "#083b3d",
            "circle-stroke-width": 3,
          },
        });
        if (!flight.demo) {
          const events = phaseAnalysis.analyze(
            flight.fixes,
            flight.calibration,
            flight.manualEvents || [],
          );
          map.addSource("phase-points", {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: events.map((event) => ({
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
            },
          });
          map.addLayer({
            id: "phase-dots",
            type: "circle",
            source: "phase-points",
            paint: {
              "circle-radius": 6,
              "circle-color": [
                "case",
                ["get", "reviewed"],
                "#f1bb76",
                "#9ae9cb",
              ],
              "circle-stroke-color": "#082a31",
              "circle-stroke-width": 2,
            },
          });
          map.on("click", "phase-dots", (event) => {
            const point = event.features?.[0]?.properties;
            if (!point) return;
            replayMs = Number(point.t) - flight.fixes[0].t;
            updateReplay();
            notify(point.label);
          });
          map.on(
            "mouseenter",
            "phase-dots",
            () => (map.getCanvas().style.cursor = "pointer"),
          );
          map.on(
            "mouseleave",
            "phase-dots",
            () => (map.getCanvas().style.cursor = ""),
          );
        }
        if (
          route.bounds &&
          Math.abs(route.bounds[1][0] - route.bounds[0][0]) +
            Math.abs(route.bounds[1][1] - route.bounds[0][1]) >
            0.0001
        )
          map.fitBounds(route.bounds, {
            padding: 40,
            duration: 0,
            maxZoom: nasa ? 10 : 15,
            pitch: terrain ? 60 : 0,
            bearing: terrain ? -28 : 0,
          });
        $("map-overlay").classList.remove("show");
        updateReplay();
      } catch (error) {
        showMapMessage(`Map layers could not load: ${error.message}`);
      }
    });
    setTimeout(() => {
      if (
        generation === mapGeneration &&
        $("map-overlay").classList.contains("show")
      )
        showMapMessage(
          "Map tiles did not load. Check your connection or choose 3D track.",
        );
    }, 25000);
  } catch (error) {
    showMapMessage(`Map could not start: ${error.message}`);
  }
}
async function renderGoogle(route, generation) {
  const key = localStorage.getItem(GOOGLE_KEY_NAME);
  if (!key) {
    showMapMessage("Add your Google Maps demo key in About to use this view.");
    return;
  }
  showMapMessage("Loading Google map…");
  try {
    if (!window.google?.maps?.importLibrary) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&libraries=maps3d`;
        script.async = true;
        script.onload = resolve;
        script.onerror = () =>
          reject(new Error("Google Maps script did not load"));
        document.head.append(script);
      });
    }
    if (generation !== mapGeneration) return;
    const { Map3DElement, Polyline3DElement, Marker3DElement } =
      await google.maps.importLibrary("maps3d");
    if (generation !== mapGeneration) return;
    const span = route.bounds
      ? Math.max(
          (route.bounds[1][1] - route.bounds[0][1]) * 111000,
          (route.bounds[1][0] - route.bounds[0][0]) * 90000,
        )
      : 3000;
    googleMap = new Map3DElement({
      center: { lat: route.center[1], lng: route.center[0], altitude: 0 },
      range: Math.max(1800, Math.min(100000, span * 2.3)),
      tilt: view === "google3d" ? 72 : 0,
      heading: view === "google3d" ? -28 : 0,
      mode: view === "google3d" ? "HYBRID" : "SATELLITE",
    });
    $("map").append(googleMap);
    for (const line of route.lines) {
      const path = line.map(([lon, lat]) => {
        const fix = flight.fixes.find(
          (f) =>
            Math.abs(f.lon - lon) < 0.000001 &&
            Math.abs(f.lat - lat) < 0.000001,
        );
        return { lat, lng: lon, altitude: fix?.alt ?? 0 };
      });
      googleMap.append(
        new Polyline3DElement({
          path,
          altitudeMode: "ABSOLUTE",
          strokeColor: "#32efc3",
          outerColor: "#073c3c",
          strokeWidth: 5,
          outerWidth: 0.5,
        }),
      );
    }
    googleMarker = new Marker3DElement({
      position: { lat: route.center[1], lng: route.center[0], altitude: 0 },
    });
    googleMap.append(googleMarker);
    $("map-overlay").classList.remove("show");
    updateReplay();
  } catch (error) {
    if (generation === mapGeneration)
      showMapMessage(
        "Google map could not load. Check the demo key and internet connection.",
      );
  }
}
function updateMapCursor(fix, gap) {
  if (view === "track3d") {
    renderTrack3d(fix, gap);
    return;
  }
  if (map?.getSource("cursor"))
    map
      .getSource("cursor")
      .setData({
        type: "FeatureCollection",
        features:
          fix && !gap
            ? [
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: [fix.lon, fix.lat] },
                  properties: {},
                },
              ]
            : [],
      });
  if (googleMarker && fix && !gap)
    googleMarker.position = {
      lat: fix.lat,
      lng: fix.lon,
      altitude: fix.alt ?? 0,
    };
}

function renderTrack3d(cursor = null, gap = false) {
  const fixes = flight.fixes,
    origin = fixes[0] ?? { lat: 36.25, lon: 139.68, alt: 0 };
  const point = (f) => ({
    x:
      ((6371008.8 * (((f.lon - origin.lon + 540) % 360) - 180) * Math.PI) /
        180) *
      Math.cos((origin.lat * Math.PI) / 180),
    y: (6371008.8 * (f.lat - origin.lat) * Math.PI) / 180,
    z: f.alt,
    fix: f,
  });
  const all = fixes.map(point);
  let minX = 0,
    maxX = 0,
    minY = 0,
    maxY = 0,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of all) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    if (p.z !== null) {
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
  }
  if (!Number.isFinite(minZ)) {
    minZ = 0;
    maxZ = 0;
  }
  const extent = Math.max(150, maxX - minX, maxY - minY, maxZ - minZ),
    cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const project = (x, y, z) => {
    x -= cx;
    y -= cy;
    z -= minZ;
    const rx = x * Math.cos(mapOrbit.yaw) - y * Math.sin(mapOrbit.yaw),
      ry = x * Math.sin(mapOrbit.yaw) + y * Math.cos(mapOrbit.yaw);
    const vertical = ry * Math.sin(mapOrbit.tilt) + z * Math.cos(mapOrbit.tilt),
      depth = ry * Math.cos(mapOrbit.tilt) - z * Math.sin(mapOrbit.tilt);
    const scale = (260 * mapOrbit.zoom) / extent / (1 + depth / (extent * 4));
    return { x: 300 + rx * scale, y: 220 - vertical * scale };
  };
  let grid = "";
  const half = extent * 0.6;
  for (let i = -2; i <= 2; i++) {
    const offset = (i * half) / 2;
    for (const axis of [0, 1]) {
      const a = project(
          cx + (axis ? offset : -half),
          cy + (axis ? -half : offset),
          minZ,
        ),
        b = project(
          cx + (axis ? offset : half),
          cy + (axis ? half : offset),
          minZ,
        );
      grid += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#26424c" stroke-width="1"/>`;
    }
  }
  const stride = Math.max(1, Math.ceil(all.length / 900));
  let path = "",
    missing = "",
    known = false,
    breakNext = true;
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (
      p.fix.segmentStart ||
      p.z === null ||
      (i > 0 && p.fix.t - all[i - 1].fix.t > MAX_GAP_MS)
    )
      breakNext = true;
    if (i % stride !== 0 && i !== all.length - 1) continue;
    const v = project(p.x, p.y, p.z ?? minZ);
    if (p.z === null) {
      missing += `M${v.x - 3},${v.y}h6M${v.x},${v.y - 3}v6`;
      known = false;
      continue;
    }
    path += `${!known || breakNext ? "M" : "L"}${v.x.toFixed(1)},${v.y.toFixed(1)} `;
    known = true;
    breakNext = false;
  }
  const marker = cursor && !gap ? point(cursor) : null,
    m = marker ? project(marker.x, marker.y, marker.z ?? minZ) : null;
  $("track3d").innerHTML =
    `${grid}<path d="${path}" fill="none" stroke="#7be0c0" stroke-width="3" stroke-linejoin="round"/><path d="${missing}" fill="none" stroke="#f0ba72" stroke-width="2"/>${m ? `<circle cx="${m.x}" cy="${m.y}" r="12" fill="#7be0c0" opacity=".18"/><circle cx="${m.x}" cy="${m.y}" r="5" fill="${cursor.alt === null ? "#f0ba72" : "#ecfff8"}" stroke="#081d27" stroke-width="2"/>` : ""}<text x="18" y="340" fill="#a3c6ce" font-size="14" font-family="sans-serif">Drag to orbit · device altitude</text>`;
}

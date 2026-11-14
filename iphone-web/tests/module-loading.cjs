"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const WEB_DIRECTORY = path.resolve(__dirname, "..", "dist");
const HTML = fs.readFileSync(path.join(WEB_DIRECTORY, "index.html"), "utf8");
const SERVICE_WORKER = fs.readFileSync(
  path.join(WEB_DIRECTORY, "sw.js"),
  "utf8",
);
const REQUIRED_MODULES = [
  "flight-math.js",
  "flight-store.js",
  "map-view.js",
  "track3d-view.js",
  "recording.js",
  "flight-export.js",
  "account-views.js",
  "app.js",
];

/** Verify every extracted module loads before the app entry point. */
function checkModuleManifest() {
  const sourcePaths = [...HTML.matchAll(/<script src="\.\/([^"]+)" defer>/g)]
    .map((match) => match[1]);
  const entryIndex = sourcePaths.indexOf("app.js");
  assert.equal(entryIndex, sourcePaths.length - 1);
  for (const moduleName of REQUIRED_MODULES) {
    assert.ok(sourcePaths.includes(moduleName), moduleName);
    assert.ok(SERVICE_WORKER.includes(`"./${moduleName}"`), moduleName);
    assert.ok(fs.existsSync(path.join(WEB_DIRECTORY, moduleName)), moduleName);
  }
}

/** Evaluate deferred scripts together without starting the browser app. */
function checkControllerBindings() {
  const context = vm.createContext({ window: {} });
  for (const moduleName of REQUIRED_MODULES) {
    const modulePath = path.join(WEB_DIRECTORY, moduleName);
    let source = fs.readFileSync(modulePath, "utf8");
    if (moduleName === "app.js") {
      source = source.replace(/void init\(\);\s*$/, "");
    }
    vm.runInContext(source, context, { filename: moduleName });
  }
  for (const functionName of [
    "renderMap",
    "startRecording",
    "exportFlight",
    "renderAccount",
    "setupEvents",
  ]) {
    assert.equal(vm.runInContext(`typeof ${functionName}`, context), "function");
  }
}

checkModuleManifest();
checkControllerBindings();
console.log("Web module loading checks passed");

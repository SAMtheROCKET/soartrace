import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import {
  activeId,
  appendLocations,
  createRecording,
  readFlight,
  setRecordingState,
} from "./db";
import type { Fix } from "../core/types";
export const RECORD_TASK = "soartrace-record-location-v1";
function fixFromLocation(p: Location.LocationObject): Fix {
  return {
    t: p.timestamp,
    lat: p.coords.latitude,
    lon: p.coords.longitude,
    alt: p.coords.altitude,
    accuracy: p.coords.accuracy,
    altitudeAccuracy: p.coords.altitudeAccuracy,
    groundSpeed: p.coords.speed,
  };
}
// Imported before React mounts, so headless OS-delivered location batches can be persisted.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
  RECORD_TASK,
  async ({ data, error }) => {
    try {
      if (error) {
        await setRecordingState("paused", error.message);
        await Location.stopLocationUpdatesAsync(RECORD_TASK);
        return;
      }
      if (data?.locations) {
        const limit = await appendLocations(
          data.locations
            .sort((a, b) => a.timestamp - b.timestamp)
            .map(fixFromLocation),
        );
        if (limit) await Location.stopLocationUpdatesAsync(RECORD_TASK);
      }
    } catch (e) {
      console.warn(
        "Location batch could not be stored",
        e instanceof Error ? e.message : "Storage error",
      );
      try {
        await setRecordingState(
          "paused",
          "Storage or recording error. Review your draft before resuming.",
        );
        await Location.stopLocationUpdatesAsync(RECORD_TASK);
      } catch {
        /* Recover on next foreground launch if the OS or database is unavailable. */
      }
    }
  },
);
async function permissions() {
  if (!(await Location.hasServicesEnabledAsync()))
    throw new Error("Turn on Location Services in your phone settings.");
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== "granted")
    throw new Error(
      "Location permission is needed to record. You can still replay the sample.",
    );
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== "granted")
    throw new Error(
      "Allow background location in Settings to record with the screen locked.",
    );
}
async function startTask() {
  await Location.startLocationUpdatesAsync(RECORD_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    distanceInterval: 1,
    timeInterval: 1000,
    deferredUpdatesInterval: 0,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.OtherNavigation,
    foregroundService: {
      notificationTitle: "Soartrace is recording",
      notificationBody:
        "Your flight is being saved on this phone. Open Soartrace to pause or stop.",
      killServiceOnDestroy: false,
    },
  });
}
export async function startRecording(replace = false) {
  await permissions();
  const id = await createRecording(replace);
  try {
    await startTask();
  } catch (e) {
    await setRecordingState("paused", "Background recording could not start.");
    throw e;
  }
  return id;
}
export async function pauseRecording() {
  await setRecordingState("paused");
  if (await Location.hasStartedLocationUpdatesAsync(RECORD_TASK))
    await Location.stopLocationUpdatesAsync(RECORD_TASK);
}
export async function resumeRecording() {
  if (!(await activeId()))
    throw new Error("There is no active draft to resume.");
  await permissions();
  await setRecordingState("recording");
  try {
    await startTask();
  } catch (e) {
    await setRecordingState(
      "paused",
      "Could not resume. Check location permissions.",
    );
    throw e;
  }
}
export async function stopRecording() {
  await setRecordingState("ready");
  if (await Location.hasStartedLocationUpdatesAsync(RECORD_TASK))
    await Location.stopLocationUpdatesAsync(RECORD_TASK);
}
export async function recoverRecording() {
  const id = await activeId();
  if (!id) return null;
  const f = await readFlight(id);
  if (
    f?.state === "recording" &&
    !(await Location.hasStartedLocationUpdatesAsync(RECORD_TASK))
  )
    await setRecordingState(
      "paused",
      "Recording was interrupted. Resume to start a new segment.",
    );
  return readFlight(id);
}

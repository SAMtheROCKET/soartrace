export type Fix = {
  t: number;
  lat: number;
  lon: number;
  alt: number | null;
  accuracy: number | null;
  altitudeAccuracy: number | null;
  groundSpeed: number | null;
  segmentStart?: boolean;
};
export type FlightState = "recording" | "paused" | "ready";
export type Flight = {
  id: string;
  name: string;
  createdAt: number;
  state: FlightState;
  ownerId: string | null;
  saved: boolean;
  pendingSync: boolean;
  cloudSaved: boolean;
  demo: boolean;
  error: string | null;
  fixes: Fix[];
};
export type LibraryStatus = {
  count: number;
  freeLimit: number;
  proLimit: number;
  proUntil: number | null;
  checkedAt: number;
};
export type FlightFile = {
  schema: "soartrace/1";
  id: string;
  name: string;
  createdAt: number;
  demo: boolean;
  altitudeReference: "device-reported";
  fixes: Fix[];
};

export type FlightSummary = Omit<Flight, "fixes"> & {
  fixCount: number;
  durationSeconds: number;
};

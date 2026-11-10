import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Slider from "@react-native-community/slider";
import type { User } from "@supabase/supabase-js";
import type { PurchasesPackage } from "react-native-purchases";
import Replay3D from "./src/components/Replay3D";
import TerrainMap, { type TileView } from "./src/components/TerrainMap";
import GoogleMap, { type GoogleView } from "./src/components/GoogleMap";
import { demoFlight } from "./src/core/demo";
import { sampleAt, stats, timeLabel } from "./src/core/flight";
import { activePro, DEFAULT_FREE_LIMIT } from "./src/core/policy";
import type { Flight, FlightSummary, LibraryStatus } from "./src/core/types";
import {
  backendReady,
  supabase,
  sendCode,
  verifyCode,
  completeEmailLink,
} from "./src/services/auth";
import {
  billingReady,
  offerings,
  purchase,
  restore,
  manageSubscription,
  billingSignOut,
} from "./src/services/billing";
import {
  cachedStatus,
  draft,
  library,
  purgeAccount,
  readFlight,
  removeFlight,
} from "./src/services/db";
import {
  pauseRecording,
  recoverRecording,
  resumeRecording,
  startRecording,
  stopRecording,
} from "./src/services/recorder";
import {
  deleteAccount,
  deleteSavedFlight,
  pullLibrary,
  refreshStatus,
  saveToLibrary,
  syncPending,
} from "./src/services/cloud";
import { exportFlight, cleanupExports } from "./src/services/export";

const theme = {
  bg: "#081D27",
  panel: "#112D38",
  line: "#284550",
  text: "#F1F6F4",
  muted: "#9BB6C0",
  green: "#96E9CA",
  orange: "#EDBE7E",
};
function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  danger = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        secondary && s.secondary,
        danger && { backgroundColor: "#512C32" },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text
        style={[s.buttonText, (secondary || danger) && { color: theme.text }]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
function Tag({ children }: { children: React.ReactNode }) {
  return <Text style={s.tag}>{children}</Text>;
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.metric}>
      <Text style={s.metricValue}>{value}</Text>
      <Text style={s.caption}>{label}</Text>
    </View>
  );
}
function message(e: unknown) {
  return e instanceof Error
    ? e.message
    : typeof e === "object" && e && "message" in e
      ? String(e.message)
      : "Something went wrong. Please try again.";
}
const privacy = process.env.EXPO_PUBLIC_PRIVACY_URL;
const terms = process.env.EXPO_PUBLIC_TERMS_URL;

function Soartrace() {
  const [tab, setTab] = useState<"flight" | "library" | "account">("flight");
  const [flight, setFlight] = useState<Flight>(demoFlight),
    [flights, setFlights] = useState<FlightSummary[]>([]);
  const [user, setUser] = useState<User | null>(null),
    [status, setStatus] = useState<LibraryStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null),
    [booted, setBooted] = useState(false);
  const [authOpen, setAuthOpen] = useState(false),
    [payOpen, setPayOpen] = useState(false),
    [products, setProducts] = useState<PurchasesPackage[]>([]);
  const [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [sent, setSent] = useState(false);
  const [playing, setPlaying] = useState(false),
    [position, setPosition] = useState(0),
    [speed, setSpeed] = useState(8);
  const [tileView, setTileView] = useState<TileView | GoogleView | "track">(
    "terrain",
  );
  const [notice, setNotice] = useState("");
  const uid = user?.id ?? null;
  const currentUid = useRef(uid);
  currentUid.current = uid;
  const actionRunning = useRef(false);
  const summary = stats(flight.fixes),
    duration = summary.seconds * 1000;
  const inProgress = flight.state !== "ready",
    live = flight.state === "recording";
  const at = sampleAt(
    flight.fixes,
    (flight.fixes[0]?.t ?? 0) + (inProgress ? duration : position),
  );
  const pro = activePro(status);
  async function localRefresh(owner = uid) {
    if (owner) {
      const rows = await library(owner),
        cached = await cachedStatus(owner);
      if (currentUid.current === owner) {
        setFlights(rows);
        setStatus(cached);
      }
    } else {
      setFlights([]);
      setStatus(null);
    }
  }
  async function run(label: string, action: () => Promise<void>) {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(label);
    try {
      await action();
    } catch (e) {
      if (!(
        e &&
        typeof e === "object" &&
        "userCancelled" in e &&
        e.userCancelled
      ))
        Alert.alert("Soartrace", message(e));
    } finally {
      actionRunning.current = false;
      setBusy(null);
    }
  }
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        await cleanupExports();
        const recovered = (await recoverRecording()) ?? (await draft());
        if (mounted && recovered) setFlight(recovered);
        if (supabase) {
          const { data } = await supabase.auth.getSession();
          if (mounted)
            setUser((current) => current ?? data.session?.user ?? null);
        }
      } catch (e) {
        Alert.alert("Startup issue", message(e));
      } finally {
        if (mounted) setBooted(true);
      }
    })();
    const listener = supabase?.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUser(session?.user ?? null);
    });
    return () => {
      mounted = false;
      listener?.data.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    let mounted = true;
    const handled = new Set<string>();
    const receive = (url: string) => {
      if (handled.has(url)) return;
      handled.add(url);
      void completeEmailLink(url)
        .then((signedIn) => {
          if (!mounted || !signedIn) return;
          setUser(signedIn);
          setAuthOpen(false);
          setSent(false);
          setNotice(
            "You’re signed in. Save a flight to add it to your library.",
          );
        })
        .catch((error: unknown) => {
          if (mounted)
            Alert.alert(
              "Soartrace",
              error instanceof Error
                ? error.message
                : "The sign-in link did not work. Request a new email.",
            );
        });
    };
    void Linking.getInitialURL()
      .then((url) => {
        if (url) receive(url);
      })
      .catch(() => {});
    const subscription = Linking.addEventListener("url", ({ url }) =>
      receive(url),
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    void localRefresh();
    if (uid)
      void refreshStatus(uid)
        .then((s) => {
          if (currentUid.current === uid) setStatus(s);
        })
        .catch(() => {});
    if (flight.ownerId && flight.ownerId !== uid) {
      setFlight(demoFlight());
      setPlaying(false);
    }
  }, [uid]);
  useEffect(() => {
    setPosition(0);
    setPlaying(false);
  }, [flight.id]);
  useEffect(() => {
    if (!uid) return;
    const sync = () => {
      if (AppState.currentState === "active" && !actionRunning.current)
        void syncPending(uid)
          .then(() => localRefresh(uid))
          .catch(() => {});
    };
    const timer = setInterval(sync, 30000);
    sync();
    return () => clearInterval(timer);
  }, [uid]);
  useEffect(() => {
    if (!inProgress || flight.demo) return;
    const timer = setInterval(() => {
      void readFlight(flight.id)
        .then((f) => {
          if (f) setFlight(f);
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [flight.id, inProgress]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void recoverRecording()
          .then((f) => {
            if (f) setFlight(f);
          })
          .catch(() => {});
        if (uid)
          void syncPending(uid)
            .then(() => localRefresh(uid))
            .catch(() => {});
      }
    });
    return () => listener.remove();
  }, [uid]);
  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now(),
        delta = (now - last) * speed;
      last = now;
      setPosition((p) => {
        const next = Math.min(duration, p + delta);
        if (next >= duration) setPlaying(false);
        return next;
      });
    }, 80);
    return () => clearInterval(timer);
  }, [playing, speed, duration]);
  async function refreshSelected() {
    const f = await readFlight(flight.id);
    if (f) setFlight(f);
    await localRefresh();
  }
  function requestAccount() {
    setAuthOpen(true);
    setSent(false);
    setCode("");
  }
  function record() {
    void run("Preparing recorder", async () => {
      const old = await draft();
      if (old?.state === "recording") {
        setFlight(old);
        setTab("flight");
        return;
      }
      const go = (replace: boolean) =>
        void run("Starting recording", async () => {
          const id = await startRecording(replace);
          const f = await readFlight(id);
          if (f) setFlight(f);
          setTab("flight");
          setNotice(
            "Recording on this phone. You can lock the screen. Avoid force-quitting the app.",
          );
        });
      const permissionMessage =
        "Your position and altitude are stored on this phone while recording, including with the screen locked. Choose Allow While Using, then allow background location when prompted. Start before flight and stop after landing.";
      if (old) {
        Alert.alert(
          "Keep your existing draft?",
          uid
            ? "You have one recoverable draft. Save it before replacing it."
            : "You have one recoverable guest draft. Register and save it before replacing it.",
          [
            {
              text: "Replay draft",
              onPress: () => {
                setFlight(old);
                setTab("flight");
              },
            },
            {
              text: "Replace draft",
              style: "destructive",
              onPress: () =>
                Alert.alert("Record a flight", permissionMessage, [
                  { text: "Cancel", style: "cancel" },
                  { text: "Continue", onPress: () => go(true) },
                ]),
            },
            { text: "Cancel", style: "cancel" },
          ],
        );
      } else
        Alert.alert("Record a flight", permissionMessage, [
          { text: "Cancel", style: "cancel" },
          { text: "Continue", onPress: () => go(false) },
        ]);
    });
  }
  async function save() {
    if (!uid) {
      requestAccount();
      return;
    }
    Alert.alert(
      "Save to your private library?",
      "Your route, timestamps and GPS accuracy will sync to your account. Offline saves remain on this phone and show Pending until the server accepts them.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Save flight",
          onPress: () =>
            void run("Saving flight", async () => {
              await saveToLibrary(flight.id, uid);
              await refreshSelected();
              setNotice(
                "Saved on this phone. Check the sync status before removing the app.",
              );
            }),
        },
      ],
    );
  }
  function exportMenu() {
    if (!uid) {
      requestAccount();
      return;
    }
    Alert.alert("Download your flight", "Choose a file format.", [
      ...(["gpx", "json", "csv"] as const).map((format) => ({
        text: format.toUpperCase(),
        onPress: () =>
          void run("Preparing export", () => exportFlight(flight, uid, format)),
      })),
      { text: "Cancel", style: "cancel" },
    ]);
  }
  function openPaywall() {
    if (!uid) {
      requestAccount();
      return;
    }
    void run("Loading subscription", async () => {
      const items = await offerings(uid);
      setProducts(items);
      setPayOpen(true);
    });
  }
  function openURL(url: string | undefined) {
    if (url) void Linking.openURL(url);
    else
      Alert.alert(
        "Owner setup needed",
        "Add your public policy URL in the project configuration before release.",
      );
  }
  function removeSaved(f: FlightSummary) {
    if (!uid) return;
    Alert.alert(
      "Delete this flight?",
      "This removes the flight from your account and this phone. Previously exported copies are not affected.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void run("Deleting flight", async () => {
              await deleteSavedFlight(f.id, uid);
              if (flight.id === f.id) setFlight(demoFlight());
              await localRefresh();
            }),
        },
      ],
    );
  }
  function signOut() {
    if (!uid) return;
    if (flights.some((f) => f.pendingSync)) {
      Alert.alert(
        "Sync your pending flights first",
        "Signing out removes account files from this phone. Sync or export pending flights before signing out.",
      );
      return;
    }
    Alert.alert(
      "Sign out?",
      "Synced flights stay in your cloud account. Their downloaded copies will be removed from this phone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          onPress: () =>
            void run("Signing out", async () => {
              await billingSignOut();
              await purgeAccount(uid);
              await cleanupExports(true);
              await supabase?.auth.signOut({ scope: "local" });
              setUser(null);
              setFlight((await draft()) ?? demoFlight());
            }),
        },
      ],
    );
  }
  function eraseAccount() {
    if (!uid) return;
    Alert.alert(
      "Permanently delete your account?",
      "Your account and cloud flights will be deleted. This does not cancel a store subscription. Manage or cancel it in the App Store or Play Store first. Files you exported remain with you.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Manage subscription",
          onPress: () =>
            void run("Opening store", () => manageSubscription(uid)),
        },
        {
          text: "Delete account and data",
          style: "destructive",
          onPress: () =>
            void run("Deleting account", async () => {
              await deleteAccount(uid);
              await cleanupExports(true);
              await billingSignOut();
              setUser(null);
              setFlight((await draft()) ?? demoFlight());
              setTab("flight");
              setNotice("Account and cloud flights deleted.");
            }),
        },
      ],
    );
  }
  if (!booted)
    return (
      <SafeAreaView style={s.root}>
        <View style={s.loading}>
          <ActivityIndicator color={theme.green} />
          <Text style={s.body}>Opening your flight log…</Text>
        </View>
      </SafeAreaView>
    );
  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.header}>
        <View style={s.logo}>
          <Text style={s.logoMark}>↗</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>soartrace</Text>
          <Text style={s.eyebrow}>EVERY FLIGHT, ANOTHER PERSPECTIVE</Text>
        </View>
        <Tag>{uid ? (pro ? "PRO" : "FREE") : "GUEST"}</Tag>
      </View>
      {busy && (
        <View accessibilityLiveRegion="polite" style={s.busy}>
          <ActivityIndicator size="small" color={theme.green} />
          <Text style={s.body}>{busy}…</Text>
        </View>
      )}
      <ScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        {tab === "flight" && (
          <>
            <View style={s.titleRow}>
              <View>
                <Text style={s.eyebrow}>
                  {flight.demo
                    ? "EXPLORE A SAMPLE"
                    : live
                      ? "RECORDING"
                      : flight.state === "paused"
                        ? "PAUSED"
                        : "YOUR FLIGHT"}
                </Text>
                <Text style={s.title}>
                  {inProgress
                    ? "Capture the journey."
                    : "See your flight unfold."}
                </Text>
              </View>
            </View>
            <View style={s.row}>
              <Text numberOfLines={1} style={[s.body, { flex: 1 }]}>
                {flight.name}
              </Text>
              <Tag>
                {flight.demo
                  ? "SIMULATED"
                  : flight.saved
                    ? flight.pendingSync
                      ? "PENDING SYNC"
                      : "SAVED"
                    : "DRAFT"}
              </Tag>
            </View>
            <View style={s.layerHeader}>
              <Text style={s.eyebrow}>CHOOSE YOUR VIEW</Text>
              <Text style={s.caption}>Drag the map to explore the route</Text>
            </View>
            <View style={s.layerChoices}>
              {(
                [
                  ["terrain", "Free terrain"],
                  ["streets", "Street map"],
                  ["satellite", "Satellite"],
                  ["google3d", "Google 3D"],
                  ["track", "3D track"],
                ] as const
              ).map(([value, label]) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: tileView === value }}
                  onPress={() => setTileView(value)}
                  style={[
                    s.layerChoice,
                    tileView === value && s.layerChoiceSelected,
                  ]}
                >
                  <Text
                    style={[
                      s.layerChoiceText,
                      tileView === value && s.layerChoiceTextSelected,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            {tileView === "track" ? (
              <Replay3D fixes={flight.fixes} cursor={at.fix} gap={at.gap} />
            ) : tileView === "terrain" || tileView === "streets" ? (
              <TerrainMap
                fixes={flight.fixes}
                cursor={at.fix}
                gap={at.gap}
                view={tileView}
              />
            ) : (
              <GoogleMap
                fixes={flight.fixes}
                cursor={at.fix}
                gap={at.gap}
                view={tileView}
              />
            )}
            <Text style={s.mapNote}>
              {tileView === "track"
                ? "Flight altitude above a reference grid. Available offline."
                : tileView === "satellite"
                  ? "Google satellite imagery shows the ground route. Coverage varies by location."
                  : tileView === "google3d"
                    ? "Google 3D imagery shows the flight path at device-reported altitude. Coverage varies by location."
                    : "Map line shows the ground route; device altitude is shown below. Map tiles need internet."}
            </Text>
            <View style={s.metrics}>
              <Metric
                label="ELAPSED"
                value={timeLabel(
                  inProgress ? summary.seconds : position / 1000,
                )}
              />
              <Metric
                label="DEVICE ALTITUDE"
                value={
                  at.fix?.alt == null ? "—" : `${Math.round(at.fix.alt)} m`
                }
              />
              <Metric
                label="GROUND DISTANCE"
                value={`${(summary.meters / 1000).toFixed(1)} km`}
              />
            </View>
            {!inProgress && (
              <View style={s.card}>
                <Slider
                  accessibilityLabel="Replay time"
                  style={{ height: 38 }}
                  minimumValue={0}
                  maximumValue={Math.max(duration, 1)}
                  value={position}
                  onSlidingStart={() => setPlaying(false)}
                  onValueChange={setPosition}
                  minimumTrackTintColor={theme.green}
                  maximumTrackTintColor={theme.line}
                  thumbTintColor={theme.green}
                />
                <View style={s.row}>
                  <Text style={s.caption}>{timeLabel(position / 1000)}</Text>
                  <Text style={[s.caption, { flex: 1, textAlign: "right" }]}>
                    {timeLabel(summary.seconds)}
                  </Text>
                </View>
                <View style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title={playing ? "Pause replay" : "▶  Replay flight"}
                      disabled={flight.fixes.length < 2}
                      onPress={() => {
                        if (position >= duration) setPosition(0);
                        setPlaying(!playing);
                      }}
                    />
                  </View>
                  <Pressable
                    style={s.speed}
                    accessibilityLabel="Replay speed"
                    onPress={() =>
                      setSpeed((v) => (v === 1 ? 8 : v === 8 ? 32 : 1))
                    }
                  >
                    <Text style={s.body}>{speed}×</Text>
                  </Pressable>
                </View>
              </View>
            )}
            {inProgress ? (
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={live ? "Pause recording" : "Resume recording"}
                    secondary
                    disabled={!!busy}
                    onPress={() =>
                      void run("Updating recorder", async () => {
                        if (live) await pauseRecording();
                        else await resumeRecording();
                        await refreshSelected();
                        setNotice(
                          live
                            ? "Recording paused. Resume when ready."
                            : "Recording on this phone. You can lock the screen. Avoid force-quitting the app.",
                        );
                      })
                    }
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Stop & review"
                    disabled={!!busy}
                    onPress={() =>
                      Alert.alert(
                        "Finish recording?",
                        "The draft will be available for replay.",
                        [
                          { text: "Keep recording", style: "cancel" },
                          {
                            text: "Stop",
                            onPress: () =>
                              void run("Stopping", async () => {
                                await stopRecording();
                                await refreshSelected();
                                setNotice("");
                              }),
                          },
                        ],
                      )
                    }
                  />
                </View>
              </View>
            ) : (
              <>
                <Button
                  title="●  Record a flight"
                  disabled={!!busy}
                  onPress={record}
                />
                {!flight.demo && (
                  <View style={s.row}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title={
                          flight.saved
                            ? "Sync library"
                            : uid
                              ? "Save flight"
                              : "Register to save"
                        }
                        secondary
                        disabled={!!busy || flight.fixes.length < 2}
                        onPress={() =>
                          flight.saved
                            ? void run("Syncing", async () => {
                                await pullLibrary(uid!);
                                await refreshSelected();
                              })
                            : void save()
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="Download"
                        secondary
                        disabled={!!busy || flight.fixes.length < 2}
                        onPress={exportMenu}
                      />
                    </View>
                  </View>
                )}
              </>
            )}
            {flight.error && <Text style={s.warning}>{flight.error}</Text>}
            {!!notice && (
              <Pressable onPress={() => setNotice("")}>
                <Text style={s.notice}>{notice} ×</Text>
              </Pressable>
            )}
            <View style={s.card}>
              <Text style={s.cardTitle}>
                {flight.demo ? "A free first flight" : "Recording details"}
              </Text>
              <Text style={s.body}>
                {flight.demo
                  ? "This 18-minute synthetic flight lets you try 3D replay without an account, GPS permission or an internet connection."
                  : `${flight.fixes.length.toLocaleString()} fixes · ${summary.segments} segments · ${summary.knownAlt} altitude readings. ${at.fix?.accuracy != null ? `Reported horizontal accuracy: ±${Math.round(at.fix.accuracy)} m.` : ""}`}
              </Text>
              <Text style={s.small}>
                The grid is a reference plane at the lowest known altitude, not
                terrain. Orange marks indicate missing altitude. Gaps are not
                interpolated. Orientation comes from the camera view; aircraft
                attitude is not measured.
              </Text>
            </View>
            {!flight.demo && (
              <Button
                title="Explore sample flight"
                secondary
                disabled={inProgress}
                onPress={() => setFlight(demoFlight())}
              />
            )}
            <Text style={s.foot}>
              For post-flight review. Not a navigation or safety instrument.
            </Text>
          </>
        )}
        {tab === "library" && (
          <>
            <Text style={s.eyebrow}>YOUR PRIVATE LOGBOOK</Text>
            <Text style={s.title}>Flights worth keeping.</Text>
            {!uid ? (
              <View style={s.card}>
                <Text style={s.cardTitle}>
                  Record first. Join when you’re ready.
                </Text>
                <Text style={s.body}>
                  Create an account to keep flights, download your data and sync
                  your private library between devices.
                </Text>
                <Text style={s.small}>
                  One guest draft stays on this phone until you replace or
                  discard it. Removing the app can remove that draft.
                </Text>
                <Button
                  title="Create account / sign in"
                  onPress={requestAccount}
                />
              </View>
            ) : (
              <>
                <View style={s.card}>
                  <View style={s.row}>
                    <Text style={s.cardTitle}>
                      {pro ? "Pro library" : "Free library"}
                    </Text>
                    <Tag>
                      {Math.max(flights.length, status?.count ?? 0)} /{" "}
                      {pro
                        ? (status?.proLimit ?? 1000)
                        : (status?.freeLimit ?? DEFAULT_FREE_LIMIT)}
                    </Tag>
                  </View>
                  <Text style={s.body}>
                    {flights.filter((f) => f.pendingSync).length} pending sync ·
                    Downloads stay available after a subscription ends.
                  </Text>
                  <Button
                    title="Sync & download library"
                    secondary
                    disabled={!!busy}
                    onPress={() =>
                      void run("Syncing library", async () => {
                        await pullLibrary(uid);
                        await localRefresh();
                        setNotice(
                          "Library sync finished. Check any pending flight messages.",
                        );
                      })
                    }
                  />
                  {!pro && <Button title="Explore Pro" onPress={openPaywall} />}
                </View>
                {flights.length === 0 && (
                  <Text style={s.body}>
                    No saved flights yet. Record a flight, stop it, then choose
                    Save flight.
                  </Text>
                )}
                {flights.map((f) => (
                  <View key={f.id} style={s.card}>
                    <View style={s.row}>
                      <Text style={[s.cardTitle, { flex: 1 }]}>{f.name}</Text>
                      <Tag>{f.pendingSync ? "PENDING" : "SYNCED"}</Tag>
                    </View>
                    <Text style={s.caption}>
                      {new Date(f.createdAt).toLocaleString()} ·{" "}
                      {timeLabel(f.durationSeconds)} · {f.fixCount} fixes
                    </Text>
                    {f.error && <Text style={s.warning}>{f.error}</Text>}
                    <View style={s.row}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="Replay"
                          secondary
                          onPress={() => {
                            void run("Opening flight", async () => {
                              const full = await readFlight(f.id);
                              if (full) {
                                setFlight(full);
                                setTab("flight");
                              }
                            });
                          }}
                        />
                      </View>
                      <Pressable
                        accessibilityLabel={`Delete ${f.name}`}
                        onPress={() => removeSaved(f)}
                        style={s.deleteButton}
                      >
                        <Text style={s.warning}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </>
            )}
          </>
        )}
        {tab === "account" && (
          <>
            <Text style={s.eyebrow}>MADE FOR YOUR NEXT FLIGHT</Text>
            <Text style={s.title}>
              {uid ? "Your account." : "Fly now. Join later."}
            </Text>
            <View style={s.card}>
              <Text style={s.cardTitle}>
                {uid
                  ? user?.user_metadata?.display_name ||
                    "Your private flight library"
                  : "No account needed to begin"}
              </Text>
              <Text style={s.body}>
                {uid
                  ? user?.email
                  : "Record and replay for free. Register to keep and download flights."}
              </Text>
              <Text style={s.small}>
                We ask for your email to secure and recover your account. Your
                display name is optional. No advertising trackers are included.
              </Text>
              {!uid && (
                <Button
                  title="Create account / sign in"
                  onPress={requestAccount}
                />
              )}
            </View>
            <View style={s.card}>
              <Text style={s.cardTitle}>A plan for every stage</Text>
              <Text style={s.body}>
                Guest · recording and immediate replay{`\n`}Free account ·{" "}
                {status?.freeLimit ?? 3} saved-flight slots, exports and sync
                {`\n`}Pro · {status?.proLimit ?? 1000} saved-flight slots
              </Text>
              <Text style={s.small}>
                Recording and downloaded replays work offline. Registration,
                cloud sync and purchases need a connection. Saving capacity is
                checked by the server; existing flights remain accessible when a
                plan expires.
              </Text>
              <Button
                title="See subscription options"
                disabled={!!busy}
                onPress={openPaywall}
              />
              {uid && (
                <>
                  <Button
                    title="Restore purchases"
                    secondary
                    disabled={!!busy}
                    onPress={() =>
                      void run("Restoring purchases", async () => {
                        await restore(uid);
                        setStatus(await refreshStatus(uid));
                      })
                    }
                  />
                  <Button
                    title="Manage subscription"
                    secondary
                    onPress={() =>
                      void run("Opening store", () => manageSubscription(uid))
                    }
                  />
                </>
              )}
            </View>
            {!backendReady && (
              <Text style={s.warning}>
                Development build: guest mode is ready. The owner must configure
                the account service before registration can work.
              </Text>
            )}
            {!billingReady && (
              <Text style={s.small}>
                Store subscriptions are not configured in this build. No
                subscription can be purchased yet.
              </Text>
            )}
            <View style={s.card}>
              <Button
                title="Privacy policy"
                secondary
                onPress={() => openURL(privacy)}
              />
              <Button
                title="Terms of use"
                secondary
                onPress={() => openURL(terms)}
              />
              {uid && (
                <>
                  <Button title="Sign out" secondary onPress={signOut} />
                  <Button
                    title="Delete account and data"
                    danger
                    onPress={eraseAccount}
                  />
                </>
              )}
            </View>
            <Text style={s.foot}>
              Soartrace 0.1 · Native iOS & Android prototype
            </Text>
          </>
        )}
      </ScrollView>
      <View style={s.nav}>
        {(["flight", "library", "account"] as const).map((t) => (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
            style={s.navItem}
            onPress={() => setTab(t)}
          >
            <Text style={[s.navIcon, tab === t && s.selected]}>
              {t === "flight" ? "↗" : t === "library" ? "▤" : "○"}
            </Text>
            <Text style={[s.navLabel, tab === t && s.selected]}>
              {t === "flight"
                ? "Flight"
                : t === "library"
                  ? "Library"
                  : "Account"}
            </Text>
          </Pressable>
        ))}
      </View>
      <Modal
        visible={authOpen}
        animationType="slide"
        onRequestClose={() => setAuthOpen(false)}
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={s.root}>
          <ScrollView
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
          >
            <Pressable onPress={() => setAuthOpen(false)}>
              <Text style={s.link}>Close</Text>
            </Pressable>
            <Text style={s.eyebrow}>A HOME FOR YOUR FLIGHTS</Text>
            <Text style={s.title}>
              {sent ? "Check your email." : "Keep the journey."}
            </Text>
            <Text style={s.body}>
              We’ll email a sign-in link. Your route is uploaded only when you
              choose to save it.
            </Text>
            {!sent ? (
              <>
                <Text style={s.caption}>EMAIL ADDRESS</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  style={s.input}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor="#7798A5"
                />
                <Text style={s.caption}>DISPLAY NAME · OPTIONAL</Text>
                <TextInput
                  accessibilityLabel="Optional display name"
                  style={s.input}
                  value={name}
                  onChangeText={setName}
                  maxLength={60}
                  placeholder="How should we greet you?"
                  placeholderTextColor="#7798A5"
                />
                <Button
                  title="Send sign-in email"
                  disabled={!!busy || !backendReady}
                  onPress={() =>
                    void run("Sending email", async () => {
                      await sendCode(email.trim().toLowerCase(), name);
                      setSent(true);
                    })
                  }
                />
              </>
            ) : (
              <>
                <Text style={s.body}>
                  Open the sign-in link sent to {email.trim()} on this device.
                  If your email contains a code instead, enter it below.
                </Text>
                <TextInput
                  accessibilityLabel="Email verification code"
                  style={s.input}
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  value={code}
                  onChangeText={setCode}
                  maxLength={10}
                  placeholder="Verification code"
                  placeholderTextColor="#7798A5"
                />
                <Button
                  title="Verify & continue"
                  disabled={!!busy || code.trim().length < 6}
                  onPress={() =>
                    void run("Verifying", async () => {
                      const u = await verifyCode(
                        email.trim().toLowerCase(),
                        code.trim(),
                        name,
                      );
                      setUser(u);
                      setAuthOpen(false);
                      setNotice(
                        "You’re signed in. Choose Save flight to add the current draft to your library.",
                      );
                    })
                  }
                />
                <Button
                  title="Use another email / resend"
                  secondary
                  onPress={() => {
                    setSent(false);
                    setCode("");
                  }}
                />
              </>
            )}
            {!backendReady && (
              <Text style={s.warning}>
                The owner needs to connect the Supabase project before account
                creation is available.
              </Text>
            )}
            <Text style={s.small}>
              Only account-related details are required. Read the privacy policy
              and terms before continuing.
            </Text>
            <Button
              title="Privacy policy"
              secondary
              onPress={() => openURL(privacy)}
            />
            <Button
              title="Terms of use"
              secondary
              onPress={() => openURL(terms)}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
      <Modal
        visible={payOpen}
        animationType="slide"
        onRequestClose={() => setPayOpen(false)}
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={s.root}>
          <ScrollView contentContainerStyle={s.content}>
            <Pressable onPress={() => setPayOpen(false)}>
              <Text style={s.link}>Close</Text>
            </Pressable>
            <Tag>SOARTRACE PRO</Tag>
            <Text style={s.title}>More room to soar.</Text>
            <Text style={s.body}>
              Keep up to {status?.proLimit ?? 1000} flights in your private
              cloud library. Replay downloaded flights offline. Existing flights
              and exports stay accessible if your plan expires.
            </Text>
            {products.length === 0 && (
              <Text style={s.warning}>
                No subscription offering is available from the store yet.
              </Text>
            )}
            {products.map((p) => (
              <View key={p.identifier} style={s.card}>
                <Text style={s.cardTitle}>{p.product.title}</Text>
                <Text style={s.body}>{p.product.description}</Text>
                <Text style={s.metricValue}>{p.product.priceString}</Text>
                <Text style={s.small}>
                  Billing period:{" "}
                  {(
                    {
                      P1W: "1 week",
                      P1M: "1 month",
                      P3M: "3 months",
                      P6M: "6 months",
                      P1Y: "1 year",
                    } as Record<string, string>
                  )[p.product.subscriptionPeriod ?? ""] ??
                    p.product.subscriptionPeriod ??
                    "See store confirmation"}
                  . The store confirmation shows the full renewal schedule and
                  any applicable offer.
                </Text>
                <Button
                  title={`Subscribe · ${p.product.priceString}`}
                  disabled={!!busy || !uid}
                  onPress={() =>
                    uid &&
                    void run("Opening store purchase", async () => {
                      await purchase(uid, p);
                      setStatus(await refreshStatus(uid));
                      setPayOpen(false);
                    })
                  }
                />
              </View>
            ))}
            <Text style={s.small}>
              Recurring subscription. Payment is charged through your App Store
              or Google Play account after confirmation. It renews automatically
              unless cancelled through the store. Deleting your Soartrace
              account does not cancel your subscription.
            </Text>
            <Button
              title="Restore purchases"
              secondary
              disabled={!!busy || !uid}
              onPress={() =>
                uid &&
                void run("Restoring purchases", async () => {
                  await restore(uid);
                  setStatus(await refreshStatus(uid));
                  setPayOpen(false);
                })
              }
            />
            <Button
              title="Privacy policy"
              secondary
              onPress={() => openURL(privacy)}
            />
            <Button
              title="Terms of use"
              secondary
              onPress={() => openURL(terms)}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Soartrace />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  header: {
    paddingHorizontal: 22,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomColor: theme.line,
    borderBottomWidth: 1,
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: theme.green,
    alignItems: "center",
    justifyContent: "center",
  },
  logoMark: { fontSize: 25, color: theme.bg, fontWeight: "700" },
  brand: {
    color: theme.text,
    fontSize: 23,
    fontWeight: "800",
    letterSpacing: -1,
  },
  eyebrow: {
    color: theme.muted,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  content: {
    padding: 20,
    gap: 16,
    paddingBottom: 32,
    maxWidth: 700,
    width: "100%",
    alignSelf: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: theme.text,
    fontSize: 29,
    fontWeight: "700",
    letterSpacing: -0.8,
    lineHeight: 35,
  },
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  layerHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  layerChoices: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  layerChoice: {
    width: "31.8%",
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: "#15333F",
    borderWidth: 1,
    borderColor: theme.line,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  layerChoiceSelected: { backgroundColor: "#234C4C", borderColor: theme.green },
  layerChoiceText: {
    color: theme.muted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  layerChoiceTextSelected: { color: theme.green },
  mapNote: { color: theme.muted, fontSize: 11, lineHeight: 16, marginTop: -6 },
  tag: {
    color: theme.green,
    backgroundColor: "#173C43",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
    overflow: "hidden",
    alignSelf: "flex-start",
  },
  body: { color: theme.muted, fontSize: 14, lineHeight: 22 },
  caption: {
    color: theme.muted,
    fontSize: 10,
    letterSpacing: 0.7,
    lineHeight: 17,
  },
  small: { color: theme.muted, fontSize: 12, lineHeight: 19 },
  metrics: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 2,
  },
  metric: { flex: 1, gap: 7 },
  metricValue: { color: theme.text, fontSize: 24, fontWeight: "600" },
  card: {
    backgroundColor: theme.panel,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.line,
    padding: 18,
    gap: 13,
  },
  cardTitle: { color: theme.text, fontSize: 17, fontWeight: "600" },
  button: {
    backgroundColor: theme.green,
    borderRadius: 14,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  secondary: {
    backgroundColor: "#1C3C48",
    borderColor: "#34515C",
    borderWidth: 1,
  },
  buttonText: {
    color: theme.bg,
    fontWeight: "700",
    fontSize: 14,
    textAlign: "center",
  },
  speed: {
    minWidth: 64,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: "#244550",
    alignItems: "center",
    justifyContent: "center",
  },
  warning: { color: theme.orange, fontSize: 12, lineHeight: 20 },
  notice: {
    color: theme.green,
    fontSize: 12,
    lineHeight: 20,
    backgroundColor: "#143A3D",
    padding: 14,
    borderRadius: 12,
  },
  foot: { color: "#7897A4", fontSize: 11, textAlign: "center", lineHeight: 17 },
  nav: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderColor: theme.line,
    paddingTop: 10,
    paddingBottom: 5,
  },
  navItem: { flex: 1, alignItems: "center", gap: 3, minHeight: 50 },
  navIcon: { fontSize: 23, color: theme.muted },
  navLabel: { fontSize: 11, color: theme.muted },
  selected: { color: theme.green },
  busy: {
    padding: 10,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#12333D",
  },
  input: {
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: 12,
    padding: 16,
    fontSize: 17,
    color: theme.text,
    backgroundColor: theme.panel,
  },
  link: { color: theme.green, fontSize: 16, paddingVertical: 10 },
  deleteButton: { padding: 15, minHeight: 50 },
});

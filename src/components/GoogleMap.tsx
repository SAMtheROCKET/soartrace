import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import type { WebViewSharedProps } from "react-native-webview/lib/WebViewTypes";
import type { Fix } from "../core/types";
import { MAX_GAP_MS } from "../core/flight";

export type GoogleView = "satellite" | "google3d";
const MapWebView = WebView as unknown as React.ComponentType<
  WebViewSharedProps & { ref?: React.Ref<WebView> }
>;
const keyName = "soartrace-google-maps-demo-key";
const demoKeyPage =
  "https://developers.google.com/maps/documentation/javascript/demo-key";

function routeData(fixes: Fix[]) {
  const stride = Math.max(1, Math.ceil(fixes.length / 1000));
  const lines: { lat: number; lng: number; altitude: number }[][] = [];
  let line: { lat: number; lng: number; altitude: number }[] = [];
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity;
  for (let i = 0; i < fixes.length; i++) {
    const fix = fixes[i]!;
    if (fix.segmentStart || (i > 0 && fix.t - fixes[i - 1]!.t > MAX_GAP_MS)) {
      if (line.length > 1) lines.push(line);
      line = [];
    }
    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) continue;
    west = Math.min(west, fix.lon);
    east = Math.max(east, fix.lon);
    south = Math.min(south, fix.lat);
    north = Math.max(north, fix.lat);
    if (fix.alt === null || !Number.isFinite(fix.alt)) {
      if (line.length > 1) lines.push(line);
      line = [];
      continue;
    }
    if (i % stride === 0 || i === fixes.length - 1)
      line.push({ lat: fix.lat, lng: fix.lon, altitude: fix.alt });
  }
  if (line.length > 1) lines.push(line);
  const hasRoute = Number.isFinite(west);
  const span = hasRoute
    ? Math.max((north - south) * 111000, (east - west) * 90000)
    : 3000;
  return {
    lines,
    center: {
      lat: hasRoute ? (south + north) / 2 : 36.25,
      lng: hasRoute ? (west + east) / 2 : 139.68,
      altitude: 0,
    },
    range: Math.max(1800, Math.min(100000, span * 2.3)),
  };
}

function htmlFor(fixes: Fix[], key: string, view: GoogleView) {
  const route = routeData(fixes);
  const mode = view === "google3d" ? "HYBRID" : "SATELLITE";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>html,body,#map{margin:0;width:100%;height:100%;overflow:hidden;background:#102b35}gmp-map-3d{display:block;width:100%;height:100%}#error{display:none;position:absolute;inset:0;background:#102b35;color:#f1f6f4;padding:26px;align-items:center;justify-content:center;text-align:center;font:14px/1.5 system-ui,sans-serif}</style>
</head><body><div id="map"></div><div id="error">Google Maps could not load. Check the demo key and internet connection.</div>
<script>
const route=${JSON.stringify(route)};
function send(type){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(type)}
function fail(){document.getElementById('error').style.display='flex';send('error')}
setTimeout(function(){if(!window.__mapReady)fail()},30000);
async function init(){
  try {
    const {Map3DElement,Polyline3DElement,Marker3DElement}=await google.maps.importLibrary('maps3d');
    const map=new Map3DElement({center:route.center,range:route.range,tilt:${view === "google3d" ? 72 : 0},heading:${view === "google3d" ? -28 : 0},mode:'${mode}'});
    document.getElementById('map').append(map);
    for(const line of route.lines){map.append(new Polyline3DElement({path:line,altitudeMode:'ABSOLUTE',strokeColor:'#32efc3',outerColor:'#073c3c',strokeWidth:5,outerWidth:0.5}));}
    const marker=new Marker3DElement({position:route.lines[0]?.[0]||route.center});
    map.append(marker);
    window.updateCursor=function(position){if(position)marker.position={lat:position[1],lng:position[0],altitude:position[2]||0};};
    window.__mapReady=true;send('ready');
  } catch(e){fail()}
}
</script><script src="https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&libraries=maps3d" async onload="init()" onerror="fail()"></script>
</body></html>`;
}

export default function GoogleMap({
  fixes,
  cursor,
  gap,
  view,
}: {
  fixes: Fix[];
  cursor: Fix | null;
  gap: boolean;
  view: GoogleView;
}) {
  const providedKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY?.trim() || "";
  const [key, setKey] = useState<string | null>(providedKey || null);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const web = useRef<WebView>(null);
  useEffect(() => {
    if (providedKey) return;
    void SecureStore.getItemAsync(keyName)
      .then((stored) => setKey(stored || ""))
      .catch(() => setKey(""));
  }, [providedKey]);
  const html = useMemo(
    () => (key ? htmlFor(fixes, key, view) : ""),
    [fixes, key, view],
  );
  useEffect(() => setState("loading"), [html]);
  useEffect(() => {
    if (state !== "ready") return;
    const point =
      cursor && !gap ? [cursor.lon, cursor.lat, cursor.alt ?? 0] : null;
    web.current?.injectJavaScript(
      `window.updateCursor(${JSON.stringify(point)});true;`,
    );
  }, [cursor, gap, state]);
  function onMessage(event: WebViewMessageEvent) {
    if (event.nativeEvent.data === "ready") setState("ready");
    if (event.nativeEvent.data === "error") setState("error");
  }
  if (key === null)
    return (
      <View style={styles.setup}>
        <ActivityIndicator color="#96E9CA" />
      </View>
    );
  if (!key)
    return (
      <View style={styles.setup}>
        <Text style={styles.title}>Google map preview</Text>
        <Text style={styles.body}>
          A free Maps Demo Key unlocks satellite and photorealistic 3D views for
          testing. Google provides the map and sets daily limits.
        </Text>
        <Pressable onPress={() => void Linking.openURL(demoKeyPage)}>
          <Text style={styles.link}>Get a free demo key ↗</Text>
        </Pressable>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Paste demo key here"
          placeholderTextColor="#819FAA"
          accessibilityLabel="Google Maps demo key"
          style={styles.input}
        />
        <Pressable
          disabled={draft.trim().length < 20}
          onPress={() => {
            const value = draft.trim();
            void SecureStore.setItemAsync(keyName, value).then(() =>
              setKey(value),
            );
          }}
          style={[styles.button, draft.trim().length < 20 && { opacity: 0.45 }]}
        >
          <Text style={styles.buttonText}>Show Google map</Text>
        </Pressable>
        <Text style={styles.small}>
          The key stays on this device. A production release needs your own
          billed Google Maps setup.
        </Text>
      </View>
    );
  return (
    <View style={styles.frame}>
      <MapWebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html }}
        onMessage={onMessage}
        onError={() => setState("error")}
        javaScriptEnabled
        style={styles.map}
      />
      {state === "loading" && (
        <View pointerEvents="none" style={styles.loading}>
          <ActivityIndicator color="#96E9CA" />
          <Text style={styles.body}>Loading Google map…</Text>
        </View>
      )}
      {state === "error" && (
        <View style={styles.loading}>
          <Text style={styles.body}>
            Google map unavailable. Check the demo key and connection.
          </Text>
          <Pressable
            onPress={() => {
              setState("loading");
              web.current?.reload();
            }}
          >
            <Text style={styles.link}>Try again</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              void SecureStore.deleteItemAsync(keyName).then(() => setKey(""));
            }}
          >
            <Text style={styles.small}>Use another key</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    height: 320,
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#28414A",
    backgroundColor: "#102b35",
  },
  map: { flex: 1, backgroundColor: "#102b35" },
  loading: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#102b35",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 14,
  },
  setup: {
    minHeight: 320,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#28414A",
    backgroundColor: "#112D38",
    padding: 20,
    justifyContent: "center",
    gap: 12,
  },
  title: { color: "#F1F6F4", fontSize: 20, fontWeight: "700" },
  body: { color: "#B6CED2", fontSize: 13, lineHeight: 19, textAlign: "center" },
  link: {
    color: "#96E9CA",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    paddingVertical: 6,
  },
  input: {
    backgroundColor: "#0B2530",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#41626A",
    color: "#F1F6F4",
    paddingHorizontal: 12,
    minHeight: 44,
  },
  button: {
    backgroundColor: "#96E9CA",
    minHeight: 46,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#081D27", fontWeight: "700" },
  small: {
    color: "#9BB6C0",
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
});

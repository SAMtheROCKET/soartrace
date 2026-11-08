import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import type { WebViewSharedProps } from "react-native-webview/lib/WebViewTypes";
import type { Fix } from "../core/types";
import { MAX_GAP_MS } from "../core/flight";

export type TileView = "terrain" | "streets";
// WebView 14's exported props intersect platform-only props that conflict in TS 6.
const MapWebView = WebView as unknown as React.ComponentType<
  WebViewSharedProps & { ref?: React.Ref<WebView> }
>;

function valid(fix: Fix) {
  return (
    Number.isFinite(fix.lat) &&
    Number.isFinite(fix.lon) &&
    Math.abs(fix.lat) <= 90 &&
    Math.abs(fix.lon) <= 180
  );
}

function routeData(fixes: Fix[]) {
  const stride = Math.max(1, Math.ceil(fixes.length / 1200));
  const lines: number[][][] = [];
  let line: number[][] = [];
  for (let i = 0; i < fixes.length; i++) {
    const fix = fixes[i]!;
    if (fix.segmentStart || (i > 0 && fix.t - fixes[i - 1]!.t > MAX_GAP_MS)) {
      if (line.length > 1) lines.push(line);
      line = [];
    }
    if (!valid(fix)) continue;
    if (i % stride === 0 || i === fixes.length - 1)
      line.push([fix.lon, fix.lat]);
  }
  if (line.length > 1) lines.push(line);
  let first: Fix | undefined;
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity;
  for (const fix of fixes) {
    if (!valid(fix)) continue;
    first ??= fix;
    west = Math.min(west, fix.lon);
    east = Math.max(east, fix.lon);
    south = Math.min(south, fix.lat);
    north = Math.max(north, fix.lat);
  }
  return {
    lines,
    center: first ? [first.lon, first.lat] : [139.68, 36.25],
    bounds: first
      ? [
          [west, south],
          [east, north],
        ]
      : null,
  };
}

function htmlFor(fixes: Fix[], view: TileView) {
  const route = routeData(fixes);
  const style = view === "terrain" ? "liberty" : "bright";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<link href="https://unpkg.com/maplibre-gl@5.17.0/dist/maplibre-gl.css" rel="stylesheet" />
<style>html,body,#map{margin:0;width:100%;height:100%;overflow:hidden;background:#dbe4e2;font-family:system-ui,sans-serif}#error{display:none;position:absolute;inset:0;background:#102b35;color:#f1f6f4;padding:26px;align-items:center;justify-content:center;text-align:center;font-size:14px;line-height:1.5}.maplibregl-ctrl-attrib{font-size:9px!important}</style>
</head><body><div id="map"></div><div id="error">Map tiles could not load. Check the internet connection or choose 3D Track.</div>
<script>setTimeout(function(){if(!window.__mapReady){document.getElementById('error').style.display='flex';if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage('error:timeout')}},30000)</script>
<script src="https://unpkg.com/maplibre-gl@5.17.0/dist/maplibre-gl.js" onerror="if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage('error:script')"></script>
<script>
const route=${JSON.stringify(route)};
const terrain=${view === "terrain"};
function send(type){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(type)}
function fail(reason){document.getElementById('error').style.display='flex';send('error:'+reason)}
try {
    if(!window.maplibregl)throw Error('renderer unavailable');
    const map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/${style}',center:route.center,zoom:12,pitch:terrain?60:0,bearing:terrain?-28:0,attributionControl:{compact:true},antialias:true});
    window.updateCursor=function(position){
      const source=map.getSource('cursor');
      if(source)source.setData({type:'FeatureCollection',features:position&&Number.isFinite(position[0])&&Number.isFinite(position[1])?[{type:'Feature',geometry:{type:'Point',coordinates:position},properties:{}}]:[]});
    };
    map.on('load',function(){
      try {
      if(terrain){
        map.addSource('terrain',{type:'raster-dem',url:'https://tiles.mapterhorn.com/tilejson.json'});
        map.setTerrain({source:'terrain',exaggeration:1});
        map.addSource('hillshade',{type:'raster-dem',url:'https://tiles.mapterhorn.com/tilejson.json'});
        const labels=map.getStyle().layers.find(layer=>layer.type==='symbol');
        map.addLayer({id:'hillshade',type:'hillshade',source:'hillshade',paint:{'hillshade-exaggeration':0.3}},labels&&labels.id);
      }
      map.addSource('route',{type:'geojson',data:{type:'Feature',geometry:{type:'MultiLineString',coordinates:route.lines},properties:{}}});
      map.addLayer({id:'route-halo',type:'line',source:'route',paint:{'line-color':'#07383b','line-width':8,'line-opacity':0.8}});
      map.addLayer({id:'route-line',type:'line',source:'route',paint:{'line-color':'#49e6be','line-width':4}});
      map.addSource('cursor',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
      map.addLayer({id:'cursor-halo',type:'circle',source:'cursor',paint:{'circle-radius':11,'circle-color':'#07383b','circle-opacity':0.7}});
      map.addLayer({id:'cursor-dot',type:'circle',source:'cursor',paint:{'circle-radius':6,'circle-color':'#e8fff7','circle-stroke-color':'#083b3d','circle-stroke-width':2}});
      if(route.bounds){
        const b=route.bounds;
        if(Math.abs(b[1][0]-b[0][0])+Math.abs(b[1][1]-b[0][1])>0.0001)map.fitBounds(b,{padding:45,duration:0,maxZoom:15,pitch:terrain?60:0,bearing:terrain?-28:0});
      }
      window.__mapReady=true;send('ready');
      } catch(e){fail('layers '+String(e))}
    });
    map.on('error',function(e){if(!window.__mapReady)send('diagnostic:'+String(e.error))});
} catch(e){fail('init '+String(e))}
</script></body></html>`;
}

export default function TerrainMap({
  fixes,
  cursor,
  gap,
  view,
}: {
  fixes: Fix[];
  cursor: Fix | null;
  gap: boolean;
  view: TileView;
}) {
  const web = useRef<WebView>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [errorDetail, setErrorDetail] = useState("");
  const html = useMemo(() => htmlFor(fixes, view), [fixes, view]);
  useEffect(() => setState("loading"), [html]);
  useEffect(() => {
    if (state !== "ready") return;
    const point =
      cursor && valid(cursor) && !gap ? [cursor.lon, cursor.lat] : null;
    web.current?.injectJavaScript(
      `window.updateCursor(${JSON.stringify(point)});true;`,
    );
  }, [cursor, gap, state]);
  function onMessage(event: WebViewMessageEvent) {
    if (event.nativeEvent.data === "ready") setState("ready");
    if (event.nativeEvent.data.startsWith("error:")) {
      setErrorDetail((previous) =>
        event.nativeEvent.data === "error:timeout" && previous
          ? previous
          : event.nativeEvent.data.slice(6),
      );
      setState("error");
    }
    if (event.nativeEvent.data.startsWith("diagnostic:"))
      setErrorDetail(event.nativeEvent.data.slice(11));
  }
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
          <Text style={styles.loadingText}>Loading map tiles…</Text>
        </View>
      )}
      {state === "error" && (
        <View style={styles.loading}>
          <Text style={styles.loadingText}>
            Map unavailable. Check your connection or choose 3D Track.
          </Text>
          {!!errorDetail && (
            <Text style={styles.loadingText}>{errorDetail}</Text>
          )}
          <Pressable
            onPress={() => {
              setErrorDetail("");
              setState("loading");
              web.current?.reload();
            }}
          >
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      )}
      <View pointerEvents="none" style={styles.badge}>
        <Text style={styles.badgeText}>
          {view === "terrain" ? "3D TERRAIN" : "STREET MAP"}
        </Text>
      </View>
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
  loadingText: { color: "#d6e8e5", textAlign: "center", fontSize: 13 },
  retry: { color: "#96E9CA", fontSize: 14, fontWeight: "700" },
  badge: {
    position: "absolute",
    top: 12,
    left: 12,
    backgroundColor: "#0b2832dd",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  badgeText: {
    color: "#a0edce",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
});

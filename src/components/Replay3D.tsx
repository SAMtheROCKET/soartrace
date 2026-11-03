import React, { useMemo, useRef, useState } from "react";
import { View, Text, PanResponder, StyleSheet, Pressable } from "react-native";
import Svg, { Path, Line, Circle, Text as SvgText } from "react-native-svg";
import type { Fix } from "../core/types";
import { localPoint, MAX_GAP_MS } from "../core/flight";

export default function Replay3D({
  fixes,
  cursor,
  gap,
}: {
  fixes: Fix[];
  cursor: Fix | null;
  gap: boolean;
}) {
  const [width, setWidth] = useState(340),
    [yaw, setYaw] = useState(-0.7),
    [tilt, setTilt] = useState(0.72),
    [zoom, setZoom] = useState(1);
  const start = useRef({ yaw, tilt }),
    camera = useRef({ yaw, tilt });
  camera.current = { yaw, tilt };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 5 || Math.abs(g.dy) > 5,
        onPanResponderGrant: () => {
          start.current = camera.current;
        },
        onPanResponderMove: (_, g) => {
          setYaw(start.current.yaw + g.dx * 0.008);
          setTilt(
            Math.max(0.2, Math.min(1.4, start.current.tilt + g.dy * 0.006)),
          );
        },
      }),
    [],
  );
  const scene = useMemo(() => {
    const origin = fixes[0] ?? {
      lat: 36.25,
      lon: 139.68,
      alt: 0,
      t: 0,
      accuracy: null,
      altitudeAccuracy: null,
      groundSpeed: null,
    };
    const all = fixes.map((p) => ({ ...localPoint(p, origin), fix: p }));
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
    const stride = Math.max(1, Math.ceil(all.length / 900));
    const sampled: typeof all = [];
    let breakNext = true;
    for (let i = 0; i < all.length; i++) {
      const p = all[i]!;
      if (
        p.fix.segmentStart ||
        p.z === null ||
        (i > 0 && p.fix.t - all[i - 1]!.fix.t > MAX_GAP_MS)
      )
        breakNext = true;
      if (i % stride === 0 || i === all.length - 1) {
        sampled.push({ ...p, fix: { ...p.fix, segmentStart: breakNext } });
        breakNext = false;
      }
    }
    return { origin, extent, cx, cy, minZ, sampled };
  }, [fixes]);
  const height = 300;
  function project(x: number, y: number, z: number) {
    x -= scene.cx;
    y -= scene.cy;
    z -= scene.minZ;
    const rx = x * Math.cos(yaw) - y * Math.sin(yaw),
      ry = x * Math.sin(yaw) + y * Math.cos(yaw);
    const vertical = ry * Math.sin(tilt) + z * Math.cos(tilt),
      depth = ry * Math.cos(tilt) - z * Math.sin(tilt);
    const scale =
      (Math.min(width, height) * 0.72 * zoom) /
      scene.extent /
      (1 + depth / (scene.extent * 4));
    return { x: width / 2 + rx * scale, y: height * 0.62 - vertical * scale };
  }
  let path = "",
    missing = "";
  let prevKnown = false;
  for (const p of scene.sampled) {
    const v = project(p.x, p.y, p.z ?? scene.minZ);
    if (p.z === null) {
      missing += `M${v.x - 2},${v.y}h4M${v.x},${v.y - 2}v4`;
      prevKnown = false;
      continue;
    }
    path += `${!prevKnown || p.fix.segmentStart ? "M" : "L"}${v.x.toFixed(1)},${v.y.toFixed(1)} `;
    prevKnown = true;
  }
  const current = cursor ? localPoint(cursor, scene.origin) : null;
  const marker = current
    ? project(current.x, current.y, current.z ?? scene.minZ)
    : null;
  const grid: React.ReactNode[] = [];
  const half = scene.extent * 0.6;
  for (let i = -2; i <= 2; i++) {
    const offset = (i * half) / 2;
    for (const axis of [0, 1]) {
      const a = project(
          scene.cx + (axis ? offset : -half),
          scene.cy + (axis ? -half : offset),
          scene.minZ,
        ),
        b = project(
          scene.cx + (axis ? offset : half),
          scene.cy + (axis ? half : offset),
          scene.minZ,
        );
      grid.push(
        <Line
          key={`${i}-${axis}`}
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="#26424C"
          strokeWidth="1"
        />,
      );
    }
  }
  const north = project(scene.cx, scene.cy + half, scene.minZ),
    up = project(
      scene.cx - half,
      scene.cy - half,
      scene.minZ + scene.extent * 0.25,
    ),
    base = project(scene.cx - half, scene.cy - half, scene.minZ);
  return (
    <View
      style={s.scene}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <View
        {...pan.panHandlers}
        accessible
        accessibilityLabel="Three-dimensional flight trajectory. Drag to rotate the view."
      >
        <Svg width={width} height={height}>
          {grid}
          <Line
            x1={base.x}
            y1={base.y}
            x2={up.x}
            y2={up.y}
            stroke="#517784"
            strokeDasharray="3 4"
          />
          <SvgText
            x={Math.max(8, Math.min(width - 55, up.x + 5))}
            y={Math.max(45, Math.min(height - 35, up.y))}
            fill="#94B1BC"
            fontSize={10}
          >
            {Math.round(scene.extent * 0.25)} m
          </SvgText>
          <SvgText
            x={Math.max(8, Math.min(width - 18, north.x))}
            y={Math.max(45, north.y - 8)}
            fill="#A3C6CE"
            fontSize={12}
          >
            N
          </SvgText>
          <Path
            d={path}
            fill="none"
            stroke="#7BE0C0"
            strokeWidth={2.7}
            strokeLinejoin="round"
          />
          <Path d={missing} fill="none" stroke="#F0BA72" strokeWidth={1.5} />
          {marker && (
            <>
              <Circle
                cx={marker.x}
                cy={marker.y}
                r={12}
                fill="#7BE0C0"
                opacity={0.15}
              />
              <Circle
                cx={marker.x}
                cy={marker.y}
                r={5}
                fill={cursor?.alt === null ? "#F0BA72" : "#ECFFF8"}
                stroke="#081D27"
                strokeWidth={2}
              />
            </>
          )}
        </Svg>
      </View>
      <View style={s.top}>
        <Text style={s.badge}>3D TRACK</Text>
        <Text style={s.hint}>
          {gap ? "Gap · no position fix" : "Drag to orbit"}
        </Text>
      </View>
      <View style={s.bottom}>
        <Text numberOfLines={2} style={[s.hint, { flex: 1, paddingRight: 8 }]}>
          Reference grid · 1:1 vertical scale
        </Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable
            accessibilityLabel="Zoom out"
            style={s.zoom}
            onPress={() => setZoom((v) => Math.max(0.6, v - 0.2))}
          >
            <Text style={s.plus}>−</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Zoom in"
            style={s.zoom}
            onPress={() => setZoom((v) => Math.min(2.4, v + 0.2))}
          >
            <Text style={s.plus}>+</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Reset camera"
            style={s.zoom}
            onPress={() => {
              setZoom(1);
              setYaw(-0.7);
              setTilt(0.72);
            }}
          >
            <Text style={s.plus}>↺</Text>
          </Pressable>
        </View>
      </View>
      {fixes.length === 0 && (
        <View pointerEvents="none" style={s.empty}>
          <Text style={s.emptyTitle}>Your next flight, in 3D.</Text>
          <Text style={s.hint}>
            Record a flight or explore the sample below.
          </Text>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  scene: {
    backgroundColor: "#0C2530",
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#28414A",
  },
  top: {
    position: "absolute",
    left: 18,
    right: 18,
    top: 16,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  badge: {
    color: "#84DFC2",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 2,
  },
  hint: { color: "#9AB4BE", fontSize: 11 },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    paddingTop: 0,
  },
  zoom: {
    height: 40,
    width: 40,
    borderRadius: 12,
    backgroundColor: "#173744",
    alignItems: "center",
    justifyContent: "center",
  },
  plus: { color: "#E4F6F3", fontSize: 23 },
  empty: {
    position: "absolute",
    top: 135,
    left: 0,
    right: 0,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: { color: "#F3F6F5", fontSize: 20, fontWeight: "600" },
});

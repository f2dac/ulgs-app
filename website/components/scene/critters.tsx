"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { band, story } from "./story";

/*
 * "Bloks": our own blocky voxel critters, one per coding agent. Square body, side nubs, two stubby
 * legs, an antenna (or a hat), and a pixel-art emoji face drawn on a canvas.
 */

const INK = "#1b1206";
const WHITE = "#fff8ec";
const ROSE = "#ff4f7b";
const BLUE = "#5fb4ff";
const TEAL = "#3ef2c8";
const GOLD = "#ffd23e";

type Px = (x: number, y: number, w?: number, h?: number, c?: string) => void;

/** 20 x 16 grid faces. Each draws eyes and mouth. */
const FACES: ((r: Px) => void)[] = [
  // 0 happy
  (r) => { r(5, 5, 2, 3); r(13, 5, 2, 3); r(7, 11, 6, 1); r(6, 10); r(13, 10); },
  // 1 wink
  (r) => { r(4, 6, 3, 1); r(13, 5, 2, 3); r(7, 11, 6, 1); r(6, 10); r(13, 10); r(9, 12, 2, 1, ROSE); },
  // 2 squeeze > <
  (r) => { r(5, 4); r(6, 5); r(7, 6); r(6, 7); r(5, 8); r(14, 4); r(13, 5); r(12, 6); r(13, 7); r(14, 8); r(8, 11, 4, 1); },
  // 3 cool shades
  (r) => { r(3, 5, 14, 1); r(4, 5, 5, 3); r(11, 5, 5, 3); r(5, 6, 1, 1, WHITE); r(12, 6, 1, 1, WHITE); r(9, 11, 4, 1); r(13, 10); },
  // 4 nerd glasses + teeth
  (r) => {
    for (const x of [3, 11]) { r(x, 4, 6, 1); r(x, 9, 6, 1); r(x, 4, 1, 6); r(x + 5, 4, 1, 6); r(x + 1, 5, 4, 4, WHITE); r(x + 2, 6, 2, 2); }
    r(9, 6, 2, 1); r(6, 11, 8, 3); for (let i = 0; i < 4; i++) r(7 + i * 2, 12, 1, 1, WHITE);
  },
  // 5 surprised
  (r) => { r(5, 5, 2, 2); r(13, 5, 2, 2); r(9, 10, 2, 1); r(8, 11, 1, 2); r(11, 11, 1, 2); r(9, 13, 2, 1); },
  // 6 sleepy zz
  (r) => { r(4, 7, 3, 1); r(13, 7, 3, 1); r(9, 11, 2, 1); r(15, 1, 3, 1, BLUE); r(16, 2, 1, 1, BLUE); r(15, 3, 3, 1, BLUE); },
  // 7 heart eyes
  (r) => {
    for (const x of [3, 12]) { r(x, 5, 2, 1, ROSE); r(x + 3, 5, 2, 1, ROSE); r(x, 6, 5, 1, ROSE); r(x + 1, 7, 3, 1, ROSE); r(x + 2, 8, 1, 1, ROSE); }
    r(7, 11, 6, 1); r(6, 10); r(13, 10);
  },
  // 8 star eyes
  (r) => {
    for (const x of [5, 14]) { r(x, 4, 1, 5, GOLD); r(x - 2, 6, 5, 1, GOLD); r(x - 1, 5, 3, 3, GOLD); }
    r(6, 11, 8, 2); r(7, 12, 6, 1, ROSE);
  },
  // 9 tongue
  (r) => { r(5, 5, 2, 3); r(13, 5, 2, 3); r(7, 11, 6, 1); r(6, 10); r(13, 10); r(10, 12, 2, 2, ROSE); },
  // 10 laughing ^ ^ D
  (r) => { for (const x of [5, 13]) { r(x, 6); r(x + 1, 5); r(x + 2, 6); } r(6, 10, 8, 2); r(7, 12, 6, 1); r(8, 11, 4, 1, ROSE); },
  // 11 sweat smile
  (r) => { r(5, 5, 2, 3); r(13, 5, 2, 3); r(7, 11, 6, 1); r(6, 10); r(13, 10); r(17, 3, 1, 1, BLUE); r(16, 4, 3, 2, BLUE); },
  // 12 angry
  (r) => { r(4, 4, 2, 1); r(6, 5, 2, 1); r(14, 4, 2, 1); r(12, 5, 2, 1); r(5, 6, 2, 2); r(13, 6, 2, 2); r(7, 11, 6, 1); r(6, 12); r(13, 12); },
  // 13 crying
  (r) => { r(4, 6, 3, 1); r(13, 6, 3, 1); r(5, 7, 1, 5, BLUE); r(14, 7, 1, 5, BLUE); r(8, 11, 4, 1); r(7, 12); r(12, 12); },
  // 14 dizzy x x
  (r) => { for (const x of [4, 12]) { r(x, 4); r(x + 3, 4); r(x + 1, 5, 2, 2); r(x, 7); r(x + 3, 7); } r(6, 11); r(7, 12); r(8, 11); r(9, 12); r(10, 11); r(11, 12); r(12, 11); r(13, 12); },
  // 15 mustache
  (r) => { r(5, 5, 2, 2); r(13, 5, 2, 2); r(5, 10, 10, 2); r(4, 11, 1, 2); r(15, 11, 1, 2); r(9, 9, 2, 1); },
  // 16 uwu
  (r) => { for (const x of [4, 12]) { r(x, 5, 1, 2); r(x + 1, 7, 2, 1); r(x + 3, 5, 1, 2); } r(8, 11); r(9, 12); r(10, 11); r(11, 12); r(12, 11); r(3, 9, 2, 1, ROSE); r(15, 9, 2, 1, ROSE); },
  // 17 smirk
  (r) => { r(4, 6, 3, 1); r(13, 6, 3, 1); r(5, 7, 2, 1); r(14, 7, 2, 1); r(8, 11, 5, 1); r(13, 10); },
  // 18 robot
  (r) => { r(4, 5, 3, 3, TEAL); r(13, 5, 3, 3, TEAL); r(6, 11, 8, 2); for (let i = 0; i < 4; i++) r(7 + i * 2, 11, 1, 2, TEAL); },
  // 19 shocked
  (r) => { for (const x of [3, 12]) { r(x, 4, 5, 5, WHITE); r(x + 2, 6, 2, 2); } r(8, 11, 4, 3); r(9, 12, 2, 1, ROSE); },
  // 20 kiss
  (r) => { for (const x of [5, 13]) { r(x, 6); r(x + 1, 5); r(x + 2, 6); } r(9, 11, 2, 2, ROSE); r(15, 10, 1, 1, ROSE); r(17, 10, 1, 1, ROSE); r(15, 11, 3, 1, ROSE); r(16, 12, 1, 1, ROSE); },
  // 21 blush
  (r) => { r(5, 5, 1, 3); r(14, 5, 1, 3); r(3, 9, 3, 1, ROSE); r(15, 9, 3, 1, ROSE); r(9, 11, 2, 1); },
  // 22 money eyes
  (r) => { for (const x of [4, 12]) { r(x, 4, 3, 1, GOLD); r(x, 5, 1, 1, GOLD); r(x, 6, 3, 1, GOLD); r(x + 2, 7, 1, 1, GOLD); r(x, 8, 3, 1, GOLD); r(x + 1, 3, 1, 7, GOLD); } r(6, 11, 8, 1); r(5, 10); r(14, 10); },
  // 23 thinking
  (r) => { r(4, 3, 3, 1); r(5, 5, 2, 2); r(13, 6, 2, 2); r(13, 5, 3, 1); r(8, 11, 5, 1); r(15, 12, 3, 2, "#c9772b"); },
];

const BODY_COLORS = ["#f08a3c", "#f39a45", "#e9783a", "#f5a24b", "#ec8241"];

type Hat = "none" | "top" | "cap" | "party" | "phones" | "beanie";

function faceTexture(i: number) {
  const W = 160;
  const H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const r: Px = (x, y, w = 1, h = 1, col = INK) => {
    g.fillStyle = col;
    g.fillRect(x * 8, y * 8, w * 8, h * 8);
  };
  FACES[i % FACES.length]!(r);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipMapLinearFilter;
  return t;
}

/** The three mascots: cool shades + top hat, nerd + cap, heart eyes + party hat. */
const PICKS: { face: number; hat: Hat }[] = [
  { face: 3, hat: "top" },
  { face: 4, hat: "cap" },
  { face: 7, hat: "party" },
];

export function Critters() {
  const count = PICKS.length;
  const { camera } = useThree();
  const holders = useRef<(THREE.Group | null)[]>([]);
  const bodies = useRef<(THREE.Group | null)[]>([]);
  const legs = useRef<(THREE.Mesh | null)[][]>([]);

  const geo = useMemo(
    () => ({
      body: new THREE.BoxGeometry(1.2, 1, 0.8),
      nub: new THREE.BoxGeometry(0.22, 0.34, 0.5),
      leg: new THREE.BoxGeometry(0.24, 0.34, 0.36),
      face: new THREE.PlaneGeometry(1.2, 0.96),
      stalk: new THREE.BoxGeometry(0.07, 0.3, 0.07),
      tip: new THREE.BoxGeometry(0.17, 0.17, 0.17),
      brim: new THREE.BoxGeometry(0.95, 0.07, 0.7),
      crown: new THREE.BoxGeometry(0.56, 0.48, 0.5),
      band: new THREE.BoxGeometry(0.58, 0.08, 0.52),
      capTop: new THREE.BoxGeometry(1.0, 0.24, 0.82),
      visor: new THREE.BoxGeometry(0.7, 0.06, 0.38),
      cone: new THREE.ConeGeometry(0.3, 0.6, 4),
      phone: new THREE.BoxGeometry(0.16, 0.42, 0.42),
      arc: new THREE.BoxGeometry(1.5, 0.09, 0.14),
      beanie: new THREE.BoxGeometry(1.08, 0.34, 0.86),
      pom: new THREE.BoxGeometry(0.2, 0.2, 0.2),
    }),
    [],
  );

  const mats = useMemo(() => {
    const ink = new THREE.MeshStandardMaterial({ color: "#16161c", roughness: 0.55, metalness: 0.2 });
    const white = new THREE.MeshStandardMaterial({ color: "#f3efe6", roughness: 0.6 });
    const party = new THREE.MeshStandardMaterial({ color: "#8b7bff", roughness: 0.45, emissive: "#8b7bff", emissiveIntensity: 0.25 });
    const beanie = new THREE.MeshStandardMaterial({ color: "#3ef2c8", roughness: 0.8 });
    const glow = new THREE.MeshStandardMaterial({ color: TEAL, emissive: TEAL, emissiveIntensity: 1.4 });
    const per = Array.from({ length: count }, (_, i) => {
      const body = new THREE.MeshStandardMaterial({
        color: BODY_COLORS[i % BODY_COLORS.length]!,
        roughness: 0.62,
        metalness: 0.05,
        emissive: "#ff7a1a",
        emissiveIntensity: 0.38,
      });
      const map = faceTexture(PICKS[i]!.face);
      const face = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      return { body, face, hat: PICKS[i]!.hat };
    });
    return { ink, white, party, beanie, glow, per };
  }, [count]);

  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      mats.per.forEach((p) => {
        p.body.dispose();
        p.face.map?.dispose();
        p.face.dispose();
      });
      [mats.ink, mats.white, mats.party, mats.beanie, mats.glow].forEach((m) => m.dispose());
    },
    [geo, mats],
  );

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const axis = useMemo(() => new THREE.Vector3(1, 0, 0), []);
  const spot = useMemo(() => new THREE.Vector3(), []);

  useFrame((s) => {
    const p = story.progress;
    const t = s.clock.elapsedTime;
    // they circle the core the whole way, growing a little once the gateway forms
    const show = 0.75 + band(p, 0.2, 0.3) * 0.25;
    for (let i = 0; i < count; i++) {
      const h = holders.current[i];
      const b = bodies.current[i];
      if (!h || !b) continue;
      h.visible = show > 0.01;
      if (!h.visible) continue;
      const a = (i / count) * Math.PI * 2 + t * 0.22;
      tmp.set(Math.cos(a) * 2.75, Math.sin(t * 0.5 + i * 2) * 0.35, Math.sin(a) * 2.75).applyAxisAngle(axis, 0.42);
      h.position.copy(tmp);
      // 07 Sign in: the three line up in front of the core and cheer
      const front = band(story.tail, 0.06, 0.26);
      if (front > 0) {
        spot.set((i - 1) * 1.05 + 0.3, -1.25, 2.1);
        h.position.lerp(spot, front);
      }
      h.quaternion.copy(camera.quaternion);
      h.scale.setScalar(0.34 * show);
      // hop, sway and a little head turn
      const ph = t * 3 + i * 1.3;
      const hop = Math.max(0, Math.sin(ph)) * (1 + band(story.tail, 0.06, 0.26) * 1.2);
      b.position.y = hop * 0.22;
      b.rotation.set(Math.sin(t * 0.8 + i) * 0.12, Math.sin(t * 0.6 + i * 2.3) * 0.55, Math.sin(ph) * 0.08);
      const l = legs.current[i];
      if (l) {
        l[0] && (l[0].position.y = -0.62 + Math.max(0, Math.sin(ph)) * 0.05);
        l[1] && (l[1].position.y = -0.62 + Math.max(0, -Math.sin(ph)) * 0.05);
      }
    }
  });

  return (
    <group>
      {mats.per.map((m, i) => (
        <group key={i} ref={(el) => void (holders.current[i] = el)}>
          <group ref={(el) => void (bodies.current[i] = el)}>
            <mesh geometry={geo.body} material={m.body} />
            <mesh geometry={geo.face} material={m.face} position={[0, 0, 0.401]} />
            <mesh geometry={geo.nub} material={m.body} position={[-0.7, 0.05, 0]} />
            <mesh geometry={geo.nub} material={m.body} position={[0.7, 0.05, 0]} />
            {[-0.32, 0.32].map((x, j) => (
              <mesh
                key={x}
                geometry={geo.leg}
                material={m.body}
                position={[x, -0.62, 0]}
                ref={(el) => {
                  legs.current[i] ??= [];
                  legs.current[i]![j] = el;
                }}
              />
            ))}
            <Hat kind={m.hat} geo={geo} mats={mats} />
          </group>
        </group>
      ))}
    </group>
  );
}

function Hat({
  kind,
  geo,
  mats,
}: {
  kind: Hat;
  geo: Record<string, THREE.BufferGeometry>;
  mats: { ink: THREE.Material; white: THREE.Material; party: THREE.Material; beanie: THREE.Material; glow: THREE.Material };
}) {
  switch (kind) {
    case "top":
      return (
        <group position={[0, 0.5, 0]}>
          <mesh geometry={geo.brim} material={mats.ink} position={[0, 0.035, 0]} />
          <mesh geometry={geo.crown} material={mats.ink} position={[0, 0.31, 0]} />
          <mesh geometry={geo.band} material={mats.white} position={[0, 0.13, 0]} />
        </group>
      );
    case "cap":
      return (
        <group position={[0, 0.5, 0]}>
          <mesh geometry={geo.capTop} material={mats.ink} position={[0, 0.12, -0.02]} />
          <mesh geometry={geo.visor} material={mats.ink} position={[0, 0.03, 0.55]} />
          <mesh geometry={geo.pom} material={mats.white} position={[0, 0.2, 0.42]} scale={[1.2, 0.5, 0.2]} />
        </group>
      );
    case "party":
      return (
        <group position={[0.15, 0.8, 0]} rotation={[0, Math.PI / 4, -0.2]}>
          <mesh geometry={geo.cone} material={mats.party} />
          <mesh geometry={geo.pom} material={mats.white} position={[0, 0.34, 0]} />
        </group>
      );
    case "phones":
      return (
        <group>
          <mesh geometry={geo.arc} material={mats.ink} position={[0, 0.58, 0]} />
          <mesh geometry={geo.phone} material={mats.ink} position={[-0.72, 0.38, 0]} />
          <mesh geometry={geo.phone} material={mats.ink} position={[0.72, 0.38, 0]} />
          <mesh geometry={geo.stalk} material={mats.ink} position={[0, 0.78, 0]} />
          <mesh geometry={geo.tip} material={mats.glow} position={[0, 0.96, 0]} />
        </group>
      );
    case "beanie":
      return (
        <group position={[0, 0.5, 0]}>
          <mesh geometry={geo.beanie} material={mats.beanie} position={[0, 0.12, 0]} />
          <mesh geometry={geo.pom} material={mats.white} position={[0, 0.38, 0]} />
        </group>
      );
    default:
      return (
        <group position={[0, 0.5, 0]}>
          <mesh geometry={geo.stalk} material={mats.ink} position={[0, 0.15, 0]} />
          <mesh geometry={geo.tip} material={mats.glow} position={[0, 0.34, 0]} />
        </group>
      );
  }
}

export const FACE_COUNT = FACES.length;

"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ProviderTokens, Sky } from "./cosmos";
import { AgentTokens } from "./agents3d";
import { Critters } from "./critters";
import { band, story } from "./story";

const AMBER = new THREE.Color("#ffb547");
const TEAL = new THREE.Color("#3ef2c8");
const VIOLET = new THREE.Color("#8b7bff");
const ROSE = new THREE.Color("#ff5d7a");
const BG_LIGHT = new THREE.Color("#f4f1ea");
const ALIAS_COLORS = ["#ff5d7a", "#ffb547", "#3ef2c8", "#8b7bff"];

const PROVIDERS = 22;
const AGENTS = 21;

/** Seeded RNG so server/client and reloads give the same chaos layout. */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function scatter(n: number, r: number, seed: number) {
  const rand = rng(seed);
  return Array.from({ length: n }, () => {
    const u = rand() * 2 - 1;
    const t = rand() * Math.PI * 2;
    const k = Math.cbrt(rand()) * r;
    const s = Math.sqrt(1 - u * u);
    return new THREE.Vector3(s * Math.cos(t) * k, u * k * 0.7, s * Math.sin(t) * k);
  });
}

function ring(n: number, r: number, tilt = 0, phase = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + phase;
    const v = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    v.applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
    return v;
  });
}

/* ---------------------------------------------------------------- core */

const coreVertex = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  varying vec3 vNormal;
  varying float vNoise;
  // cheap 3D value noise
  float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 x){
    vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  void main(){
    float n = noise(normal*2.2 + uTime*0.35);
    vNoise = n;
    vec3 p = position + normal * (n - 0.5) * (0.18 + 0.35*uEnergy);
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);
  }
`;
const coreFragment = /* glsl */ `
  uniform vec3 uA; uniform vec3 uB; uniform float uEnergy; uniform float uLight;
  varying vec3 vNormal; varying float vNoise;
  void main(){
    float fres = pow(1.0 - abs(dot(vNormal, vec3(0,0,1))), 2.2);
    vec3 col = mix(uA, uB, smoothstep(0.25, 0.8, vNoise));
    col += fres * mix(vec3(0.4), uB, 0.6) * (0.7 + uEnergy);
    col *= 0.55 + 0.6*uEnergy;
    // on the light theme lift the core so it reads as glowing glass, not a dark lump
    col = mix(col, mix(col, vec3(1.0), 0.35) * 1.15, uLight);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function Core({ light }: { light: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.LineSegments>(null);
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uEnergy: { value: 0 }, uLight: { value: 0 }, uA: { value: AMBER.clone() }, uB: { value: TEAL.clone() } }),
    [],
  );
  uniforms.uLight.value = light ? 1 : 0;
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.75, 1)), []);

  useFrame((s, dt) => {
    const p = story.progress;
    const form = band(p, 0.14, 0.3); // gateway forms out of the maze
    const energy = 0.25 + band(p, 0.62, 0.86) * 0.75 + story.pulse * 0.6 + band(story.tail, 0.08, 0.3) * 0.5;
    uniforms.uTime.value += dt;
    uniforms.uEnergy.value = THREE.MathUtils.lerp(uniforms.uEnergy.value, energy, 0.08);
    const scale = 0.15 + form * 0.85;
    if (mesh.current) {
      mesh.current.scale.setScalar(scale);
      mesh.current.rotation.y += dt * 0.25;
    }
    if (shell.current) {
      shell.current.scale.setScalar(scale * (1 + Math.sin(s.clock.elapsedTime * 1.4) * 0.03));
      shell.current.rotation.x -= dt * 0.12;
      shell.current.rotation.y += dt * 0.18;
      (shell.current.material as THREE.LineBasicMaterial).opacity = 0.15 + form * 0.45;
    }
  });

  return (
    <group>
      <mesh ref={mesh}>
        <icosahedronGeometry args={[1.05, 48]} />
        <shaderMaterial vertexShader={coreVertex} fragmentShader={coreFragment} uniforms={uniforms} />
      </mesh>
      <lineSegments ref={shell} geometry={edges}>
        <lineBasicMaterial color={TEAL} transparent opacity={0.3} />
      </lineSegments>
    </group>
  );
}

/* ---------------------------------------------------------------- nodes */

function Nodes({ count, kind }: { count: number; kind: "provider" | "agent" }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const chaos = useMemo(() => scatter(count, 7.5, kind === "provider" ? 7 : 19), [count, kind]);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const color = kind === "provider" ? TEAL : AMBER;

  useFrame((s) => {
    const p = story.progress;
    const t = s.clock.elapsedTime;
    const order = band(p, 0.16, 0.34);
    const m = ref.current;
    if (!m) return;
    if (kind === "provider") {
      const spread = 3.4 + band(p, 0.36, 0.48) * 1.6 - band(p, 0.64, 0.74) * 0.6;
      const tilt = 0.18 + band(p, 0.36, 0.5) * 0.25;
      const orbit = ring(count, spread, tilt, t * 0.12);
      for (let i = 0; i < count; i++) {
        tmp.position.lerpVectors(chaos[i]!, orbit[i]!, order);
        tmp.position.y += Math.sin(t * 0.9 + i) * 0.08 * (1 - order) + Math.sin(t + i * 1.7) * 0.04;
        const sc = 0.16 + band(p, 0.36, 0.44) * 0.08 + (i % 3 === 0 ? 0.03 : 0);
        tmp.scale.setScalar(sc);
        tmp.rotation.set(t * 0.4 + i, t * 0.3, 0);
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      }
    } else {
      const show = Math.max(1 - order, band(p, 0.62, 0.72)); // visible as chaos, then again as agents
      const orbit = ring(count, 6.6, -0.34, -t * 0.07);
      const toRing = band(p, 0.62, 0.74);
      for (let i = 0; i < count; i++) {
        const from = chaos[i]!.clone().multiplyScalar(1 + order * 1.6);
        tmp.position.lerpVectors(from, orbit[i]!, toRing);
        tmp.scale.setScalar(0.17 * show);
        tmp.rotation.set(t * 0.5 + i, t * 0.2 + i, 0);
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      }
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      {kind === "provider" ? <octahedronGeometry args={[1, 0]} /> : <boxGeometry args={[1.2, 1.2, 1.2]} />}
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} roughness={0.35} metalness={0.2} />
    </instancedMesh>
  );
}

/* ---------------------------------------------------------------- maze: tangled settings.json wires */

function Maze() {
  const ref = useRef<THREE.Group>(null);
  const curves = useMemo(() => {
    const rand = rng(42);
    return Array.from({ length: 26 }, () => {
      const pts = Array.from(
        { length: 6 },
        () => new THREE.Vector3((rand() - 0.5) * 13, (rand() - 0.5) * 7, (rand() - 0.5) * 9),
      );
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.018, 5, false);
    });
  }, []);
  useFrame((s, dt) => {
    const p = story.progress;
    const vis = band(p, 0.02, 0.1) * (1 - band(p, 0.17, 0.27));
    const g = ref.current;
    if (!g) return;
    g.visible = vis > 0.01;
    g.rotation.y += dt * 0.05;
    g.scale.setScalar(1 - band(p, 0.17, 0.27) * 0.9);
    g.children.forEach((c, i) => {
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = vis * (0.35 + 0.35 * Math.sin(s.clock.elapsedTime * 2 + i));
    });
  });
  return (
    <group ref={ref}>
      {curves.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={i % 4 === 0 ? ROSE : i % 3 === 0 ? VIOLET : "#5a6180"} transparent opacity={0} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------------------------------------------------------------- aliases: Opus / Sonnet / Haiku / Fable rings */

function AliasRings() {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame((s) => {
    const p = story.progress;
    const vis = band(p, 0.48, 0.56) * (1 - band(p, 0.66, 0.74) * 0.75);
    const t = s.clock.elapsedTime;
    refs.current.forEach((m, i) => {
      if (!m) return;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = vis * 0.85;
      m.visible = vis > 0.01;
      m.rotation.x = Math.PI / 2 + Math.sin(t * 0.3 + i) * 0.35 + i * 0.32;
      m.rotation.y = t * (0.12 + i * 0.05) + i;
      m.scale.setScalar(1.9 + i * 0.32 + (1 - vis) * 1.5);
    });
  });
  return (
    <group>
      {ALIAS_COLORS.map((c, i) => (
        <mesh key={c} ref={(el) => void (refs.current[i] = el)}>
          <torusGeometry args={[1, 0.012, 8, 160]} />
          <meshBasicMaterial color={c} transparent opacity={0} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------------------------------------------------------------- packets: requests flowing agent -> core -> provider */

function Packets({ count, light = false }: { count: number; light?: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const { positions, colors, seeds } = useMemo(() => {
    const rand = rng(7);
    return {
      positions: new Float32Array(count * 3),
      colors: new Float32Array(count * 3),
      seeds: Array.from({ length: count }, () => ({
        a: Math.floor(rand() * AGENTS),
        p: Math.floor(rand() * PROVIDERS),
        o: rand(),
        s: 0.12 + rand() * 0.18,
      })),
    };
  }, [count]);
  const c = useMemo(() => new THREE.Color(), []);

  useFrame((s) => {
    const p = story.progress;
    const vis = band(p, 0.66, 0.74);
    const translate = band(p, 0.78, 0.86); // after the proxy chapter, packets change colour at the core
    const t = s.clock.elapsedTime;
    const agents = ring(AGENTS, 6.6, -0.34, -t * 0.07);
    const provs = ring(PROVIDERS, 3.4 + 1.6 - 0.6, 0.43, t * 0.12);
    for (let i = 0; i < count; i++) {
      const sd = seeds[i]!;
      const u = (t * sd.s + sd.o) % 1;
      const A = agents[sd.a]!;
      const P = provs[sd.p]!;
      let x: number, y: number, z: number;
      if (u < 0.5) {
        const k = u / 0.5;
        const e = k * k;
        x = A.x * (1 - e);
        y = A.y * (1 - e) + Math.sin(k * Math.PI) * 0.6;
        z = A.z * (1 - e);
        c.copy(AMBER);
      } else {
        const k = (u - 0.5) / 0.5;
        const e = 1 - (1 - k) * (1 - k);
        x = P.x * e;
        y = P.y * e - Math.sin(k * Math.PI) * 0.4;
        z = P.z * e;
        c.copy(AMBER).lerp(TEAL, translate);
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      if (light) c.lerp(BG_LIGHT, 1 - vis);
      else c.multiplyScalar(vis);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const g = ref.current?.geometry;
    if (g) {
      g.attributes.position!.needsUpdate = true;
      g.attributes.color!.needsUpdate = true;
    }
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial key={String(light)} size={light ? 0.08 : 0.07} vertexColors transparent depthWrite={false} blending={light ? THREE.NormalBlending : THREE.AdditiveBlending} />
    </points>
  );
}

/* ---------------------------------------------------------------- dust */

function Dust({ count }: { count: number }) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const rand = rng(99);
    const a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      a[i * 3] = (rand() - 0.5) * 60;
      a[i * 3 + 1] = (rand() - 0.5) * 40;
      a[i * 3 + 2] = (rand() - 0.5) * 60;
    }
    return a;
  }, [count]);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.01;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.045} color="#6b7194" transparent opacity={0.6} depthWrite={false} />
    </points>
  );
}

/* ---------------------------------------------------------------- 07 handshake pulses / 08 team rings */

function Pulses() {
  const { camera } = useThree();
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const c = useMemo(() => new THREE.Color(), []);
  useFrame((s) => {
    const tl = story.tail;
    const on = band(tl, 0.08, 0.25);
    const team = band(tl, 0.45, 0.65);
    const t = s.clock.elapsedTime;
    refs.current.forEach((m, i) => {
      if (!m) return;
      m.visible = on > 0.01;
      if (!m.visible) return;
      const k = (t * 0.55 + i / 3) % 1;
      m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(1.3 + k * 3.2);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = on * (1 - k) * 0.7;
      mat.color.copy(c.copy(TEAL).lerp(VIOLET, team));
    });
  });
  return (
    <group>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(el) => void (refs.current[i] = el)}>
          <torusGeometry args={[1, 0.018, 8, 128]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------------------------------------------------------------- camera rig */

const KEYS: { at: number; pos: [number, number, number]; look: [number, number, number] }[] = [
  { at: 0.0, pos: [0, 1.2, 15], look: [0, 0, 0] },
  { at: 0.12, pos: [6, 2.5, 9], look: [0, 0, 0] },
  { at: 0.26, pos: [0, 0.6, 7.5], look: [0, 0, 0] },
  { at: 0.4, pos: [-5.5, 4.2, 7.5], look: [0, 0, 0] },
  { at: 0.54, pos: [0, 7.5, 5.5], look: [0, 0, 0] },
  { at: 0.68, pos: [8.5, 3, 9], look: [0, 0, 0] },
  { at: 0.82, pos: [2.2, 0.8, 6], look: [0, 0, 0] },
  { at: 1.0, pos: [0, 2, 17], look: [0, 0, 0] },
];

function Rig() {
  const { camera } = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const p = story.progress;
    let i = 0;
    while (i < KEYS.length - 2 && p > KEYS[i + 1]!.at) i++;
    const k0 = KEYS[i]!;
    const k1 = KEYS[i + 1]!;
    const t = band(p, k0.at, k1.at);
    target.lerpVectors(a.set(...k0.pos), b.set(...k1.pos), t);
    look.lerpVectors(a.set(...k0.look), b.set(...k1.look), t);
    // 07 Sign in / 08 Teams: frame the core beside each text card
    const tl = story.tail;
    if (tl > 0) {
      const s1 = band(tl, 0.0, 0.25);
      const s2 = band(tl, 0.45, 0.7);
      // on narrow screens the card covers the width, so keep the core centred
      const side = (camera as THREE.PerspectiveCamera).aspect < 1 ? 0 : 1;
      target.lerp(a.set(-1.2 * side, 1.2, side ? 9 : 11).lerp(b.set(1.6 * side, 3, 12), s2), s1 + (1 - s1) * s2);
      look.lerp(a.set(-2.4 * side, 0, 0).lerp(b.set(2.6 * side, 0.3, -0.8), s2), s1 + (1 - s1) * s2);
    }
    target.x += story.pointer.x * 0.9;
    target.y += story.pointer.y * 0.6;
    camera.position.lerp(target, 0.06);
    camera.lookAt(look);
  });
  return null;
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.35} />
      <pointLight position={[0, 0, 0]} intensity={30} color={AMBER} distance={14} />
      <pointLight position={[6, 6, 6]} intensity={40} color={TEAL} distance={30} />
      <pointLight position={[-8, -4, -6]} intensity={30} color={VIOLET} distance={30} />
    </>
  );
}

const BG = { dark: "#06070b", light: "#f4f1ea" } as const;

/** Repaint clear color and fog when the site theme changes. */
function ThemeSync({ theme }: { theme: "dark" | "light" }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    gl.setClearColor(BG[theme]);
    scene.fog = new THREE.FogExp2(BG[theme], theme === "light" ? 0.03 : 0.035);
  }, [gl, scene, theme]);
  return null;
}

const providerChaos = scatter(PROVIDERS, 7.5, 7);
const agentChaos = scatter(AGENTS, 7.5, 19);

export default function Experience({ theme = "dark" }: { theme?: "dark" | "light" }) {
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches;

  useEffect(() => {
    const target = { x: 0, y: 0 };
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      target.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    const tick = () => {
      story.pointer.x += (target.x - story.pointer.x) * 0.05;
      story.pointer.y += (target.y - story.pointer.y) * 0.05;
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    tick();
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <Canvas
      dpr={[1, mobile ? 1.5 : 2]}
      camera={{ position: [0, 1.2, 15], fov: 42, near: 0.1, far: 200 }}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
    >
      <ThemeSync theme={theme} />
      <Sky light={theme === "light"} mobile={mobile} />
      <Lights />
      <Rig />
      <Dust count={mobile ? 300 : 800} />
      <Maze />
      <Core light={theme === "light"} />
      <ProviderTokens chaos={providerChaos} />
      <AgentTokens chaos={agentChaos} />
      <Critters />
      <Pulses />
      <AliasRings />
      <Packets count={mobile ? 260 : 700} light={theme === "light"} />
    </Canvas>
  );
}

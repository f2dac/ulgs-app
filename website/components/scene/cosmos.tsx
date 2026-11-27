"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { band, story } from "./story";

/* ------------------------------------------------------------------ sky: stars, galaxies, nebulae */

const skyVertex = /* glsl */ `
  void main(){ gl_Position = vec4(position.xy, 0.9999, 1.0); }
`;

const skyFragment = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec2 uRes;
  uniform vec2 uOffset;
  uniform float uLight;
  uniform float uSeed;
  uniform vec4 uGal[3];     // xy position, size, rotation
  uniform vec3 uGalCol[3];
  uniform vec3 uBg;

  float hash21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y);
  }
  float fbm(vec2 p){
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < OCTAVES; i++){ v += a*noise(p); p = p*2.03 + 17.1; a *= 0.5; }
    return v;
  }
  vec3 palette(float t){ return 0.55 + 0.45*cos(6.28318*(t + vec3(0.0, 0.33, 0.67))); }

  void main(){
    vec2 uv = (gl_FragCoord.xy - 0.5*uRes) / uRes.y + uOffset;

    // nebula: domain-warped fbm, colours cycle slowly through the palette
    float t = uTime*0.02;
    vec2 q = vec2(fbm(uv*1.3 + uSeed), fbm(uv*1.3 + vec2(5.2, 1.3) + uSeed));
    float n = fbm(uv*1.1 + 1.9*q + vec2(t, -t*0.7));
    float mask = smoothstep(0.3, 0.85, n);
    float hue = uTime*0.012 + uSeed*0.07;
    vec3 c1 = palette(hue + q.x*0.5);
    vec3 c2 = palette(hue + 0.42 + q.y*0.5);
    vec3 neb = mix(c1, c2, smoothstep(0.2, 0.8, q.y)) * mask;

    // stars: three layers, each cell may hold one twinkling star
    vec3 stars = vec3(0.0);
    for (int l = 0; l < 3; l++){
      float fl = float(l);
      float sc = 55.0 + fl*65.0;
      vec2 g = uv*sc + fl*13.1 + uOffset*fl*8.0;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h = hash21(id + fl*7.0);
      if (h > 0.86){
        vec2 o = vec2(hash21(id + 1.3), hash21(id + 7.7)) - 0.5;
        float d = length(f - o*0.6);
        float tw = 0.55 + 0.45*sin(uTime*(0.8 + h*3.5) + h*60.0);
        float size = 0.045 + 0.06*hash21(id + 9.1);
        float s = smoothstep(size, 0.0, d) * tw * (1.0 - fl*0.22);
        // the brightest get a small cross glint
        float glint = h > 0.985 ? (smoothstep(0.02, 0.0, abs(f.x - o.x*0.6)) + smoothstep(0.02, 0.0, abs(f.y - o.y*0.6))) * smoothstep(0.45, 0.0, d) * 0.6 * tw : 0.0;
        vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.84, 0.66), hash21(id + 3.1));
        stars += tint * (s + glint);
      }
    }

    // galaxies: tilted log-spiral discs at random spots
    vec3 gal = vec3(0.0);
    for (int i = 0; i < 3; i++){
      vec4 G = uGal[i];
      vec2 p = uv - G.xy;
      float c = cos(G.w), s = sin(G.w);
      p = mat2(c, -s, s, c) * p;
      p.y /= 0.42;
      float r = length(p) / G.z;
      float th = atan(p.y, p.x);
      float arms = 0.5 + 0.5*sin(2.0*th - log(r + 0.001)*5.5 + uTime*0.04 + float(i));
      float disc = exp(-r*2.6) * pow(arms, 2.0) * (1.0 + 0.6*noise(p*30.0/G.z));
      float core = exp(-r*r*40.0);
      gal += uGalCol[i]*disc*0.55 + vec3(1.0, 0.92, 0.8)*core*0.9;
    }

    vec3 dark = uBg + neb*neb*0.42 + stars + gal*0.6;
    // light theme: pastel washes and faint ink specks instead of glowing points
    vec3 light = uBg + (neb - 0.45)*mask*0.16 - stars*0.18 + (gal - 0.2*length(gal))*0.12;
    gl_FragColor = vec4(mix(dark, light, uLight), 1.0);
  }
`;

function randomGalaxies() {
  const r = Math.random;
  const hues = ["#8b7bff", "#3ef2c8", "#ff5d7a", "#ffb547", "#5fb4ff"];
  return Array.from({ length: 3 }, (_, i) => {
    // keep them away from the centre where the core sits
    const side = i % 2 ? 1 : -1;
    return {
      pos: new THREE.Vector4(side * (0.35 + r() * 0.5), (r() - 0.5) * 0.8, 0.08 + r() * 0.09, r() * Math.PI),
      col: new THREE.Color(hues[Math.floor(r() * hues.length)]!),
    };
  });
}

export function Sky({ light, mobile }: { light: boolean; mobile: boolean }) {
  const { gl } = useThree();
  const uniforms = useMemo(() => {
    const gals = randomGalaxies();
    return {
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uOffset: { value: new THREE.Vector2() },
      uLight: { value: 0 },
      uSeed: { value: Math.random() * 100 },
      uGal: { value: gals.map((g) => g.pos) },
      uGalCol: { value: gals.map((g) => g.col) },
      uBg: { value: new THREE.Color("#06070b") },
    };
  }, []);
  const size = useMemo(() => new THREE.Vector2(), []);

  useEffect(() => {
    uniforms.uLight.value = light ? 1 : 0;
    uniforms.uBg.value.set(light ? "#f4f1ea" : "#06070b");
  }, [light, uniforms]);

  useFrame((_, dt) => {
    uniforms.uTime.value += dt;
    gl.getDrawingBufferSize(size);
    uniforms.uRes.value.copy(size);
    // slow parallax with the pointer and the story
    uniforms.uOffset.value.set(story.pointer.x * 0.03 + story.progress * 0.25, story.pointer.y * 0.02 - story.progress * 0.08);
  });

  return (
    <mesh frustumCulled={false} renderOrder={-1000}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        vertexShader={skyVertex}
        fragmentShader={skyFragment}
        uniforms={uniforms}
        defines={{ OCTAVES: mobile ? 3 : 5 }}
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  );
}

/* ------------------------------------------------------------------ provider tokens */

/**
 * Stylised monogram coins in each provider's brand colour. These are our own marks that
 * name the provider, not copies of their logos.
 */
const TOKENS: { name: string; mark: string; bg: string; fg?: string }[] = [
  { name: "LLMGateway", mark: "LG", bg: "#3ef2c8", fg: "#06070b" },
  { name: "OpenRouter", mark: "OR", bg: "#6467f2" },
  { name: "Anthropic", mark: "A", bg: "#d97757" },
  { name: "OpenAI", mark: "AI", bg: "#10a37f" },
  { name: "Gemini", mark: "✦", bg: "#4285f4" },
  { name: "Z.AI", mark: "Z", bg: "#2b5cff" },
  { name: "DeepSeek", mark: "DS", bg: "#4d6bfe" },
  { name: "Qwen", mark: "Q", bg: "#615ced" },
  { name: "MiniMax", mark: "MM", bg: "#f23f5d" },
  { name: "Kimi", mark: "K", bg: "#16181d" },
  { name: "Kimi Code", mark: "K›", bg: "#2a2d36" },
  { name: "NVIDIA", mark: "NV", bg: "#76b900", fg: "#0b0f05" },
  { name: "Groq", mark: "gq", bg: "#f55036" },
  { name: "Cerebras", mark: "C", bg: "#f15a29" },
  { name: "xAI", mark: "x", bg: "#0d0d0f" },
  { name: "Mistral", mark: "M", bg: "#fa520f" },
  { name: "Together", mark: "T", bg: "#0f6fff" },
  { name: "Fireworks", mark: "FW", bg: "#6720ff" },
  { name: "Atlas Cloud", mark: "AC", bg: "#00a6e6" },
  { name: "OpenAI API", mark: "{ }", bg: "#8b7bff" },
  { name: "Ollama", mark: "ol", bg: "#f2f2f2", fg: "#111" },
  { name: "LM Studio", mark: "LM", bg: "#4f46e5" },
];

export type TokenSpec = { name: string; mark: string; bg: string; fg?: string };

export function faceTexture(t: TokenSpec, shape: "coin" | "tile" = "coin") {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const base = new THREE.Color(t.bg);
  const hi = base.clone().lerp(new THREE.Color("#ffffff"), 0.35).getStyle();
  const lo = base.clone().multiplyScalar(0.55).getStyle();
  const grad = g.createRadialGradient(S * 0.35, S * 0.3, S * 0.05, S / 2, S / 2, S * 0.55);
  grad.addColorStop(0, hi);
  grad.addColorStop(0.6, t.bg);
  grad.addColorStop(1, lo);
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // inner ring
  g.strokeStyle = "rgba(255,255,255,0.35)";
  g.lineWidth = 5;
  g.beginPath();
  if (shape === "tile") g.roundRect(S * 0.08, S * 0.08, S * 0.84, S * 0.84, S * 0.14);
  else g.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2);
  g.stroke();
  // monogram
  const fg = t.fg ?? "#ffffff";
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const big = t.mark.length > 2 ? 78 : t.mark.length === 2 ? 96 : 120;
  g.font = `800 ${big}px "Unbounded", "Manrope", system-ui, sans-serif`;
  g.shadowColor = "rgba(0,0,0,0.35)";
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  g.fillText(t.mark, S / 2, S * 0.46);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.font = `700 22px "Manrope", system-ui, sans-serif`;
  g.globalAlpha = 0.85;
  g.fillText(t.name.toUpperCase(), S / 2, S * 0.76);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (shape === "coin") {
    // cylinder cap UVs run sideways; turn the face upright
    tex.center.set(0.5, 0.5);
    tex.rotation = Math.PI / 2;
  }
  return tex;
}

function ringPoint(i: number, n: number, r: number, tilt: number, phase: number, out: THREE.Vector3) {
  const a = (i / n) * Math.PI * 2 + phase;
  out.set(Math.cos(a) * r, 0, Math.sin(a) * r);
  const y = out.y * Math.cos(tilt) - out.z * Math.sin(tilt);
  const z = out.y * Math.sin(tilt) + out.z * Math.cos(tilt);
  out.y = y;
  out.z = z;
  return out;
}

export function ProviderTokens({ chaos }: { chaos: THREE.Vector3[] }) {
  const { camera } = useThree();
  const holders = useRef<(THREE.Group | null)[]>([]);
  const coins = useRef<(THREE.Group | null)[]>([]);
  const n = TOKENS.length;
  const geo = useMemo(() => new THREE.CylinderGeometry(1, 1, 0.16, 48, 1), []);
  const rimGeo = useMemo(() => new THREE.TorusGeometry(1, 0.08, 10, 48), []);
  const mats = useMemo(
    () =>
      TOKENS.map((t) => {
        const map = faceTexture(t);
        const face = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.25 });
        const edge = new THREE.MeshStandardMaterial({ color: new THREE.Color(t.bg).multiplyScalar(0.7), metalness: 0.85, roughness: 0.28 });
        const rim = new THREE.MeshStandardMaterial({ color: "#d9dde8", metalness: 0.95, roughness: 0.2, emissive: new THREE.Color(t.bg), emissiveIntensity: 0.25 });
        return { face, edge, rim, list: [edge, face, face] };
      }),
    [],
  );
  useEffect(
    () => () => {
      mats.forEach((m) => {
        m.face.map?.dispose();
        m.face.dispose();
        m.edge.dispose();
        m.rim.dispose();
      });
      geo.dispose();
      rimGeo.dispose();
    },
    [mats, geo, rimGeo],
  );
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame((s) => {
    const p = story.progress;
    const t = s.clock.elapsedTime;
    const order = band(p, 0.16, 0.34);
    const spread = 3.4 + band(p, 0.36, 0.48) * 1.6 - band(p, 0.64, 0.74) * 0.6;
    const tilt = 0.18 + band(p, 0.36, 0.5) * 0.25;
    const size = 0.26 + band(p, 0.36, 0.44) * 0.1 - band(p, 0.5, 0.6) * 0.06;
    for (let i = 0; i < n; i++) {
      const h = holders.current[i];
      const c = coins.current[i];
      if (!h || !c) continue;
      ringPoint(i, n, spread, tilt, t * 0.12, tmp);
      h.position.lerpVectors(chaos[i]!, tmp, order);
      h.position.y += Math.sin(t * 0.9 + i) * 0.08 * (1 - order) + Math.sin(t + i * 1.7) * 0.05;
      // face the camera, then wobble and now and then flip so the coin reads as solid
      h.quaternion.copy(camera.quaternion);
      h.scale.setScalar(size * (1 - band(story.tail, 0.05, 0.3) * 0.35));
      const cycle = (t * 0.09 + i * 0.137) % 1;
      const flip = cycle > 0.9 ? ((cycle - 0.9) / 0.1) * Math.PI * 2 : 0;
      c.rotation.set(Math.PI / 2 + Math.sin(t * 0.7 + i) * 0.25, 0, Math.sin(t * 0.5 + i * 2.1) * 0.45 + flip);
    }
  });

  return (
    <group>
      {TOKENS.map((t, i) => (
        <group key={t.name} ref={(el) => void (holders.current[i] = el)}>
          <group ref={(el) => void (coins.current[i] = el)}>
            <mesh geometry={geo} material={mats[i]!.list} />
            <mesh geometry={rimGeo} material={mats[i]!.rim} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.08, 0]} />
            <mesh geometry={rimGeo} material={mats[i]!.rim} rotation={[Math.PI / 2, 0, 0]} position={[0, -0.08, 0]} />
          </group>
        </group>
      ))}
    </group>
  );
}

export const TOKEN_COUNT = TOKENS.length;

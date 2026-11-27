"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { faceTexture, type TokenSpec } from "./cosmos";
import { band, story } from "./story";

/**
 * The 21 coding agents as rounded 3D app tiles on the outer orbit. Our own monogram marks in
 * each agent's colours, not copies of their logos.
 */
const AGENT_TOKENS: TokenSpec[] = [
  { name: "Claude Code", mark: "CC", bg: "#d97757" },
  { name: "Claude Desktop", mark: "CD", bg: "#c4623e" },
  { name: "VS Code", mark: "VS", bg: "#0a78d4" },
  { name: "Codex CLI", mark: "Cx", bg: "#10a37f" },
  { name: "Gemini CLI", mark: "G›", bg: "#3d7cf0" },
  { name: "Qwen Code", mark: "Q›", bg: "#615ced" },
  { name: "OpenCode", mark: "oc", bg: "#18181c" },
  { name: "Kilo Code", mark: "K", bg: "#f5e85a", fg: "#16160a" },
  { name: "Crush", mark: "Cr", bg: "#e542b4" },
  { name: "Aider", mark: "ai", bg: "#1f9d55" },
  { name: "Goose", mark: "Gs", bg: "#2b2b31" },
  { name: "Continue", mark: "→", bg: "#2f6fea" },
  { name: "Cline", mark: "Cl", bg: "#7c3aed" },
  { name: "Zed", mark: "Z", bg: "#0751cf" },
  { name: "Copilot", mark: "CP", bg: "#8957e5" },
  { name: "Factory", mark: "FD", bg: "#f2711c" },
  { name: "Kimi CLI", mark: "K›", bg: "#25272e" },
  { name: "Mistral Vibe", mark: "MV", bg: "#fa520f" },
  { name: "pi", mark: "π", bg: "#3c3f4a" },
  { name: "Cursor", mark: "Cu", bg: "#0e0e12" },
  { name: "OpenHands", mark: "OH", bg: "#e2a93b", fg: "#1a1206" },
];

export const AGENT_TOKEN_COUNT = AGENT_TOKENS.length;

export function AgentTokens({ chaos }: { chaos: THREE.Vector3[] }) {
  const { camera } = useThree();
  const holders = useRef<(THREE.Group | null)[]>([]);
  const tiles = useRef<(THREE.Mesh | null)[]>([]);
  const n = AGENT_TOKENS.length;
  const geo = useMemo(() => new RoundedBoxGeometry(1.7, 1.7, 0.34, 4, 0.22), []);
  const mats = useMemo(
    () =>
      AGENT_TOKENS.map((t) => {
        const map = faceTexture(t, "tile");
        const face = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.2 });
        const side = new THREE.MeshStandardMaterial({ color: new THREE.Color(t.bg).multiplyScalar(0.75), metalness: 0.7, roughness: 0.3 });
        // box groups: +x, -x, +y, -y, +z (front), -z (back)
        return { face, side, list: [side, side, side, side, face, face] };
      }),
    [],
  );
  useEffect(
    () => () => {
      mats.forEach((m) => {
        m.face.map?.dispose();
        m.face.dispose();
        m.side.dispose();
      });
      geo.dispose();
    },
    [mats, geo],
  );
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const axis = useMemo(() => new THREE.Vector3(1, 0, 0), []);
  const grid = useMemo(() => new THREE.Vector3(), []);

  useFrame((s) => {
    const p = story.progress;
    const t = s.clock.elapsedTime;
    const order = band(p, 0.16, 0.34);
    const show = Math.max(1 - order, band(p, 0.62, 0.72));
    const toRing = band(p, 0.62, 0.74);
    for (let i = 0; i < n; i++) {
      const h = holders.current[i];
      const m = tiles.current[i];
      if (!h || !m) continue;
      h.visible = show > 0.01;
      if (!h.visible) continue;
      const a = (i / n) * Math.PI * 2 - t * 0.07;
      tmp.set(Math.cos(a) * 6.6, 0, Math.sin(a) * 6.6).applyAxisAngle(axis, -0.34);
      const from = chaos[i]!;
      const k = 1 + order * 1.6;
      h.position.set(from.x * k + (tmp.x - from.x * k) * toRing, from.y * k + (tmp.y - from.y * k) * toRing, from.z * k + (tmp.z - from.z * k) * toRing);
      h.position.y += Math.sin(t * 1.1 + i * 1.9) * 0.06;
      // 08 Teams: line up as a roster wall behind the core
      const roster = band(story.tail, 0.5, 0.72);
      if (roster > 0) {
        const col = i % 7;
        const row = Math.floor(i / 7);
        grid.set((col - 3) * 0.95 - 1.2, (1 - row) * 0.95 + 0.3, -2.2);
        h.position.lerp(grid, roster);
      }
      h.quaternion.copy(camera.quaternion);
      h.scale.setScalar(0.2 * show * (1 + band(story.tail, 0.5, 0.72) * 0.35));
      const cycle = (t * 0.08 + i * 0.173) % 1;
      const flip = cycle > 0.9 ? ((cycle - 0.9) / 0.1) * Math.PI * 2 : 0;
      const calm = 1 - band(story.tail, 0.5, 0.72) * 0.8;
      m.rotation.set(Math.sin(t * 0.6 + i) * 0.22 * calm, (Math.sin(t * 0.45 + i * 2.3) * 0.5 + flip) * calm, Math.sin(t * 0.3 + i) * 0.06 * calm);
    }
  });

  return (
    <group>
      {AGENT_TOKENS.map((t, i) => (
        <group key={t.name} ref={(el) => void (holders.current[i] = el)}>
          <mesh ref={(el) => void (tiles.current[i] = el)} geometry={geo} material={mats[i]!.list} />
        </group>
      ))}
    </group>
  );
}

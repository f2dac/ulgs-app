/** Shared, mutable story state. GSAP writes it on scroll; the 3D scene reads it every frame. */
export const story = {
  /** 0..1 over the whole story section. */
  progress: 0,
  /** Smoothed pointer, -1..1. */
  pointer: { x: 0, y: 0 },
  /** Pulse 0..1 set by GSAP on hover of CTAs. */
  pulse: 0,
  /** 0..1 over the Sign in (07) and Teams (08) chapters that follow the main story. */
  tail: 0,
};

/** Chapter boundaries on the 0..1 story timeline. */
export const CHAPTERS = [
  { id: "hero", at: 0 },
  { id: "maze", at: 0.1 },
  { id: "gateway", at: 0.24 },
  { id: "providers", at: 0.38 },
  { id: "aliases", at: 0.52 },
  { id: "agents", at: 0.66 },
  { id: "proxy", at: 0.8 },
  { id: "end", at: 0.94 },
] as const;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 0 before a, 1 after b, smooth in between. */
export const band = (p: number, a: number, b: number) => {
  const t = clamp01((p - a) / (b - a));
  return t * t * (3 - 2 * t);
};

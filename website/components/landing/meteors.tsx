"use client";
import { useEffect, useRef } from "react";

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  len: number;
  hue: number;
}

const HUES = [38, 166, 248, 350]; // amber, teal, violet, rose

/** Shooting stars that fly off the cursor in the direction it moves. Drawn on a 2D canvas above the 3D scene. */
export function Meteors({ light }: { light: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const lightRef = useRef(light);
  lightRef.current = light;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = ref.current!;
    const g = cv.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const meteors: Meteor[] = [];
    let last = { x: 0, y: 0, t: 0, has: false };
    let lastSpawn = 0;
    let raf = 0;
    let running = false;

    const resize = () => {
      cv.width = Math.floor(window.innerWidth * dpr);
      cv.height = Math.floor(window.innerHeight * dpr);
    };
    resize();

    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (last.has) {
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        const dt = Math.max(1, now - last.t);
        const speed = Math.hypot(dx, dy) / dt; // px per ms
        if (speed > 0.25 && now - lastSpawn > 45 && meteors.length < 40) {
          lastSpawn = now;
          const k = Math.min(1.6, speed);
          const n = speed > 1.2 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.35;
            const v = 6 + k * 7 + Math.random() * 3;
            const max = 38 + Math.random() * 22;
            meteors.push({
              x: e.clientX,
              y: e.clientY,
              vx: Math.cos(ang) * v,
              vy: Math.sin(ang) * v,
              life: max,
              max,
              len: 60 + k * 90 + Math.random() * 40,
              hue: HUES[Math.floor(Math.random() * HUES.length)]!,
            });
          }
          if (!running) start();
        }
      }
      last = { x: e.clientX, y: e.clientY, t: now, has: true };
    };

    const draw = () => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      const lt = lightRef.current;
      g.globalCompositeOperation = lt ? "source-over" : "lighter";
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i]!;
        m.x += m.vx;
        m.y += m.vy;
        m.vx *= 0.975;
        m.vy *= 0.975;
        m.life -= 1;
        if (m.life <= 0) {
          meteors.splice(i, 1);
          continue;
        }
        const a = m.life / m.max;
        const sp = Math.hypot(m.vx, m.vy) || 1;
        const tx = m.x - (m.vx / sp) * m.len * a;
        const ty = m.y - (m.vy / sp) * m.len * a;
        const grad = g.createLinearGradient(m.x, m.y, tx, ty);
        const l = lt ? 42 : 72;
        grad.addColorStop(0, `hsla(${m.hue}, 100%, ${lt ? 40 : 92}%, ${a})`);
        grad.addColorStop(0.25, `hsla(${m.hue}, 95%, ${l}%, ${a * 0.7})`);
        grad.addColorStop(1, `hsla(${m.hue}, 95%, ${l}%, 0)`);
        g.strokeStyle = grad;
        g.lineCap = "round";
        g.lineWidth = 2.2 * a + 0.4;
        g.beginPath();
        g.moveTo(m.x, m.y);
        g.lineTo(tx, ty);
        g.stroke();
        // glowing head
        const r = 6 * a + 1.5;
        const head = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, r * 2.4);
        head.addColorStop(0, `hsla(${m.hue}, 100%, ${lt ? 45 : 96}%, ${a})`);
        head.addColorStop(1, `hsla(${m.hue}, 100%, ${l}%, 0)`);
        g.fillStyle = head;
        g.beginPath();
        g.arc(m.x, m.y, r * 2.4, 0, Math.PI * 2);
        g.fill();
      }
      if (meteors.length) raf = requestAnimationFrame(draw);
      else {
        running = false;
        g.clearRect(0, 0, cv.width, cv.height);
      }
    };
    const start = () => {
      running = true;
      raf = requestAnimationFrame(draw);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-[1] h-full w-full" aria-hidden />;
}

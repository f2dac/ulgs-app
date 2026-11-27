"use client";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import { story } from "../scene/story";
import { AGENTS, ALIASES, PROVIDERS } from "./data";
import { Meteors } from "./meteors";
import { Pricing } from "./pricing";
import { Logo } from "../nav";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

const Experience = dynamic(() => import("../scene/experience"), { ssr: false });

/** Line masks clip Thai and Vietnamese marks above and below the line; give them room without moving the text. */
function roomForMarks(masks: Element[]) {
  for (const el of masks as HTMLElement[]) {
    el.style.padding = "0.14em 0 0.2em";
    el.style.margin = "-0.14em 0 -0.2em";
  }
}

const CHAPTER_KEYS = ["maze", "gateway", "providers", "aliases", "agents", "proxy", "signin", "teams"] as const;

/**
 * The canvas and smooth scrolling live here. The story content is keyed by language so that
 * GSAP SplitText, which rewrites the DOM, is reverted and rebuilt when the language changes.
 */
export function Landing() {
  const { locale } = useI18n();
  const { theme } = useTheme();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 });
    lenis.on("scroll", ScrollTrigger.update);
    const raf = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    // in-page anchors through Lenis
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href^='/#'], a[href^='#']") as HTMLAnchorElement | null;
      if (!a) return;
      const id = a.getAttribute("href")!.split("#")[1];
      const el = id && document.getElementById(id);
      if (el) {
        e.preventDefault();
        lenis.scrollTo(el, { offset: -40 });
      }
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      gsap.ticker.remove(raf);
      lenis.destroy();
    };
  }, []);

  return (
    <>
      <div className="fixed inset-0 z-0" aria-hidden>
        <Experience theme={theme} />
        <div id="scene-veil" className="pointer-events-none absolute inset-0 bg-ink opacity-0" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,color-mix(in_srgb,var(--color-ink)_75%,transparent)_100%)]" />
        <Meteors light={theme === "light"} />
      </div>
      <Story key={locale} />
    </>
  );
}

function Story() {
  const root = useRef<HTMLDivElement>(null);
  const [chapter, setChapter] = useState(-1);

  useGSAP(
    () => {
      // Whole story timeline drives the 3D scene.
      ScrollTrigger.create({
        trigger: "#story-root",
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        onUpdate: (self) => {
          story.progress = self.progress;
        },
      });

      // 07 Sign in + 08 Teams sit after the main story; give the scene its own progress for them
      ScrollTrigger.create({
        trigger: "#ch-signin",
        endTrigger: "#ch-teams",
        start: "top bottom",
        end: "bottom center",
        scrub: true,
        onUpdate: (self) => {
          story.tail = self.progress;
        },
      });

      gsap.to("#hud-bar", {
        scaleY: 1,
        ease: "none",
        scrollTrigger: { trigger: "#story", start: "top center", endTrigger: "#ch-teams", end: "bottom center", scrub: true },
      });

      // Hero intro
      const hero = SplitText.create("#hero-title", { type: "chars,lines", mask: "lines" });
      roomForMarks(hero.masks);
      gsap
        .timeline({ delay: 0.2 })
        .from(hero.chars, { yPercent: 120, rotate: 8, stagger: 0.025, duration: 1, ease: "expo.out" })
        .from(".hero-fade", { y: 24, opacity: 0, stagger: 0.08, duration: 0.8, ease: "power3.out" }, "-=0.6");

      gsap.to("#hero-inner", {
        yPercent: -30,
        opacity: 0,
        ease: "none",
        scrollTrigger: { trigger: "#hero", start: "top top", end: "bottom top", scrub: true },
      });

      // Chapter reveals
      gsap.utils.toArray<HTMLElement>(".chapter").forEach((el, i) => {
        const title = el.querySelector(".ch-title");
        const split = title ? SplitText.create(title, { type: "words,lines", mask: "lines" }) : null;
        if (split) roomForMarks(split.masks);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: el,
            start: "top 70%",
            end: "bottom 30%",
            toggleActions: "play reverse play reverse",
            onToggle: (self) => self.isActive && setChapter(i),
          },
        });
        if (split) tl.from(split.words, { yPercent: 110, stagger: 0.04, duration: 0.8, ease: "expo.out" });
        tl.from(el.querySelectorAll(".ch-fade"), { y: 30, opacity: 0, stagger: 0.07, duration: 0.6, ease: "power3.out" }, "-=0.5");
      });

      // Maze: settings.json lines glitch out of order, then snap into place
      gsap.from(".json-line", {
        x: () => gsap.utils.random(-120, 120),
        rotate: () => gsap.utils.random(-12, 12),
        opacity: 0.2,
        ease: "none",
        scrollTrigger: { trigger: "#ch-maze", start: "top 60%", end: "bottom 40%", scrub: 1 },
      });

      // Provider marquee speeds up with scroll velocity
      const marquees = gsap.utils.toArray<HTMLElement>(".marquee-track");
      marquees.forEach((m, i) => {
        const tween = gsap.to(m, { xPercent: i % 2 ? 50 : -50, repeat: -1, duration: 28, ease: "none" });
        ScrollTrigger.create({
          trigger: m,
          start: "top bottom",
          end: "bottom top",
          onUpdate: (self) => {
            gsap.to(tween, { timeScale: 1 + Math.min(Math.abs(self.getVelocity()) / 300, 6), duration: 0.2, overwrite: true });
            gsap.to(tween, { timeScale: 1, duration: 1.2, delay: 0.2 });
          },
        });
      });

      // Agents: tiles wire in
      gsap.from(".agent-tile", {
        opacity: 0,
        scale: 0.6,
        stagger: { each: 0.03, from: "center" },
        ease: "back.out(2)",
        scrollTrigger: { trigger: "#ch-agents", start: "top 55%" },
      });

      // Proxy: arrows draw
      gsap.from(".proxy-arrow", {
        scaleX: 0,
        transformOrigin: "left center",
        stagger: 0.15,
        scrollTrigger: { trigger: "#ch-proxy", start: "top 55%", end: "center 50%", scrub: 1 },
      });

      // Magnetic CTA buttons + scene pulse
      gsap.utils.toArray<HTMLElement>(".magnet").forEach((b) => {
        const xTo = gsap.quickTo(b, "x", { duration: 0.4, ease: "power3" });
        const yTo = gsap.quickTo(b, "y", { duration: 0.4, ease: "power3" });
        b.addEventListener("pointermove", (e) => {
          const r = b.getBoundingClientRect();
          xTo((e.clientX - r.left - r.width / 2) * 0.25);
          yTo((e.clientY - r.top - r.height / 2) * 0.35);
        });
        b.addEventListener("pointerenter", () => gsap.to(story, { pulse: 1, duration: 0.4 }));
        b.addEventListener("pointerleave", () => {
          xTo(0);
          yTo(0);
          gsap.to(story, { pulse: 0, duration: 0.8 });
        });
      });

      gsap.to("#hud", {
        autoAlpha: 0,
        scrollTrigger: { trigger: "#pricing", start: "top 80%", toggleActions: "play none none reverse" },
      });

      // Dim the scene when pricing takes over
      gsap.fromTo(
        "#scene-veil",
        { opacity: 0 },
        {
          opacity: 0.82,
          ease: "none",
          scrollTrigger: { trigger: "#pricing", start: "top bottom", end: "top 30%", scrub: true },
        },
      );
    },
    { scope: root },
  );

  return (
    <div ref={root}>
      <Hud chapter={chapter} />

      <div id="story-root" className="relative z-10">
        <Hero />
        <section id="story" className="relative">
          <Maze />
          <Gateway />
          <Providers />
          <Aliases />
          <Agents />
          <Proxy />
        </section>
        <div className="h-[15vh]" />
      </div>

      <div className="relative z-10">
        <SignIn />
        <Teams />
        <Pricing />
        <Footer />
      </div>
    </div>
  );
}

function Hud({ chapter }: { chapter: number }) {
  const { m } = useI18n();
  return (
    <aside id="hud" className="pointer-events-none fixed left-4 top-1/2 z-30 hidden -translate-y-1/2 lg:block" aria-hidden>
      <div className="flex items-stretch gap-3">
        <div className="relative w-px bg-line">
          <div id="hud-bar" className="absolute inset-0 origin-top scale-y-0 bg-amber" />
        </div>
        <ol className="space-y-4 font-mono text-[11px] uppercase tracking-widest">
          {CHAPTER_KEYS.map((k, i) => (
            <li key={k} className={`transition-colors duration-300 ${chapter === i ? "text-amber" : "text-mute/50"}`}>
              {String(i + 1).padStart(2, "0")}{" "}
              <span className={`transition-opacity ${chapter === i ? "opacity-100" : "opacity-0"}`}>{m.ch[k]}</span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}

function Hero() {
  const { m } = useI18n();
  return (
    <section id="hero" className="relative flex min-h-[100svh] items-center px-4">
      <div id="hero-inner" className="mx-auto w-full max-w-6xl pt-24">
        <p className="hero-fade mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-ink/60 px-3 py-1 font-mono text-xs text-mute">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal" /> {m.hero.badge}
        </p>
        <h1
          id="hero-title"
          className="font-display text-[clamp(2.8rem,9vw,8.5rem)] font-black leading-[0.95] tracking-[-0.04em]"
        >
          {m.hero.l1}
          <br />
          <span className="text-amber">{m.hero.l2a}</span> {m.hero.l2b}
        </h1>
        <p className="hero-fade mt-8 max-w-xl text-lg text-paper/80 sm:text-xl">{m.hero.sub}</p>
        <div className="hero-fade mt-10 flex flex-wrap items-center gap-3">
          <Link href="#pricing" className="magnet btn btn-amber text-base">
            {m.hero.buy}
          </Link>
          <Link href="/download" className="btn btn-ghost">
            <span className="h-1.5 w-1.5 rounded-full bg-teal" />
            {m.hero.trial}
          </Link>
        </div>
        <p className="hero-fade mt-3 text-sm text-mute">{m.hero.trialNote}</p>
        <div className="hero-fade mt-16 flex items-center gap-3 font-mono text-xs text-mute">
          <span className="inline-block h-8 w-5 rounded-full border border-mute/60 p-1">
            <span className="block h-2 w-full animate-bounce rounded-full bg-mute" />
          </span>
          {m.hero.scroll}
        </div>
      </div>
    </section>
  );
}

function Chapter({
  id,
  n,
  kicker,
  title,
  children,
  side = "left",
}: {
  id: string;
  n: string;
  kicker: string;
  title: React.ReactNode;
  children: React.ReactNode;
  side?: "left" | "right";
}) {
  return (
    <div id={id} className="chapter relative flex min-h-[150vh] items-center px-4">
      <div className={`mx-auto flex w-full max-w-6xl ${side === "right" ? "justify-end" : ""}`}>
        <div className="glass w-full max-w-xl rounded-[2rem] p-6 sm:p-9">
          <p className="ch-fade mb-4 font-mono text-xs uppercase tracking-[0.25em] text-mute">
            <span className="text-amber">{n}</span> · {kicker}
          </p>
          <h2 className="ch-title font-display text-[clamp(1.9rem,4.4vw,3.4rem)] font-extrabold leading-[1.05] tracking-tight">
            {title}
          </h2>
          <div className="mt-6 space-y-5 text-paper/80">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Maze() {
  const lines = [
    '"env": {',
    '  "ANTHROPIC_BASE_URL": "https://…",',
    '  "ANTHROPIC_AUTH_TOKEN": "sk-…",',
    '  "ANTHROPIC_DEFAULT_OPUS_MODEL": "?",',
    '  "ANTHROPIC_DEFAULT_SONNET_MODEL": "?",',
    '  "ANTHROPIC_SMALL_FAST_MODEL": "?"',
    "},",
    '"modelPicker": { "availableModels": [ … ] }',
  ];
  const { m } = useI18n();
  return (
    <Chapter id="ch-maze" n="01" kicker={m.ch.maze} title={m.maze.title}>
      <p className="ch-fade">{m.maze.body}</p>
      <pre className="ch-fade overflow-hidden rounded-2xl border border-line bg-ink/80 p-4 font-mono text-[12px] leading-6 text-mute sm:text-[13px]">
        {lines.map((l, i) => (
          <div key={i} className={`json-line whitespace-pre ${l.includes("?") ? "text-rose" : ""}`}>
            {l}
          </div>
        ))}
      </pre>
    </Chapter>
  );
}

function Gateway() {
  const { m } = useI18n();
  const g = m.gateway;
  return (
    <Chapter id="ch-gateway" n="02" kicker={m.ch.gateway} side="right" title={g.title}>
      <p className="ch-fade">{g.body}</p>
      <div className="ch-fade grid grid-cols-3 gap-3 text-center">
        {[
          [g.s1a, g.s1b],
          [g.s2a, g.s2b],
          [g.s3a, g.s3b],
        ].map(([a, b]) => (
          <div key={a} className="rounded-2xl border border-line p-3">
            <div className="font-display text-base font-bold text-teal sm:text-lg">{a}</div>
            <div className="text-xs text-mute">{b}</div>
          </div>
        ))}
      </div>
    </Chapter>
  );
}

function Providers() {
  const { m } = useI18n();
  const half = Math.ceil(PROVIDERS.length / 2);
  const rows = [PROVIDERS.slice(0, half), PROVIDERS.slice(half)];
  return (
    <div id="ch-providers" className="chapter relative flex min-h-[150vh] flex-col justify-center gap-10">
      <div className="mx-auto w-full max-w-6xl px-4">
        <div className="glass max-w-xl rounded-[2rem] p-6 sm:p-9">
          <p className="ch-fade mb-4 font-mono text-xs uppercase tracking-[0.25em] text-mute">
            <span className="text-amber">03</span> · {m.ch.providers}
          </p>
          <h2 className="ch-title font-display text-[clamp(1.9rem,4.4vw,3.4rem)] font-extrabold leading-[1.05] tracking-tight">
            {m.providers.title}
          </h2>
          <p className="ch-fade mt-6 text-paper/80">{m.providers.body}</p>
        </div>
      </div>
      <div className="space-y-3 overflow-hidden py-2" aria-label="Supported providers">
        {rows.map((row, r) => (
          <div key={r} className="flex w-max">
            <div className="marquee-track flex gap-3 pr-3" style={{ transform: r ? "translateX(-50%)" : undefined }}>
              {[...row, ...row, ...row, ...row].map((p, i) => (
                <span
                  key={i}
                  className="whitespace-nowrap rounded-full border border-line bg-ink/70 px-5 py-2.5 font-display text-sm font-semibold sm:text-base"
                >
                  <span className={`mr-2 inline-block h-2 w-2 rounded-full ${i % 3 ? "bg-teal" : "bg-violet"}`} />
                  {p}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Aliases() {
  const { m } = useI18n();
  const [pick, setPick] = useState([0, 0, 0, 0]);
  return (
    <Chapter id="ch-aliases" n="04" kicker={m.ch.aliases} side="right" title={m.aliases.title}>
      <p className="ch-fade">{m.aliases.body}</p>
      <ul className="ch-fade space-y-2">
        {ALIASES.map((a, i) => (
          <li key={a.alias}>
            <button
              onClick={() => setPick((p) => p.map((v, j) => (j === i ? (v + 1) % a.choices.length : v)))}
              className="group flex w-full items-center justify-between rounded-2xl border border-line bg-ink/60 px-4 py-3 text-left transition-colors hover:border-paper/40"
            >
              <span className="flex items-center gap-3 font-display font-bold">
                <span className="h-3 w-3 rounded-full" style={{ background: a.color, boxShadow: `0 0 14px ${a.color}` }} />
                {a.alias}
              </span>
              <span className="flex items-center gap-2 font-mono text-sm">
                <span className="text-mute">→</span>
                <span key={pick[i]} className="animate-[fadein_.35s_ease]" style={{ color: a.color }}>
                  {a.choices[pick[i]!]}
                </span>
                <span className="text-mute transition-transform group-hover:rotate-180">↻</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <style>{`@keyframes fadein{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}`}</style>
    </Chapter>
  );
}

function Agents() {
  const { m } = useI18n();
  return (
    <Chapter id="ch-agents" n="05" kicker={m.ch.agents} title={m.agents.title}>
      <p className="ch-fade">{m.agents.body}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {AGENTS.map((a) => (
          <div
            key={a}
            className="agent-tile truncate rounded-xl border border-line bg-ink/70 px-3 py-2 text-sm font-semibold"
            title={a}
          >
            <span className="mr-2 inline-block h-1.5 w-1.5 rounded-sm bg-amber align-middle" />
            {a}
          </div>
        ))}
      </div>
    </Chapter>
  );
}

function Proxy() {
  const { m } = useI18n();
  return (
    <Chapter id="ch-proxy" n="06" kicker={m.ch.proxy} side="right" title={m.proxy.title}>
      <p className="ch-fade">{m.proxy.body}</p>
      <div className="ch-fade grid gap-3 font-mono text-[12px] sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        <pre className="overflow-x-auto rounded-2xl border border-amber/40 bg-ink/80 p-3 text-amber">{`POST /v1/messages
{ "model": "opus",
  "system": "…",
  "tools": [ … ] }`}</pre>
        <div className="flex flex-col items-center gap-1 text-mute">
          <span className="proxy-arrow block h-px w-16 bg-gradient-to-r from-amber to-teal" />
          <span className="text-[10px] uppercase tracking-widest">ulgs proxy</span>
          <span className="proxy-arrow block h-px w-16 bg-gradient-to-r from-teal to-amber" />
        </div>
        <pre className="overflow-x-auto rounded-2xl border border-teal/40 bg-ink/80 p-3 text-teal">{`POST /v1/chat/completions
{ "model": "qwen3-coder",
  "messages": [ … ],
  "tools": [ … ] }`}</pre>
      </div>
    </Chapter>
  );
}

function Footer() {
  const { m } = useI18n();
  return (
    <footer className="relative border-t border-line bg-ink px-4 py-14">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Logo className="text-2xl" />
          <p className="mt-3 max-w-sm text-sm text-mute">{m.footer.tag}</p>
        </div>
        <nav className="flex flex-wrap gap-6 text-sm text-mute">
          <Link href="/#pricing" className="hover:text-paper">{m.nav.pricing}</Link>
          <Link href="/download" className="hover:text-paper">{m.nav.download}</Link>
          <Link href="/account" className="hover:text-paper">{m.nav.account}</Link>
          <Link href="/docs/app-api" className="hover:text-paper">{m.footer.api}</Link>
        </nav>
        <p className="text-xs text-mute" suppressHydrationWarning>
          © {new Date().getFullYear()} ULGS - Universal LLM Gateway Switcher, A.I. MACHINE CO., LTD.
        </p>
      </div>
    </footer>
  );
}

/** Scroll-driven stage 0..steps for the small product demos in chapters 07 and 08. */
function useScrollStage(id: string, steps: number) {
  const [stage, setStage] = useState(0);
  useGSAP(() => {
    ScrollTrigger.create({
      trigger: `#${id}`,
      start: "top 65%",
      end: "center 35%",
      onUpdate: (self) => setStage(Math.min(steps, Math.floor(self.progress * (steps + 1)))),
      onLeave: () => setStage(steps),
    });
  });
  return stage;
}

function SignIn() {
  const { m } = useI18n();
  const stage = useScrollStage("ch-signin", 3);
  const steps = [m.signin.s1, m.signin.s2, m.signin.s3];
  return (
    <Chapter id="ch-signin" n="07" kicker={m.ch.signin} title={m.signin.title}>
      <p className="ch-fade">{m.signin.body}</p>
      <ol className="ch-fade space-y-2">
        {steps.map((t, i) => (
          <li
            key={i}
            className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors duration-500 ${stage > i ? "border-teal/60 text-paper" : "border-line text-mute"}`}
          >
            <span
              className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-mono text-xs transition-colors duration-500 ${stage > i ? "bg-teal text-on-accent" : "border border-line"}`}
            >
              {stage > i ? "✓" : i + 1}
            </span>
            {t}
          </li>
        ))}
      </ol>
      <div className="ch-fade grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-ink/80 p-4">
          <div className="mb-3 flex gap-1.5" aria-hidden>
            <span className="h-2 w-2 rounded-full bg-rose/70" />
            <span className="h-2 w-2 rounded-full bg-amber/70" />
            <span className="h-2 w-2 rounded-full bg-teal/70" />
          </div>
          <div className="font-mono text-[11px] uppercase tracking-widest text-mute">ULGS</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-[0.2em] text-amber">K7QP-M2XD</div>
          <div className="mt-3 flex items-center gap-2 text-xs text-mute">
            <span className={`h-2 w-2 rounded-full ${stage >= 3 ? "bg-teal shadow-[0_0_10px_var(--color-teal)]" : "animate-pulse bg-mute"}`} />
            {stage >= 3 ? m.signin.approved : "…"}
          </div>
        </div>
        <div className={`rounded-2xl border bg-ink/80 p-4 transition-all duration-500 ${stage >= 1 ? "border-teal/50 opacity-100" : "translate-y-3 border-line opacity-40"}`}>
          <div className="truncate rounded-full border border-line px-3 py-1 font-mono text-[11px] text-mute">ulgs.app/link?code=K7QP-M2XD</div>
          <div className="mt-3 font-mono text-lg tracking-[0.2em]">K7QP-M2XD</div>
          <div className={`btn mt-3 w-full !py-2 text-sm transition-colors duration-500 ${stage >= 2 ? "btn-teal" : "btn-ghost"}`}>
            {stage >= 2 ? `✓ ${m.signin.approve}` : m.signin.approve}
          </div>
        </div>
      </div>
    </Chapter>
  );
}

function Teams() {
  const { m } = useI18n();
  const stage = useScrollStage("ch-teams", 4);
  const emails = ["mai@studio.dev", "ken@studio.dev", "lena@studio.dev"];
  return (
    <Chapter id="ch-teams" n="08" kicker={m.ch.teams} side="right" title={m.teams.title}>
      <p className="ch-fade">{m.teams.body}</p>
      <div className="ch-fade rounded-2xl border border-line bg-ink/80 p-4">
        <div className="flex gap-2">
          <div className="field flex-1 !py-2 font-mono text-sm text-mute">{m.account.emailPh}</div>
          <span className="btn btn-teal !px-4 !py-2 text-sm">{m.teams.add}</span>
        </div>
        <ul className="mt-3 space-y-1.5 font-mono text-sm">
          <li className="flex items-center justify-between rounded-xl px-3 py-2">
            <span>you@studio.dev</span>
            <span className="rounded-full border border-amber/50 px-2 text-[10px] uppercase tracking-widest text-amber">{m.teams.you}</span>
          </li>
          {emails.map((e, i) => {
            const shown = stage > i;
            const removed = i === 2 && stage >= 4;
            return (
              <li
                key={e}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 transition-all duration-500 ${shown ? "border-line opacity-100" : "-translate-x-4 border-transparent opacity-0"} ${removed ? "line-through opacity-40" : ""}`}
              >
                <span>{e}</span>
                <span className={`h-2 w-2 rounded-full ${removed ? "bg-rose" : "bg-teal"}`} />
              </li>
            );
          })}
        </ul>
      </div>
    </Chapter>
  );
}

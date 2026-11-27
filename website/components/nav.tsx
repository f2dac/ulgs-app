"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./auth";
import { useCart } from "./cart";
import { Flag } from "./flags";
import { useI18n } from "./i18n";
import { useTheme } from "./theme";
import { LOCALES } from "@/lib/i18n";
import { cadenceText, planName } from "@/lib/i18n/plan-text";
import { PLANS, formatUsd } from "@/lib/plans";

const NAME = [
  ["U", "niversal"],
  ["L", "LM"],
  ["G", "ateway"],
  ["S", "witcher"],
] as const;

/** ULGS wordmark. On hover the letters unfold into "Universal LLM Gateway Switcher". */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`logo-host inline-flex items-center gap-2 font-display font-black tracking-tight ${className}`}>
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden className="logo-mark shrink-0">
        <circle cx="16" cy="16" r="5" fill="#ffb547" />
        <circle cx="16" cy="16" r="11" fill="none" stroke="#3ef2c8" strokeWidth="1.6" strokeDasharray="3 3.4" />
        <circle cx="27" cy="16" r="2.2" fill="#3ef2c8" />
        <circle cx="5" cy="16" r="2.2" fill="#8b7bff" />
      </svg>
      <span className="relative inline-block">
        <span className="sr-only">ULGS</span>
        {/* reserves the width of "ULGS" so the header doesn't shift when it unfolds */}
        <span className="invisible" aria-hidden>
          ULGS
        </span>
        <span className="logo-word absolute left-0 top-0 whitespace-nowrap" aria-hidden>
          {NAME.map(([head, rest], i) => (
            <span key={head} className="logo-part" style={{ "--i": i } as React.CSSProperties}>
              {head}
              <span className="logo-rest">
                {rest}
                {i < NAME.length - 1 ? "\u00a0" : ""}
              </span>
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

export function Nav() {
  const { user, signOut } = useAuth();
  const cart = useCart();
  const path = usePathname();
  const { m } = useI18n();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${scrolled || path !== "/" ? "py-2" : "py-4"}`}
      >
        <nav
          className={`mx-auto flex max-w-6xl items-center justify-between rounded-full px-4 py-2 sm:px-5 ${scrolled || path !== "/" ? "glass" : ""}`}
          style={{ marginInline: "max(16px, calc((100vw - 72rem) / 2))" }}
        >
          <Link href="/" className="text-lg" aria-label="ULGS home">
            <Logo />
          </Link>
          <div className="nav-center hidden items-center gap-6 text-sm text-mute transition-opacity duration-300 lg:flex">
            <Link href="/#story" className="hover:text-paper">
              {m.nav.how}
            </Link>
            <Link href="/#pricing" className="hover:text-paper">
              {m.nav.pricing}
            </Link>
            <Link href="/download" className="hover:text-paper">
              {m.nav.download}
            </Link>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <LanguageMenu />
            <ThemeToggle />
            <button
              onClick={() => cart.setOpen(true)}
              className="relative rounded-full p-2 hover:bg-ink-3"
              aria-label={`${m.nav.cart} (${cart.count})`}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
                <circle cx="10" cy="20" r="1.3" />
                <circle cx="17" cy="20" r="1.3" />
              </svg>
              {cart.count > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-amber px-1 text-[11px] font-bold text-on-accent">
                  {cart.count}
                </span>
              )}
            </button>
            {user ? (
              <>
                <Link href="/account" className="btn btn-ghost !px-3 !py-2 text-sm sm:!px-4">
                  {m.nav.account}
                </Link>
                <button onClick={() => signOut()} className="hidden text-sm text-mute hover:text-paper xl:block">
                  {m.nav.signOut}
                </button>
              </>
            ) : (
              <Link href={`/login?next=${encodeURIComponent(path === "/login" ? "/account" : path)}`} className="btn btn-ghost !px-3 !py-2 text-sm whitespace-nowrap sm:!px-4">
                {m.nav.signIn}
              </Link>
            )}
          </div>
        </nav>
      </header>
      <CartDrawer />
    </>
  );
}

function LanguageMenu() {
  const { locale, setLocale, m } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const current = LOCALES.find((l) => l.id === locale)!;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold hover:bg-ink-3"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${m.nav.language}: ${current.label}`}
      >
        <Flag locale={locale} />
        <span className="hidden font-mono sm:inline">{current.short}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" className={`hidden text-mute transition-transform sm:block ${open ? "rotate-180" : ""}`} aria-hidden>
          <path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={m.nav.language}
          className="glass fixed inset-x-4 top-[4.5rem] z-[80] grid max-h-[70vh] grid-cols-2 gap-0.5 overflow-y-auto overscroll-contain rounded-2xl p-1.5 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[30rem]"
        >
          {LOCALES.map((l) => (
            <li key={l.id}>
              <button
                role="option"
                aria-selected={l.id === locale}
                onClick={() => {
                  setLocale(l.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-ink-3 ${l.id === locale ? "bg-ink-3 text-amber" : ""}`}
              >
                <Flag locale={l.id} />
                <span lang={l.bcp} className="min-w-0 flex-1 truncate">{l.label}</span>
                <span className="font-mono text-[10px] text-mute">{l.short}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const { m } = useI18n();
  return (
    <button onClick={toggle} className="rounded-full p-2 hover:bg-ink-3" aria-label={m.nav.theme} title={m.nav.theme}>
      {theme === "dark" ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z" />
        </svg>
      )}
    </button>
  );
}

function CartDrawer() {
  const cart = useCart();
  const router = useRouter();
  const { m } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cart.setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cart]);

  return (
    <div className={`fixed inset-0 z-[70] ${cart.open ? "" : "pointer-events-none"}`} aria-hidden={!cart.open}>
      <div
        className={`absolute inset-0 bg-black/60 transition-opacity ${cart.open ? "opacity-100" : "opacity-0"}`}
        onClick={() => cart.setOpen(false)}
      />
      <aside
        className={`glass absolute right-0 top-0 flex h-full w-full max-w-md flex-col p-6 transition-transform duration-300 ${cart.open ? "translate-x-0" : "translate-x-full"}`}
        role="dialog"
        aria-label={m.drawer.title}
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">{m.drawer.title}</h2>
          <button onClick={() => cart.setOpen(false)} className="kbd">
            esc
          </button>
        </div>
        {cart.items.length === 0 ? (
          <p className="text-mute">{m.drawer.empty}</p>
        ) : (
          <ul className="flex-1 space-y-3 overflow-y-auto">
            {cart.items.map((i) => {
              const p = PLANS[i.planId];
              return (
                <li key={i.planId} className="rounded-2xl border border-line p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-bold">{planName(m, p.id)}</div>
                      <div className="text-sm text-mute">
                        {formatUsd(p.amount)} {cadenceText(m, p)}
                      </div>
                    </div>
                    <button onClick={() => cart.remove(i.planId)} className="text-sm text-mute hover:text-rose">
                      {m.drawer.remove}
                    </button>
                  </div>
                  {p.allowQuantity && (
                    <div className="mt-3 flex items-center gap-3 text-sm">
                      <span className="text-mute">{m.drawer.licenses}</span>
                      <button className="kbd" onClick={() => cart.setQuantity(i.planId, i.quantity - 1)} aria-label={m.cart.fewer}>
                        −
                      </button>
                      <span className="w-5 text-center font-mono">{i.quantity}</span>
                      <button className="kbd" onClick={() => cart.setQuantity(i.planId, i.quantity + 1)} aria-label={m.cart.more}>
                        +
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-6 border-t border-line pt-4">
          <div className="mb-4 flex justify-between font-bold">
            <span>{m.drawer.due}</span>
            <span className="font-mono">{formatUsd(cart.subtotal)}</span>
          </div>
          <button
            className="btn btn-amber w-full"
            disabled={!cart.items.length}
            onClick={() => {
              cart.setOpen(false);
              router.push("/cart");
            }}
          >
            {m.drawer.review}
          </button>
        </div>
      </aside>
    </div>
  );
}

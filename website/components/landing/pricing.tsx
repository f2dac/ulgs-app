"use client";
import Link from "next/link";
import { useState } from "react";
import { useCart } from "../cart";
import { useI18n } from "../i18n";
import { PLANS, formatUsd, type PlanId } from "@/lib/plans";

export function Pricing() {
  const cart = useCart();
  const { m } = useI18n();
  const t = m.pricing;
  const [yearly, setYearly] = useState(true);
  const ent = PLANS[yearly ? "enterprise-yearly" : "enterprise-monthly"];
  const personal = PLANS.personal;

  const add = (id: PlanId) => cart.add(id);

  return (
    <section id="pricing" className="relative px-4 py-28">
      <div className="mx-auto max-w-6xl">
        <p className="mb-4 font-mono text-xs uppercase tracking-[0.25em] text-mute">
          <span className="text-amber">09</span> · {m.ch.pricing}
        </p>
        <h2 className="font-display text-[clamp(2.2rem,6vw,5rem)] font-black leading-[0.95] tracking-tight">
          {t.h1a} <span className="text-amber">$11</span>.
          <br />
          <span className="wire-text">{t.h1b}</span>
        </h2>

        <div className="mt-12 flex flex-col gap-5 rounded-[2rem] border border-teal/40 bg-ink-2 p-6 shadow-[0_0_80px_-40px_var(--color-teal)] sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="flex items-start gap-4">
            <span className="mt-1 grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-teal/50 font-display text-xl font-black text-teal">
              3d
            </span>
            <div>
              <h3 className="font-display text-xl font-bold sm:text-2xl">{t.trialTitle}</h3>
              <p className="mt-1 max-w-xl text-paper/75">{t.trialBody}</p>
            </div>
          </div>
          <Link href="/download" className="btn btn-teal shrink-0">
            {t.trialCta}
          </Link>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Personal */}
          <article className="relative overflow-hidden rounded-[2rem] border border-amber/50 bg-ink-2 p-8 shadow-[0_0_80px_-30px_#ffb547]">
            <div className="mb-4 inline-block rounded-full bg-amber px-3 py-1 text-xs font-bold text-on-accent sm:absolute sm:right-6 sm:top-6 sm:mb-0">
              {t.deal}
            </div>
            <h3 className="font-display text-2xl font-bold">{t.personalName}</h3>
            <p className="mt-1 text-mute">{t.personalTag}</p>
            <div className="mt-8 flex items-end gap-2">
              <span className="font-display text-7xl font-black tracking-tight">{formatUsd(personal.amount)}</span>
              <span className="mb-3 text-mute">{t.oneTime}</span>
            </div>
            <ul className="mt-8 space-y-3">
              {t.personalF.map((f) => (
                <li key={f} className="flex gap-3">
                  <Tick color="var(--color-amber)" />
                  {f}
                </li>
              ))}
            </ul>
            <button onClick={() => add("personal")} className="magnet btn btn-amber mt-10 w-full text-base">
              {t.add}
            </button>
            <p className="mt-3 text-center text-xs text-mute">{t.friends}</p>
          </article>

          {/* Enterprise */}
          <article className="relative overflow-hidden rounded-[2rem] border border-teal/40 bg-ink-2 p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-2xl font-bold">{t.entName}</h3>
                <p className="mt-1 text-mute">{t.entTag}</p>
              </div>
              <div role="radiogroup" aria-label={`${t.monthly} / ${t.yearly}`} className="flex rounded-full border border-line p-1 text-sm">
                {[
                  [t.monthly, false],
                  [t.yearly, true],
                ].map(([l, v]) => (
                  <button
                    key={String(l)}
                    role="radio"
                    aria-checked={yearly === v}
                    onClick={() => setYearly(v as boolean)}
                    className={`rounded-full px-3 py-1.5 font-semibold transition-colors ${yearly === v ? "bg-teal text-on-accent" : "text-mute hover:text-paper"}`}
                  >
                    {l as string}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-8 flex items-end gap-2">
              <span className="font-display text-7xl font-black tracking-tight">{formatUsd(ent.amount)}</span>
              <span className="mb-3 text-mute">{yearly ? t.perYear : t.perMonth}</span>
              {yearly && (
                <span className="mb-3 ml-2 rounded-full border border-teal/50 px-2 py-0.5 text-xs text-teal">{t.free2}</span>
              )}
            </div>
            <ul className="mt-8 space-y-3">
              {t.entF.map((f) => (
                <li key={f} className="flex gap-3">
                  <Tick color="var(--color-teal)" />
                  {f}
                </li>
              ))}
            </ul>
            <button onClick={() => add(ent.id)} className="magnet btn btn-teal mt-10 w-full text-base">
              {t.add}
            </button>
            <p className="mt-3 text-center text-xs text-mute">{yearly ? t.billedY : t.billedM}</p>
          </article>
        </div>

        <div className="mt-24 grid gap-10 lg:grid-cols-[1fr_2fr]">
          <h3 className="font-display text-3xl font-bold">{t.questions}</h3>
          <div className="divide-y divide-line border-y border-line">
            {t.faq.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                  {q}
                  <span className="text-mute transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-paper/75">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Tick({ color }: { color: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" className="mt-0.5 shrink-0" aria-hidden>
      <circle cx="10" cy="10" r="9" fill="none" stroke={color} strokeOpacity=".5" />
      <path d="M6 10.2l2.6 2.6L14 7.4" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

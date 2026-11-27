"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "@/components/auth";
import { useCart } from "@/components/cart";
import { PageShell } from "@/components/page-shell";
import { useI18n } from "@/components/i18n";
import { cadenceText, planName } from "@/lib/i18n/plan-text";
import { PLANS, formatUsd } from "@/lib/plans";

export default function CartPage() {
  return (
    <Suspense>
      <Cart />
    </Suspense>
  );
}

function Cart() {
  const cart = useCart();
  const auth = useAuth();
  const { m, f } = useI18n();
  const c = m.cart;
  const router = useRouter();
  const canceled = useSearchParams().get("checkout") === "canceled";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const recurring = cart.items.find((i) => PLANS[i.planId].cadence !== "once");

  async function checkout() {
    if (!auth.user) {
      router.push("/login?next=/cart");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await auth.authedFetch("/api/checkout", {
        method: "POST",
        body: JSON.stringify({ items: cart.items }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? "Checkout failed");
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed");
      setBusy(false);
    }
  }

  return (
    <PageShell kicker={c.kicker} title={c.title}>
      {canceled && (
        <p className="mb-6 rounded-2xl border border-line p-4 text-mute">{c.canceled}</p>
      )}
      {cart.items.length === 0 ? (
        <div className="glass rounded-[2rem] p-8">
          <p className="text-mute">{c.empty}</p>
          <Link href="/#pricing" className="btn btn-amber mt-6">
            {c.seePlans}
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <ul className="space-y-3">
            {cart.items.map((i) => {
              const p = PLANS[i.planId];
              return (
                <li key={i.planId} className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
                  <div>
                    <div className="font-display text-xl font-bold">{planName(m, p.id)}</div>
                    <div className="text-sm text-mute">
                      {p.maxActiveClients ? c.oneClient : c.unlimited} · {formatUsd(p.amount)} {cadenceText(m, p)}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {p.allowQuantity && (
                      <div className="flex items-center gap-2">
                        <button className="kbd" onClick={() => cart.setQuantity(i.planId, i.quantity - 1)} aria-label={c.fewer}>
                          −
                        </button>
                        <span className="w-6 text-center font-mono">{i.quantity}</span>
                        <button className="kbd" onClick={() => cart.setQuantity(i.planId, i.quantity + 1)} aria-label={c.more}>
                          +
                        </button>
                      </div>
                    )}
                    <span className="w-20 text-right font-mono font-bold">{formatUsd(p.amount * i.quantity)}</span>
                    <button onClick={() => cart.remove(i.planId)} className="text-sm text-mute hover:text-rose">
                      {m.drawer.remove}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <aside className="glass h-fit rounded-3xl p-6">
            <div className="flex justify-between text-lg font-bold">
              <span>{m.drawer.due}</span>
              <span className="font-mono">{formatUsd(cart.subtotal)}</span>
            </div>
            {recurring && (
              <p className="mt-2 text-sm text-mute">
                {f(c.then, { price: formatUsd(PLANS[recurring.planId].amount), cadence: cadenceText(m, PLANS[recurring.planId]) })}
              </p>
            )}
            {cart.items.some((i) => i.planId === "personal" && i.quantity > 1) && (
              <p className="mt-2 text-sm text-mute">{c.assign}</p>
            )}
            <p className="mt-2 text-sm text-mute">{c.taxes}</p>
            {error && <p className="mt-4 text-sm text-rose" role="alert">{error}</p>}
            <button onClick={checkout} disabled={busy} className="btn btn-amber mt-6 w-full">
              {busy ? c.opening : auth.user ? c.pay : c.signIn}
            </button>
            <p className="mt-3 text-center text-xs text-mute">
              {c.processed}
              {process.env.NEXT_PUBLIC_STRIPE_TEST_MODE === "1" && ` ${c.test}`}
            </p>
          </aside>
        </div>
      )}
    </PageShell>
  );
}

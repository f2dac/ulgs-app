"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth";
import { useCart } from "@/components/cart";
import { useI18n } from "@/components/i18n";
import { PageShell } from "@/components/page-shell";
import { planName } from "@/lib/i18n/plan-text";
import type { PlanId } from "@/lib/plans";

interface Device {
  deviceId: string;
  name: string;
  platform: string;
  lastSeen: string;
  online: boolean;
  appVersion: string;
}
interface OwnedLicense {
  key: string;
  tier: "personal" | "enterprise";
  planId: PlanId;
  status: string;
  entitled: boolean;
  memberEmails: string[];
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  createdAt: string | null;
  hasSubscription: boolean;
}
interface Entitlement {
  tier: "enterprise" | "personal" | "trial" | "none";
  maxActiveClients: number | null;
  via: { licenseKey: string; planId: PlanId; ownerEmail: string | null; own: boolean } | null;
  trial: { startedAt: string | null; endsAt: string | null; active: boolean; used: boolean };
}
interface AccountData {
  entitlement: Entitlement;
  devices: Device[];
  licenses: OwnedLicense[];
  memberOf: { tier: string; planId: PlanId; ownerEmail: string | null }[];
  emailVerified: boolean;
  hasBilling: boolean;
}

export default function AccountPage() {
  return (
    <Suspense>
      <Account />
    </Suspense>
  );
}

function Account() {
  const auth = useAuth();
  const cart = useCart();
  const { m, f } = useI18n();
  const a = m.account;
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<AccountData | null>(null);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const confirmed = useRef(false);

  const load = useCallback(async () => {
    const res = await auth.authedFetch("/api/account");
    const d = await res.json();
    if (!res.ok) throw new Error(d.error ?? a.loadError);
    setData(d);
  }, [auth, a.loadError]);

  useEffect(() => {
    if (auth.ready && !auth.user) router.replace("/login?next=/account");
  }, [auth.ready, auth.user, router]);

  useEffect(() => {
    if (!auth.user) return;
    const sessionId = params.get("session_id");
    (async () => {
      try {
        await auth.refreshUser();
        if (sessionId && !confirmed.current) {
          confirmed.current = true;
          setBanner(a.paying);
          const r = await auth.authedFetch("/api/checkout/confirm", { method: "POST", body: JSON.stringify({ sessionId }) });
          if (r.ok) {
            cart.clear();
            setBanner(a.done);
          } else setBanner(a.pending);
          router.replace("/account");
        }
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : a.loadError);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user]);

  async function portal() {
    const r = await auth.authedFetch("/api/portal", { method: "POST" });
    const d = await r.json();
    if (d.url) window.location.assign(d.url);
    else setError(d.error ?? a.loadError);
  }

  async function releaseDevice(deviceId: string) {
    await auth.authedFetch("/api/account/release", { method: "POST", body: JSON.stringify({ deviceId }) });
    await load();
  }

  async function members(key: string, email: string, action: "add" | "remove") {
    const r = await auth.authedFetch("/api/account/members", { method: "POST", body: JSON.stringify({ key, email, action }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error ?? a.loadError);
    await load();
  }

  if (!auth.user) return <PageShell title={a.kicker}>{null}</PageShell>;
  const name = auth.user.displayName?.split(" ")[0] ?? auth.user.email?.split("@")[0] ?? "";

  return (
    <PageShell kicker={a.kicker} title={f(a.hi, { name })}>
      {banner && <p className="mb-6 rounded-2xl border border-teal/50 bg-teal/10 p-4 text-teal">{banner}</p>}
      {error && <p className="mb-6 rounded-2xl border border-rose/50 p-4 text-rose">{error}</p>}

      <div className="mb-8 flex flex-wrap items-center gap-3">
        <span className="text-sm text-mute">{auth.user.email}</span>
        {data?.hasBilling && (
          <button onClick={portal} className="btn btn-ghost !py-2 text-sm">
            {a.billing}
          </button>
        )}
        <Link href="/download" className="btn btn-ghost !py-2 text-sm">
          {a.download}
        </Link>
      </div>

      {data && !data.emailVerified && auth.user.email && <VerifyBanner />}

      {data === null ? (
        <div className="glass h-40 animate-pulse rounded-[2rem]" />
      ) : (
        <div className="space-y-6">
          <AccessCard data={data} />
          <Computers devices={data.devices} onRelease={releaseDevice} />
          {data.licenses.length > 0 && (
            <section>
              <h2 className="mb-3 mt-10 font-mono text-xs uppercase tracking-[0.2em] text-mute">{a.purchases}</h2>
              <div className="space-y-6">
                {data.licenses.map((l) => (
                  <PurchaseCard key={l.key} l={l} onManage={portal} onMembers={members} myEmail={auth.user!.email ?? ""} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </PageShell>
  );
}

function VerifyBanner() {
  const auth = useAuth();
  const { m } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber/50 bg-amber/10 p-4">
      <p className="text-sm">{m.account.verify}</p>
      <button
        className="btn btn-ghost !py-1.5 text-sm"
        disabled={sent}
        onClick={async () => {
          await auth.sendVerification().catch(() => {});
          setSent(true);
        }}
      >
        {sent ? m.account.sent : m.account.resend}
      </button>
    </div>
  );
}

function AccessCard({ data }: { data: AccountData }) {
  const { m, f, bcp } = useI18n();
  const a = m.account;
  const e = data.entitlement;
  const tierLabel = { enterprise: a.tierEnterprise, personal: a.tierPersonal, trial: a.tierTrial, none: a.tierNone }[e.tier];
  const tone = e.tier === "none" ? "border-rose/40" : e.tier === "trial" ? "border-teal/40" : "border-amber/40";
  const date = (iso: string) => new Date(iso).toLocaleString(bcp, { dateStyle: "medium", timeStyle: "short" });

  return (
    <article className={`glass rounded-[2rem] p-6 sm:p-8 ${tone}`}>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-mute">{a.access}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h2 className="font-display text-3xl font-black">{tierLabel}</h2>
        {e.maxActiveClients !== 0 && (
          <span className="rounded-full border border-line px-3 py-1 text-xs text-mute">
            {e.maxActiveClients === null ? a.seatsUnlimited : a.seatsOne}
          </span>
        )}
      </div>
      <div className="mt-3 space-y-1 text-paper/80">
        {e.via && <p>{e.via.own ? a.viaOwn : f(a.viaTeam, { owner: e.via.ownerEmail ?? "?" })}</p>}
        {e.tier === "trial" && e.trial.endsAt && <p className="text-teal">{f(a.trialEnds, { date: date(e.trial.endsAt) })}</p>}
        {e.tier === "none" && <p>{e.trial.used ? a.trialEnded : a.trialNotStarted}</p>}
        {e.tier !== "none" || !e.trial.used ? <p className="text-sm text-mute">{a.howTo}</p> : null}
      </div>
      {(e.tier === "none" || e.tier === "trial") && (
        <Link href="/#pricing" className="btn btn-amber mt-6">
          {a.seePlans}
        </Link>
      )}
    </article>
  );
}

function Computers({ devices, onRelease }: { devices: Device[]; onRelease: (id: string) => void }) {
  const { m, f, bcp } = useI18n();
  const a = m.account;
  return (
    <article className="glass rounded-[2rem] p-6 sm:p-8">
      <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-mute">{a.computers}</h2>
      {devices.length === 0 ? (
        <p className="mt-3 text-sm text-mute">{a.noComputers}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {devices.map((d) => (
            <li key={d.deviceId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <span className={`h-2 w-2 rounded-full ${d.online ? "bg-teal shadow-[0_0_10px_var(--color-teal)]" : "bg-mute/40"}`} />
                <div>
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs text-mute">
                    {d.platform} · v{d.appVersion} ·{" "}
                    {d.online ? a.onlineNow : f(a.lastSeen, { when: new Date(d.lastSeen).toLocaleString(bcp) })}
                  </div>
                </div>
              </div>
              {d.online && (
                <button onClick={() => onRelease(d.deviceId)} className="text-sm text-mute hover:text-rose">
                  {a.signOutPc}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function PurchaseCard({
  l,
  onManage,
  onMembers,
  myEmail,
}: {
  l: OwnedLicense;
  onManage: () => void;
  onMembers: (key: string, email: string, action: "add" | "remove") => Promise<void>;
  myEmail: string;
}) {
  const { m, f, bcp } = useI18n();
  const a = m.account;
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const statusColor = l.entitled ? "text-teal border-teal/50" : "text-rose border-rose/50";

  async function run(e: string, action: "add" | "remove") {
    setBusy(true);
    setErr("");
    try {
      await onMembers(l.key, e, action);
      if (action === "add") setEmail("");
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form
      className="mt-3 flex flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (email.trim()) run(email, "add");
      }}
    >
      <input
        className="field !py-2"
        type="email"
        required
        placeholder={a.emailPh}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button className="btn btn-teal !py-2 text-sm" disabled={busy}>
        {l.tier === "personal" ? a.assign : a.add}
      </button>
    </form>
  );

  return (
    <article className={`glass rounded-[2rem] p-6 sm:p-8 ${l.tier === "personal" ? "border-amber/30" : "border-teal/30"}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h3 className="font-display text-2xl font-bold">{planName(m, l.planId)}</h3>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${statusColor}`}>{l.status.replace("_", " ")}</span>
          </div>
          {l.currentPeriodEnd && (
            <p className="mt-1 text-sm text-mute">
              {f(l.cancelAtPeriodEnd ? a.ends : a.renews, { date: new Date(l.currentPeriodEnd).toLocaleDateString(bcp) })}
            </p>
          )}
        </div>
        {l.hasSubscription && (
          <button onClick={onManage} className="btn btn-ghost !py-2 text-sm">
            {l.cancelAtPeriodEnd ? a.resume : a.change}
          </button>
        )}
      </div>

      {l.tier === "enterprise" ? (
        <div className="mt-6">
          <h4 className="font-semibold">{a.members}</h4>
          <p className="mt-1 text-sm text-mute">{a.membersHint}</p>
          {form}
          {l.memberEmails.length === 0 ? (
            <p className="mt-3 text-sm text-mute">{a.noMembers}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
              {l.memberEmails.map((e) => (
                <li key={e} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="truncate font-mono text-sm">{e}</span>
                  <button disabled={busy} onClick={() => run(e, "remove")} className="text-sm text-mute hover:text-rose">
                    {a.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-6">
          <p className="text-sm text-mute">{a.assignHint}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3">
            <span className="text-sm">
              <span className="text-mute">{a.covers}: </span>
              <span className="font-mono">{l.memberEmails[0] ?? a.unassigned}</span>
            </span>
            {l.memberEmails[0] && (
              <button disabled={busy} onClick={() => run(l.memberEmails[0]!, "remove")} className="text-sm text-mute hover:text-rose">
                {a.remove}
              </button>
            )}
          </div>
          {form}
          {myEmail && l.memberEmails[0] !== myEmail.toLowerCase() && (
            <button disabled={busy} onClick={() => run(myEmail, "add")} className="mt-2 text-sm text-amber hover:underline">
              {a.useMine}
            </button>
          )}
        </div>
      )}
      {err && <p className="mt-3 text-sm text-rose">{err}</p>}
    </article>
  );
}

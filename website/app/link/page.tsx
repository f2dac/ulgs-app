"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { useI18n } from "@/components/i18n";
import { PageShell } from "@/components/page-shell";

export default function LinkPage() {
  return (
    <Suspense>
      <ApproveComputer />
    </Suspense>
  );
}

interface Pending {
  userCode: string;
  device: { deviceName: string; platform: string; appVersion: string };
}

/** The desktop app opens this page to sign in. The signed-in user approves the computer. */
function ApproveComputer() {
  const auth = useAuth();
  const { m, f } = useI18n();
  const t = m.link;
  const router = useRouter();
  const code = useSearchParams().get("code") ?? "";
  const [pending, setPending] = useState<Pending | null>(null);
  const [done, setDone] = useState<"approved" | "denied" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.ready && !auth.user && code) router.replace(`/login?next=${encodeURIComponent(`/link?code=${code}`)}`);
  }, [auth.ready, auth.user, code, router]);

  useEffect(() => {
    if (!auth.user || !code) return;
    (async () => {
      const r = await auth.authedFetch(`/api/app/link?code=${encodeURIComponent(code)}`);
      const d = await r.json();
      if (r.ok) setPending(d);
      else setError(d.error ?? t.missing);
    })();
  }, [auth, code, t.missing]);

  async function decide(approve: boolean) {
    setBusy(true);
    const r = await auth.authedFetch("/api/app/link", { method: "POST", body: JSON.stringify({ code, approve }) });
    const d = await r.json();
    setBusy(false);
    if (r.ok) setDone(approve ? "approved" : "denied");
    else setError(d.error ?? t.missing);
  }

  return (
    <PageShell kicker={t.kicker} title={t.title}>
      <div className="glass max-w-lg rounded-[2rem] p-6 sm:p-8">
        {!code ? (
          <p className="text-mute">{t.missing}</p>
        ) : done ? (
          <p className={done === "approved" ? "text-lg text-teal" : "text-mute"}>{done === "approved" ? t.approved : t.denied}</p>
        ) : error ? (
          <p className="text-rose">{error}</p>
        ) : !pending ? (
          <div className="h-32 animate-pulse rounded-2xl bg-ink-3" />
        ) : (
          <>
            <p className="text-paper/85">{f(t.body, { email: auth.user?.email ?? "" })}</p>
            <div className="mt-5 rounded-2xl border border-line bg-ink/70 p-4">
              <div className="font-semibold">{pending.device.deviceName}</div>
              <div className="text-xs text-mute">
                {pending.device.platform} · v{pending.device.appVersion}
              </div>
              <div className="mt-4 font-mono text-3xl font-semibold tracking-[0.25em] text-amber">{pending.userCode}</div>
              <p className="mt-2 text-xs text-mute">{t.code}</p>
            </div>
            <div className="mt-6 flex gap-3">
              <button disabled={busy} onClick={() => decide(true)} className="btn btn-teal flex-1">
                {t.approve}
              </button>
              <button disabled={busy} onClick={() => decide(false)} className="btn btn-ghost">
                {t.deny}
              </button>
            </div>
          </>
        )}
      </div>
    </PageShell>
  );
}

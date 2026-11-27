"use client";
import { ExternalLink, KeyRound, Loader2, LogOut, MonitorSmartphone } from "lucide-react";
import { useState } from "react";
import { ErrorNote } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, openExternal, type AccountView, type Entitlement } from "@/lib/api";

const TIER: Record<Entitlement["tier"], string> = { enterprise: "Enterprise", personal: "Personal", trial: "Free trial", none: "No plan" };

export function tierLabel(e?: Entitlement): string {
  return e ? TIER[e.tier] : "—";
}

function when(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

/** Shown instead of the app until this computer is signed in and holds a seat. */
export function SignInScreen({ account, onChange }: { account: AccountView; onChange: (a: AccountView) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(path: string, body?: unknown, open = false) {
    setBusy(true);
    setErr(null);
    try {
      const a = await api<AccountView>(path, { method: "POST", body: body ?? {} });
      onChange(a);
      if (open && a.phase === "signing-in" && a.verifyUrl) openExternal(a.verifyUrl);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const seat = account.seats?.[0];

  return (
    <div className="mx-auto max-w-md pt-16">
      <Card className="p-8">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-accent text-primary">
            <KeyRound className="size-5" />
          </div>
          <div>
            <div className="text-[15px] font-semibold">Sign in to ULGS</div>
            <div className="text-xs text-muted-foreground">{account.siteUrl.replace(/^https?:\/\//, "")}</div>
          </div>
        </div>

        {account.message && account.phase !== "signing-in" && (
          <div className="mb-4">
            <ErrorNote>{account.message}</ErrorNote>
          </div>
        )}
        {err && (
          <div className="mb-4">
            <ErrorNote>{err}</ErrorNote>
          </div>
        )}

        {account.phase === "loading" && (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking your account…
          </div>
        )}

        {(account.phase === "signed-out" || account.phase === "error") && (
          <>
            <p className="mb-5 text-[13px] text-muted-foreground">
              Sign in with your ULGS account in the browser. New accounts get a 3-day free trial on this computer.
            </p>
            <Button className="w-full" disabled={busy} onClick={() => run("/api/account/signin", undefined, true)}>
              {busy ? <Loader2 className="animate-spin" /> : <ExternalLink />}
              Sign in with browser
            </Button>
          </>
        )}

        {account.phase === "signing-in" && (
          <>
            <p className="text-[13px] text-muted-foreground">Approve this computer in the browser. Check that it shows this code:</p>
            <div className="my-5 rounded-lg border bg-muted py-4 text-center font-mono text-2xl font-semibold tracking-[0.3em]">
              {account.userCode}
            </div>
            <div className="mb-5 flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Waiting for approval…
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => account.verifyUrl && openExternal(account.verifyUrl)}>
                <ExternalLink /> Open browser again
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run("/api/account/cancel")}>
                Cancel
              </Button>
            </div>
          </>
        )}

        {account.phase === "seat-in-use" && (
          <>
            <div className="mb-4 flex items-start gap-3 rounded-md border p-3 text-[13px]">
              <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div>
                <div className="font-medium">{seat ? `${seat.name} (${seat.platform})` : "Another computer"} is using your seat</div>
                {seat && <div className="text-xs text-muted-foreground">Last seen {when(seat.lastSeen)}</div>}
              </div>
            </div>
            <p className="mb-5 text-[13px] text-muted-foreground">Take over to use ULGS here. The other computer will be signed out of its seat.</p>
            <div className="flex gap-2">
              <Button className="flex-1" disabled={busy} onClick={() => run("/api/account/activate", { takeOver: true })}>
                {busy && <Loader2 className="animate-spin" />}
                Take over on this computer
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run("/api/account/signout")}>
                Sign out
              </Button>
            </div>
          </>
        )}

        {account.phase === "needs-plan" && (
          <>
            <p className="mb-5 text-[13px] text-muted-foreground">
              {account.user?.email ? `${account.user.email} needs a plan to use ULGS.` : "This account needs a plan to use ULGS."}
            </p>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => openExternal(account.plansUrl)}>
                <ExternalLink /> See plans
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => run("/api/account/activate", { takeOver: false })}>
                I have a plan now
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run("/api/account/signout")}>
                Sign out
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

/** Account card for the Settings page. */
export function AccountCard({ account, onChange }: { account: AccountView | null; onChange: (a: AccountView) => void }) {
  const [busy, setBusy] = useState(false);
  if (!account || account.phase !== "active") return null;
  const e = account.entitlement;

  async function signOut() {
    setBusy(true);
    try {
      onChange(await api<AccountView>("/api/account/signout", { method: "POST", body: {} }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="font-semibold">Account</div>
        {account.offline && <Badge tone="warning">Offline</Badge>}
      </div>
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-[13px]">
        <dt className="text-muted-foreground">Email</dt>
        <dd className="font-medium">{account.user?.email ?? "—"}</dd>
        <dt className="text-muted-foreground">Plan</dt>
        <dd>
          <Badge tone={e?.tier === "trial" ? "warning" : "primary"}>{tierLabel(e)}</Badge>
          {e?.maxActiveClients !== undefined && (
            <span className="ml-2 text-xs text-muted-foreground">
              {e.maxActiveClients === null ? "unlimited computers" : `${e.maxActiveClients} computer${e.maxActiveClients === 1 ? "" : "s"} at a time`}
            </span>
          )}
        </dd>
        {e?.tier === "trial" && (
          <>
            <dt className="text-muted-foreground">Trial ends</dt>
            <dd>{when(e.trial.endsAt)}</dd>
          </>
        )}
        {e?.via && !e.via.own && e.via.ownerEmail && (
          <>
            <dt className="text-muted-foreground">Through</dt>
            <dd>{e.via.ownerEmail}</dd>
          </>
        )}
      </dl>
      <div className="mt-4 flex gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={signOut}>
          {busy ? <Loader2 className="animate-spin" /> : <LogOut />}
          Sign out
        </Button>
        <Button variant="ghost" size="sm" onClick={() => openExternal(`${account.siteUrl}/account`)}>
          <ExternalLink /> Manage account
        </Button>
      </div>
    </Card>
  );
}

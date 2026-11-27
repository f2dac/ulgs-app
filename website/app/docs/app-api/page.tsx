import { PageShell } from "@/components/page-shell";

export const metadata = { title: "App sign-in API · ULGS" };

const Block = ({ children }: { children: string }) => (
  <pre className="mt-3 overflow-x-auto rounded-2xl border border-line bg-ink-2 p-4 font-mono text-[13px] leading-6 text-paper/90">{children}</pre>
);

const ENDPOINTS: [string, string, string][] = [
  [
    "POST /api/app/auth/start",
    "Begin browser sign-in. Open verifyUrl in the default browser and show userCode so the person can match it.",
    `{ "deviceId": "…", "deviceName": "Studio PC", "platform": "win32", "appVersion": "2.1.0" }
→ { "userCode": "K7QP-M2XD", "pollToken": "ulgs_p_…", "verifyUrl": "https://…/link?code=K7QP-M2XD",
    "expiresIn": 600, "interval": 3 }`,
  ],
  [
    "POST /api/app/auth/poll",
    "Poll every interval seconds. After the person approves in the browser it returns the session token once. 403 DENIED or 410 CODE_EXPIRED ends the attempt.",
    `{ "pollToken": "ulgs_p_…" }
→ { "status": "pending", "interval": 3 }
→ { "status": "approved", "sessionToken": "ulgs_s_…", "user": { "email": "…", "name": "…" } }`,
  ],
  [
    "POST /api/app/activate",
    "Claim a seat. The first sign-in of an account with no plan starts its 3-day trial. 409 SEAT_IN_USE lists the other computer; send takeOver: true to move the seat. 403 NO_PLAN, TRIAL_ENDED or TRIAL_USED_ON_DEVICE means the account needs a plan.",
    `Authorization: Bearer ulgs_s_…
{ "deviceId": "…", "deviceName": "…", "platform": "…", "appVersion": "…", "takeOver": false }
→ { "entitlement": { "tier": "trial", "maxActiveClients": 1, "trial": { "endsAt": "…" } },
    "lease": { "token": "eyJ…", "expiresAt": "…" }, "heartbeatSeconds": 300, "trialStarted": true }`,
  ],
  [
    "POST /api/app/heartbeat",
    "Every heartbeatSeconds. Returns a fresh 15-minute lease and the current plan. 409 SEAT_TAKEN means another computer took over or the seat was released from the account page. 401 SESSION_ENDED means sign in again.",
    `Authorization: Bearer ulgs_s_…
→ { "entitlement": { … }, "lease": { "token": "eyJ…", "expiresAt": "…" }, "heartbeatSeconds": 300 }`,
  ],
  ["POST /api/app/signout", "Free the seat and end the session.", `Authorization: Bearer ulgs_s_…\n→ { "ok": true }`],
  ["GET /api/app/me", "Who is signed in and what the plan allows, without claiming a seat.", `Authorization: Bearer ulgs_s_…`],
];

export default function AppApiDocs() {
  return (
    <PageShell kicker="Developers" title="App sign-in API">
      <div className="space-y-10 text-paper/80">
        <p>
          The desktop app and CLI never ask for a license key. They sign in through the browser with a device code,
          keep a session token in the app&apos;s state folder, and hold a seat with a heartbeat. Personal and trial
          accounts get one computer online at a time; Enterprise owners and their member emails get unlimited.
        </p>
        {ENDPOINTS.map(([title, body, code]) => (
          <section key={title}>
            <h2 className="font-display text-2xl font-bold text-paper">{title}</h2>
            <p className="mt-2">{body}</p>
            <Block>{code}</Block>
          </section>
        ))}
        <p className="text-sm text-mute">
          Errors are JSON: <code className="kbd">{`{ "error": "…", "code": "SEAT_IN_USE", "seats": [ … ] }`}</code>.
          The lease is an HS256 JWT (iss ulgs-web, aud ulgs-desktop, sub = account id) the app can keep while offline
          until it expires.
        </p>
      </div>
    </PageShell>
  );
}

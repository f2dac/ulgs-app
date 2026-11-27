"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { authMessage, useAuth, type SocialProvider } from "@/components/auth";
import { useI18n } from "@/components/i18n";
import { PageShell } from "@/components/page-shell";

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

const SOCIAL: { id: SocialProvider; label: string; icon: React.ReactNode }[] = [
  {
    id: "google",
    label: "Gmail / Google",
    icon: (
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.6 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.4-.4-3.5z" />
      </svg>
    ),
  },
  {
    id: "facebook",
    label: "Facebook",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
        <path fill="#1877F2" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4h-3V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" />
      </svg>
    ),
  },
  {
    id: "x",
    label: "X",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
        <path fill="currentColor" d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.3l7.9-9L.9 2.3h7l4.8 6.3 5.5-6.3zm-1.2 17.9h1.9L7.1 4.2H5.1l11.9 16z" />
      </svg>
    ),
  },
];

function Login() {
  const auth = useAuth();
  const { m, f } = useI18n();
  const l = m.login;
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next")?.startsWith("/") ? params.get("next")! : "/account";
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (auth.ready && auth.user) router.replace(next);
  }, [auth.ready, auth.user, next, router]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await fn();
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell kicker={l.kicker} title={mode === "up" ? l.up : mode === "reset" ? l.reset : l.in}>
      <div className="glass max-w-md rounded-[2rem] p-6 sm:p-8">
        {mode !== "reset" && (
          <>
            <div className="grid gap-2">
              {SOCIAL.map((s) => (
                <button key={s.id} disabled={busy} onClick={() => run(() => auth.signInSocial(s.id))} className="btn btn-ghost w-full">
                  {s.icon} {f(l.continue, { p: s.label })}
                </button>
              ))}
            </div>
            <div className="my-6 flex items-center gap-3 text-xs text-mute">
              <span className="h-px flex-1 bg-line" /> {l.or} <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "in") run(() => auth.signInEmail(email, password));
            else if (mode === "up") run(() => auth.signUpEmail(name, email, password));
            else
              run(async () => {
                await auth.resetPassword(email);
                setNote(l.inbox);
              });
          }}
        >
          {mode === "up" && (
            <input className="field" placeholder={l.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          )}
          <input
            className="field"
            type="email"
            required
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          {mode !== "reset" && (
            <input
              className="field"
              type="password"
              required
              minLength={6}
              placeholder={l.password}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "up" ? "new-password" : "current-password"}
            />
          )}
          {error && <p className="text-sm text-rose" role="alert">{error}</p>}
          {note && <p className="text-sm text-teal">{note}</p>}
          <button disabled={busy} className="btn btn-amber w-full">
            {busy ? l.wait : mode === "up" ? l.create : mode === "reset" ? l.send : l.signIn}
          </button>
        </form>
        <div className="mt-5 flex justify-between text-sm text-mute">
          {mode === "in" ? (
            <>
              <button onClick={() => setMode("up")} className="hover:text-paper">{l.newHere}</button>
              <button onClick={() => setMode("reset")} className="hover:text-paper">{l.forgot}</button>
            </>
          ) : (
            <button onClick={() => setMode("in")} className="hover:text-paper">{l.back}</button>
          )}
        </div>
      </div>
    </PageShell>
  );
}

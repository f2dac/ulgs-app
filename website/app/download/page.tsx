"use client";
import Link from "next/link";
import { useI18n } from "@/components/i18n";
import { PageShell } from "@/components/page-shell";

const RELEASES = "https://github.com/f2dac/ulgs-app/releases/latest";

export default function DownloadPage() {
  const { m } = useI18n();
  const d = m.download;
  return (
    <PageShell kicker={d.kicker} title={d.title}>
      <div className="mb-4 flex flex-col gap-3 rounded-[2rem] border border-teal/40 bg-teal/5 p-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-paper/85">
          <span className="font-semibold text-teal">{d.trial}</span> {d.signIn}
        </p>
        <Link href="/#pricing" className="btn btn-ghost shrink-0 !py-2 text-sm">
          {d.seePlans}
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          { os: "Windows", file: ".exe", note: d.win },
          { os: "macOS", file: ".dmg", note: d.mac },
        ].map((x) => (
          <a key={x.os} href={RELEASES} className="glass group rounded-[2rem] p-8 transition-colors hover:border-amber/60">
            <div className="font-display text-3xl font-black">{x.os}</div>
            <div className="mt-1 text-mute">
              {x.file} · {x.note}
            </div>
            <div className="mt-6 font-semibold text-amber group-hover:underline">{d.from}</div>
          </a>
        ))}
      </div>
      <div className="glass mt-4 rounded-[2rem] p-8">
        <div className="font-display text-xl font-bold">CLI</div>
        <pre className="mt-4 overflow-x-auto rounded-2xl border border-line bg-ink p-4 font-mono text-sm text-teal">
          {`llmgw login
llmgw connect kimi --key $KIMI_API_KEY
llmgw targets add ./my-app ./api
llmgw switch kimi --targets all
llmgw agents apply opencode --profile kimi`}
        </pre>
      </div>
    </PageShell>
  );
}

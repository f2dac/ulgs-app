"use client";
import { BookOpen, Download, ExternalLink, Loader2, RotateCcw, Terminal, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentResults } from "@/components/agent-results";
import { ErrorNote, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { api, type AgentResult, type AgentView, type JobView, type ProfileView } from "@/lib/api";
import { cn } from "@/lib/utils";

const SUPPORT = {
  auto: { tone: "success", label: "Auto" },
  partial: { tone: "warning", label: "Partly auto" },
  manual: { tone: "neutral", label: "Manual steps" },
} as const;

const KIND = { cli: "CLI", "ide-extension": "IDE extension", editor: "Editor" } as const;

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

export function AgentsPage() {
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<AgentResult[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [job, setJob] = useState<JobView | null>(null);
  const [filter, setFilter] = useState<"all" | "installed">("all");

  const load = useCallback(() => {
    Promise.all([api<{ activeProfileId: string | null; agents: AgentView[] }>("/api/agents"), api<ProfileView[]>("/api/profiles")])
      .then(([a, p]) => {
        setAgents(a.agents);
        setActive(a.activeProfileId);
        setProfiles(p);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function toggle(a: AgentView, enabled: boolean) {
    setAgents((list) => list.map((x) => (x.id === a.id ? { ...x, enabled } : x)));
    await api(`/api/agents/${a.id}`, { method: "PUT", body: { enabled } }).catch((e: Error) => setError(e.message));
  }

  async function run(a: AgentView, action: "apply" | "reset") {
    setBusy(`${action}:${a.id}`);
    try {
      setResults([await api<AgentResult>(`/api/agents/${a.id}/${action}`, { method: "POST", body: {} })]);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function applyAll() {
    if (!active) return;
    setBusy("all");
    try {
      const r = await api<{ agents: AgentResult[] }>("/api/select", { method: "POST", body: { profileId: active } });
      setResults(r.agents);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function install(a: AgentView) {
    try {
      const r = await api<{ jobId: string; command: string }>(`/api/agents/${a.id}/install`, { method: "POST" });
      setJob({ id: r.jobId, agentId: a.id, name: a.name, command: r.command, done: false, exitCode: null, total: 0, lines: [] });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const activeName = profiles.find((p) => p.id === active)?.name;
  const shown = agents.filter((a) => filter === "all" || a.installed);
  const enabledCount = agents.filter((a) => a.enabled).length;

  return (
    <>
      <PageHeader
        title="Agents"
        description="Coding agents and harnesses that follow the active provider. Turn one on, then Select a provider (or Apply here)."
        actions={
          <Button onClick={applyAll} disabled={!active || busy !== null}>
            {busy === "all" ? <Loader2 className="animate-spin" /> : <Wand2 />}
            Apply to {enabledCount} agent{enabledCount === 1 ? "" : "s"}
          </Button>
        }
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-[13px]">
        <div>
          Active provider:{" "}
          {activeName ? <b>{activeName}</b> : <span className="text-muted-foreground">none yet. Press Select on the Providers page.</span>}
        </div>
        <div className="flex gap-1" role="group" aria-label="Filter agents">
          {(["all", "installed"] as const).map((f) => (
            <Button key={f} size="sm" variant={filter === f ? "default" : "ghost"} onClick={() => setFilter(f)}>
              {f === "all" ? `All (${agents.length})` : `Installed (${agents.filter((a) => a.installed).length})`}
            </Button>
          ))}
        </div>
      </div>

      {results && (
        <Card className="mb-4 p-4" role="status" aria-label="Agent results">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm font-semibold">Result</div>
            <Button size="sm" variant="ghost" onClick={() => setResults(null)}>
              Close
            </Button>
          </div>
          <AgentResults results={results} />
        </Card>
      )}

      {job && <InstallLog job={job} onUpdate={setJob} onClose={() => setJob(null)} onDone={load} />}

      <Card className="divide-y">
        {shown.map((a) => {
          const s = SUPPORT[a.support];
          const path = isMac ? a.paths[0]?.mac : a.paths[0]?.win;
          const other = isMac ? a.paths[0]?.win : a.paths[0]?.mac;
          const expanded = open === a.id;
          return (
            <div key={a.id} className="p-4" data-agent={a.id}>
              <div className="flex items-start gap-3">
                <Switch id={`agent-${a.id}`} checked={a.enabled} onCheckedChange={(v) => toggle(a, v)} disabled={a.support === "manual"} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`agent-${a.id}`} className="font-medium">
                      {a.name}
                    </label>
                    <span className="text-xs text-muted-foreground">{a.vendor} · {KIND[a.kind]}</span>
                    <Badge tone={a.installed ? "success" : "neutral"} dot>
                      {a.installed ? "Installed" : "Not found"}
                    </Badge>
                    <Badge tone={s.tone}>{s.label}</Badge>
                    {a.compatible === false && <Badge tone="warning">Needs {a.api.join(" / ")} API</Badge>}
                  </div>
                  <code className="mt-1 block truncate font-mono text-[11px] text-muted-foreground" title={`${isMac ? "Windows" : "macOS"}: ${other}`}>
                    {path}
                  </code>
                  <div className="truncate font-mono text-[10.5px] text-muted-foreground/70">
                    {isMac ? "Windows" : "macOS"}: {other}
                  </div>
                  {a.note && <p className="mt-1 text-xs text-muted-foreground">{a.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!a.installed && (a.install.command || a.install.url) && (
                    a.install.command ? (
                      <Button size="sm" variant="outline" onClick={() => install(a)} disabled={job !== null && !job.done} aria-label={`Install ${a.name}`}>
                        <Download />
                        Install
                      </Button>
                    ) : (
                      <a href={a.install.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium hover:bg-muted">
                        <Download className="size-3.5" />
                        Download
                      </a>
                    )
                  )}
                  {a.support !== "manual" ? (
                    <>
                      <Button size="sm" onClick={() => run(a, "apply")} disabled={!active || busy !== null || a.compatible === false} aria-label={`Apply ${a.name}`}>
                        {busy === `apply:${a.id}` ? <Loader2 className="animate-spin" /> : <Wand2 />}
                        Apply
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => run(a, "reset")} disabled={busy !== null} aria-label={`Reset ${a.name}`} title="Remove what llmgw wrote">
                        <RotateCcw />
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setOpen(expanded ? null : a.id)} aria-expanded={expanded}>
                      <BookOpen />
                      Steps
                    </Button>
                  )}
                  <a href={a.docs} target="_blank" rel="noreferrer" className="rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label={`${a.name} docs`}>
                    <ExternalLink className="size-4" />
                  </a>
                </div>
              </div>
              {expanded && a.manual && (
                <ol className="mt-3 ml-12 list-decimal space-y-1 rounded-md bg-muted/50 p-3 pl-7 text-[13px]">
                  {a.manual.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </Card>
    </>
  );
}

function InstallLog({ job, onUpdate, onClose, onDone }: { job: JobView; onUpdate: (j: JobView) => void; onClose: () => void; onDone: () => void }) {
  const box = useRef<HTMLPreElement>(null);
  const lines = useRef<string[]>([]);
  const [, force] = useState(0);

  useEffect(() => {
    lines.current = [];
    let stop = false;
    let since = 0;
    async function poll() {
      while (!stop) {
        try {
          const j = await api<JobView>(`/api/jobs/${job.id}?since=${since}`);
          if (stop) return;
          if (j.lines.length) {
            lines.current.push(...j.lines);
            since = j.total;
            force((n) => n + 1);
          }
          onUpdate({ ...j, lines: [] });
          if (j.done) {
            onDone();
            return;
          }
        } catch {
          /* server busy; try again */
        }
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    poll();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  });

  return (
    <Card className="mb-4 overflow-hidden" aria-label="Install log">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Terminal className="size-4 shrink-0" />
          <span className="font-medium">Installing {job.name}</span>
          {!job.done && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          {job.done && <Badge tone={job.exitCode === 0 ? "success" : "danger"}>{job.exitCode === 0 ? "Done" : `Failed (exit ${job.exitCode})`}</Badge>}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close install log">
          <X />
        </Button>
      </div>
      <pre ref={box} className={cn("max-h-72 overflow-auto bg-[#0f1220] p-3 font-mono text-[11.5px] leading-relaxed text-[#d6dbe8]")} data-testid="install-log">
        {lines.current.join("\n") || `$ ${job.command}`}
      </pre>
    </Card>
  );
}

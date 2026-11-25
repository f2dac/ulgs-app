"use client";
import { CheckCircle2, Eye, FolderPlus, Loader2, MinusCircle, Trash2, User, XCircle, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ErrorNote, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Checkbox, Switch } from "@/components/ui/switch";
import { api, type ProfileView, type SwitchResult, type TargetState } from "@/lib/api";

export function TargetsPage() {
  const [targets, setTargets] = useState<TargetState[]>([]);
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [profileId, setProfileId] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState<"" | "preview" | "apply">("");
  const [results, setResults] = useState<SwitchResult[] | null>(null);
  const [wasDryRun, setWasDryRun] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [canPick, setCanPick] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([api<TargetState[]>(`/api/targets?shared=${shared}`), api<ProfileView[]>("/api/profiles")]);
      setTargets(t);
      setProfiles(p);
      setProfileId((cur) => cur || p[0]?.id || "");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [shared]);

  useEffect(() => {
    load();
    setCanPick(Boolean(window.llmgw?.pickFolders));
  }, [load]);

  async function addPaths(paths: string[]) {
    if (!paths.length) return;
    setError("");
    try {
      const r = await api<{ results: { status: string; error?: string; target?: { id: string } }[] }>("/api/targets", { method: "POST", body: { paths } });
      const failed = r.results.filter((x) => x.status === "error");
      if (failed.length) setError(failed.map((x) => x.error).join(" · "));
      const added = r.results.flatMap((x) => (x.target ? [x.target.id] : []));
      setSelected((s) => new Set([...s, ...added]));
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function pick() {
    const paths = (await window.llmgw?.pickFolders?.()) ?? [];
    await addPaths(paths);
  }

  async function remove(id: string) {
    await api(`/api/targets/${encodeURIComponent(id)}`, { method: "DELETE" }).catch((e: Error) => setError(e.message));
    setSelected((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
    load();
  }

  async function run(dryRun: boolean) {
    setBusy(dryRun ? "preview" : "apply");
    setError("");
    try {
      const port = Number(new URL(window.llmgw?.apiBase ?? "http://127.0.0.1:3456").port) || 3456;
      const r = await api<{ results: SwitchResult[] }>("/api/switch", {
        method: "POST",
        body: { profileId, targetIds: [...selected], dryRun, shared, port },
      });
      setResults(r.results);
      setWasDryRun(dryRun);
      if (!dryRun) await load();
    } catch (e) {
      setError((e as Error).message);
      setResults(null);
    } finally {
      setBusy("");
    }
  }

  const ids = targets.map((t) => t.target.id);
  const allOn = ids.length > 0 && ids.every((i) => selected.has(i));
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const profile = profiles.find((p) => p.id === profileId);
  const count = (s: SwitchResult["status"]) => results?.filter((r) => r.status === s).length ?? 0;

  return (
    <>
      <PageHeader
        title="Targets"
        description="Pick the folders to switch, choose a gateway, and apply it to all of them at once."
        actions={
          canPick ? (
            <Button variant="outline" onClick={pick}>
              <FolderPlus />
              Add folders
            </Button>
          ) : undefined
        }
      />

      {!canPick && (
        <form
          className="mb-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addPaths(manual.split(/[;\n]/).map((s) => s.trim()).filter(Boolean));
            setManual("");
          }}
        >
          <Input aria-label="Folder paths" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="C:\Projects\app-one; C:\Projects\app-two" className="font-mono text-[13px]" spellCheck={false} />
          <Button type="submit" variant="outline" disabled={!manual.trim()}>
            <FolderPlus />
            Add folders
          </Button>
        </form>
      )}

      <div className="mb-4">
        <ErrorNote>{error}</ErrorNote>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-3 border-b bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground">
          <Checkbox label="Select all targets" checked={allOn} indeterminate={!allOn && selected.size > 0} onCheckedChange={(on) => setSelected(on ? new Set(ids) : new Set())} />
          <div className="flex-1">Folder</div>
          <div className="w-56">Current gateway</div>
          <div className="w-8" />
        </div>
        <ul className="divide-y">
          {targets.map((s) => (
            <li key={s.target.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
              <Checkbox label={`Select ${s.target.label}`} checked={selected.has(s.target.id)} onCheckedChange={(on) => toggle(s.target.id, on)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  {s.target.kind === "user" && <User className="size-3.5 text-muted-foreground" />}
                  {s.target.label}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground" title={s.file}>
                  {s.target.kind === "user" ? s.file : s.target.path}
                </div>
              </div>
              <div className="w-56">
                {s.error ? (
                  <Badge tone="danger" title={s.error}>
                    Unreadable settings file
                  </Badge>
                ) : (
                  <Badge tone={s.baseUrl ? "success" : "neutral"} dot>
                    {s.gateway}
                  </Badge>
                )}
              </div>
              <div className="w-8">
                {s.target.kind === "project" && (
                  <button aria-label={`Remove ${s.target.label} from the list`} onClick={() => remove(s.target.id)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {targets.length <= 1 && (
          <div className="border-t px-4 py-8 text-center text-[13px] text-muted-foreground">No project folders yet. Add the folders you work in to switch them together.</div>
        )}
      </Card>

      <Card className="sticky bottom-4 mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 p-4 shadow-lg">
        <div className="flex items-center gap-2">
          <Label htmlFor="sw-profile">Switch to</Label>
          <Select id="sw-profile" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-center gap-2" title="Off: .claude/settings.local.json, which stays out of git. On: .claude/settings.json, which is usually committed.">
          <Switch id="sw-shared" checked={shared} onCheckedChange={setShared} />
          <Label htmlFor="sw-shared" className="font-normal text-muted-foreground">
            Write shared settings.json
          </Label>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={() => run(true)} disabled={!selected.size || !profileId || !!busy}>
            {busy === "preview" ? <Loader2 className="animate-spin" /> : <Eye />}
            Preview
          </Button>
          <Button onClick={() => run(false)} disabled={!selected.size || !profileId || !!busy}>
            {busy === "apply" ? <Loader2 className="animate-spin" /> : <Zap />}
            Apply to {selected.size} selected
          </Button>
        </div>
        {shared && <p className="w-full text-xs text-warning">settings.json is usually committed to git, and it will contain your API key.</p>}
      </Card>

      {results && (
        <section className="mt-6" aria-live="polite">
          <h2 className="mb-2 font-semibold">
            {wasDryRun ? "Preview" : "Result"}: {profile?.name}
            <span className="ml-2 text-[13px] font-normal text-muted-foreground">
              {wasDryRun ? `${count("dry-run")} would change` : `${count("applied")} applied`}, {count("unchanged")} unchanged, {count("error")} failed
            </span>
          </h2>
          <Card className="divide-y">
            {results.map((r) => (
              <div key={r.targetId} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  {r.status === "error" ? (
                    <XCircle className="size-4 text-destructive" />
                  ) : r.status === "unchanged" ? (
                    <MinusCircle className="size-4 text-muted-foreground" />
                  ) : (
                    <CheckCircle2 className={r.status === "applied" ? "size-4 text-success" : "size-4 text-warning"} />
                  )}
                  <span className="font-medium">{r.label}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {r.status === "applied" ? "Applied" : r.status === "dry-run" ? "Would change" : r.status === "unchanged" ? "Already up to date" : "Failed"}
                  </span>
                  <code className="ml-auto truncate font-mono text-xs text-muted-foreground">{r.file}</code>
                </div>
                {r.error && <div className="mt-1 pl-6 text-[13px] text-destructive">{r.error}</div>}
                {wasDryRun && r.changes.length > 0 && (
                  <ul className="mt-2 space-y-0.5 pl-6 font-mono text-xs">
                    {r.changes.map((c) => (
                      <li key={c.key} className="truncate">
                        <span className="text-muted-foreground">{c.key}: </span>
                        <span className="text-muted-foreground line-through">{c.before ?? "unset"}</span> → <span>{c.after ?? "removed"}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {r.backup && <div className="mt-1 pl-6 text-xs text-muted-foreground">Previous file saved as {r.backup.split(/[\\/]/).pop()}</div>}
              </div>
            ))}
          </Card>
        </section>
      )}
    </>
  );
}

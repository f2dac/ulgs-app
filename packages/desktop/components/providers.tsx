"use client";
import { CheckCircle2, ExternalLink, Eye, EyeOff, FlaskConical, KeyRound, Loader2, Radio, Trash2, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AgentResults } from "@/components/agent-results";
import { ErrorNote, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api, type ProfileView, type ProviderView, type SelectResult, type TestResult } from "@/lib/api";

const GROUPS: { id: ProviderView["group"]; title: string; hint?: string }[] = [
  { id: "gateway", title: "Gateways" },
  { id: "anthropic-compatible", title: "Anthropic-compatible APIs", hint: "Claude Code talks to these directly." },
  { id: "openai", title: "OpenAI-compatible APIs", hint: "Translated by the local proxy (Anthropic Messages ↔ OpenAI Chat Completions)." },
  { id: "local", title: "Local models" },
  { id: "default", title: "Default" },
];

function keyStatus(p: ProfileView | undefined): string | null {
  if (!p?.hasApiKey) return null;
  if (p.keySource === "saved") return `Key saved (encrypted)${p.keyHint ? ` ${p.keyHint}` : ""}`;
  if (p.keySource === "env") return `Key from ${p.keyEnv}`;
  return null;
}

const STATUS = {
  active: { tone: "success", label: "Active" },
  connected: { tone: "primary", label: "Connected" },
  disconnected: { tone: "neutral", label: "Not set up" },
} as const;

export function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderView[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<ProviderView | null>(null);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ name: string; result: SelectResult } | null>(null);

  async function select(p: ProviderView) {
    const profile = p.profiles[0];
    if (!profile) return;
    setSelecting(p.id);
    setError("");
    try {
      const result = await api<SelectResult>("/api/select", { method: "POST", body: { profileId: profile.id } });
      setSelected({ name: p.name, result });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSelecting(null);
    }
  }

  const load = useCallback(() => {
    api<ProviderView[]>("/api/providers")
      .then((p) => {
        setProviders(p);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  return (
    <>
      <PageHeader
        title="Providers"
        description="Connect a provider, then press Select to make it the active one: every agent turned on in Agents switches to it."
      />
      <ErrorNote>{error}</ErrorNote>
      {selected && (
        <Card className="mb-6 p-4" role="status" aria-label="Select result">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div className="text-sm font-semibold">Active provider: {selected.name}</div>
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
              Close
            </Button>
          </div>
          <AgentResults results={selected.result.agents} />
        </Card>
      )}
      <div className="space-y-8">
      {GROUPS.map((g) => {
        const list = providers.filter((p) => p.group === g.id);
        if (!list.length) return null;
        return (
      <section key={g.id} aria-label={g.title}>
        <div className="mb-3">
          <h2 className="text-sm font-semibold">{g.title}</h2>
          {g.hint && <p className="text-xs text-muted-foreground">{g.hint}</p>}
        </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {list.map((p) => {
          const s = STATUS[p.status];
          const profile = p.profiles[0];
          const key = keyStatus(profile);
          return (
            <Card key={p.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="font-semibold">{p.name}</div>
                <Badge tone={s.tone} dot>
                  {s.label}
                </Badge>
              </div>
              <p className="mt-1.5 flex-1 text-[13px] text-muted-foreground">{p.description}</p>
              <a
                href={p.keyUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                {p.group === "local" || p.id === "openai-compatible" ? "Get the server" : p.transport === "default" ? "Anthropic Console" : "Get an API key"}
                <ExternalLink className="size-3" />
              </a>
              <code className="mt-3 truncate font-mono text-xs text-muted-foreground">{profile?.baseUrl ?? p.defaultBaseUrl}</code>
              <div className="mt-3 flex items-center justify-end gap-2">
                {p.transport !== "default" && (
                  <Button size="sm" variant={p.status === "disconnected" ? "default" : "outline"} onClick={() => setEditing(p)}>
                    {p.status === "disconnected" ? "Connect" : "Configure"}
                  </Button>
                )}
                {p.status !== "disconnected" && (
                  <Button
                    size="sm"
                    variant={p.status === "active" ? "ghost" : "default"}
                    disabled={p.status === "active" || selecting !== null}
                    onClick={() => select(p)}
                    aria-label={`Select ${p.name}`}
                  >
                    {selecting === p.id ? <Loader2 className="animate-spin" /> : <Radio />}
                    {p.status === "active" ? "Selected" : "Select"}
                  </Button>
                )}
              </div>
              {key && (
                <div className="mt-3 flex items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                  <KeyRound className="size-3.5" />
                  {key}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      </section>
        );
      })}
      </div>
      {editing && (
        <ConfigSheet
          key={editing.id}
          provider={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}

function ConfigSheet({ provider, onClose, onSaved }: { provider: ProviderView; onClose: () => void; onSaved: () => void }) {
  const profile = provider.profiles[0];
  const profileId = profile?.id ?? provider.id;
  const [baseUrl, setBaseUrl] = useState(profile?.baseUrl ?? provider.defaultBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [show, setShow] = useState(false);
  const [discovery, setDiscovery] = useState(Boolean(profile?.modelDiscovery));
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const savedKey = profile?.keySource === "saved";
  const envKey = profile?.keySource === "env" ? profile.keyEnv : null;
  const envHint = provider.envKeys[0];

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      setResult(await api<TestResult>("/api/test-connection", { method: "POST", body: { baseUrl, apiKey, profileId, provider: provider.id } }));
    } catch (e) {
      setResult({ success: false, latency: 0, error: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  async function save(clearApiKey = false) {
    if (!clearApiKey && provider.needsApiKey && !apiKey.trim() && !profile?.hasApiKey) {
      setError(`Enter an API key for ${provider.name}${envHint ? `, or set ${envHint} and restart the app` : ""}.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api(`/api/profiles/${encodeURIComponent(profileId)}`, {
        method: "PUT",
        body: clearApiKey
          ? { provider: provider.id, clearApiKey: true }
          : { provider: provider.id, baseUrl, apiKey: apiKey.trim(), modelDiscovery: discovery },
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Configure ${provider.name}`}
      description={provider.description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save()} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="baseUrl">Base URL</Label>
        <Input id="baseUrl" value={baseUrl} disabled={provider.baseUrlLocked} onChange={(e) => setBaseUrl(e.target.value)} className="font-mono text-[13px]" spellCheck={false} />
        {provider.baseUrlLocked && <p className="text-xs text-muted-foreground">Fixed for this provider.</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="apiKey">API Key</Label>
        <div className="relative">
          <Input
            id="apiKey"
            type={show ? "text" : "password"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={savedKey ? "Saved. Type to replace" : envKey ? `Using ${envKey}. Type to save a key instead` : provider.needsApiKey ? "Paste your API key" : "Optional"}
            className="pr-10 font-mono text-[13px]"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            aria-label={show ? "Hide API key" : "Show API key"}
            onClick={() => setShow(!show)}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span id="keyStatus">
            {savedKey
              ? `Saved and encrypted on this computer${profile?.keyHint ? ` (${profile.keyHint})` : ""}.`
              : envKey
                ? `Read from the ${envKey} environment variable. A key saved here takes priority.`
                : `Stored encrypted on this computer, never in settings or git.${envHint ? ` Falls back to ${envHint}.` : ""}`}
          </span>
          {savedKey && (
            <Button size="sm" variant="ghost" onClick={() => save(true)} disabled={saving} className="h-7 shrink-0 px-2 text-xs">
              <Trash2 className="size-3.5" />
              Remove key
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-md border p-3">
        <div>
          <Label htmlFor="discovery">Model discovery</Label>
          <p className="mt-0.5 text-xs text-muted-foreground">Sets CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY</p>
        </div>
        <Switch id="discovery" checked={discovery} onCheckedChange={setDiscovery} />
      </div>

      <div className="space-y-2">
        <Button variant="outline" onClick={test} disabled={testing} className="w-full">
          {testing ? <Loader2 className="animate-spin" /> : <FlaskConical />}
          {testing ? "Testing…" : "Test Connection"}
        </Button>
        <div aria-live="polite">
          {result?.success && (
            <div className="flex items-start gap-2 rounded-md bg-success-soft px-3 py-2 text-[13px] text-success">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <div>
                <div className="font-medium">
                  Success! ({result.status} OK, {result.latency}ms)
                </div>
                <div>{result.modelCount} models available</div>
              </div>
            </div>
          )}
          {result && !result.success && (
            <div className="flex items-start gap-2 rounded-md bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
              <XCircle className="mt-0.5 size-4 shrink-0" />
              <div className="font-medium">Failed: {result.error}</div>
            </div>
          )}
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  );
}

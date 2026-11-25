"use client";
import { CheckCircle2, Eye, EyeOff, FlaskConical, Loader2, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ErrorNote, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api, type ProviderView, type TestResult } from "@/lib/api";

const STATUS = {
  active: { tone: "success", label: "Active" },
  connected: { tone: "primary", label: "Connected" },
  disconnected: { tone: "neutral", label: "Not set up" },
} as const;

export function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderView[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<ProviderView | null>(null);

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
        description="Connect a gateway once, then switch any number of project folders to it from the Targets page."
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {providers.map((p) => {
          const s = STATUS[p.status];
          const profile = p.profiles[0];
          return (
            <Card key={p.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="font-semibold">{p.name}</div>
                <Badge tone={s.tone} dot>
                  {s.label}
                </Badge>
              </div>
              <p className="mt-1.5 flex-1 text-[13px] text-muted-foreground">{p.description}</p>
              <div className="mt-4 flex items-center justify-between gap-3">
                <code className="truncate font-mono text-xs text-muted-foreground">{profile?.baseUrl ?? p.defaultBaseUrl}</code>
                {p.transport === "default" ? (
                  <Badge>Built in</Badge>
                ) : (
                  <Button size="sm" variant={p.status === "disconnected" ? "default" : "outline"} onClick={() => setEditing(p)}>
                    {p.status === "disconnected" ? "Connect" : "Configure"}
                  </Button>
                )}
              </div>
              {p.transport === "proxy" && (
                <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">Translated by the local proxy (Anthropic Messages ↔ OpenAI Chat Completions).</div>
              )}
            </Card>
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

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      setResult(await api<TestResult>("/api/test-connection", { method: "POST", body: { baseUrl, apiKey, profileId } }));
    } catch (e) {
      setResult({ success: false, latency: 0, error: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api(`/api/profiles/${encodeURIComponent(profileId)}`, {
        method: "PUT",
        body: { provider: provider.id, baseUrl, apiKey, modelDiscovery: discovery },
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
          <Button onClick={save} disabled={saving}>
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
            placeholder={profile?.hasApiKey ? "Saved. Type to replace" : provider.needsApiKey ? "llmgtwy_…" : "Optional"}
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

"use client";
import { Check, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ErrorNote, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { ALIASES, api, type Alias, type ProfileView } from "@/lib/api";

export function MappingPage() {
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const [id, setId] = useState("");
  const [models, setModels] = useState<Partial<Record<Alias, string>>>({});
  const [picker, setPicker] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [catalogNote, setCatalogNote] = useState("");
  const [custom, setCustom] = useState("");
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<ProfileView[]>("/api/profiles")
      .then((all) => {
        const usable = all.filter((p) => p.provider !== "anthropic");
        setProfiles(usable);
        setId((cur) => cur || usable[0]?.id || "");
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const profile = profiles.find((p) => p.id === id);
  const loaded = profile !== undefined;

  // Reload the form only when a different profile is chosen. Saving replaces the profile
  // object in state, and reacting to that would immediately clear the "Saved" state.
  useEffect(() => {
    if (!profile) return;
    setModels(profile.models);
    setPicker(profile.availableModels);
    setCatalog([]);
    setCatalogNote("");
    setSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loaded]);

  const refresh = useCallback(async () => {
    if (!id) return;
    setLoadingCatalog(true);
    setCatalogNote("");
    try {
      const r = await api<{ success: boolean; error?: string; models: string[] }>(`/api/models?profile=${encodeURIComponent(id)}`);
      setCatalog(r.models);
      setCatalogNote(r.success ? `${r.models.length} models in the catalog` : `Catalog unavailable: ${r.error}`);
    } catch (e) {
      setCatalogNote((e as Error).message);
    } finally {
      setLoadingCatalog(false);
    }
  }, [id]);

  function addCustom() {
    const v = custom.trim();
    if (v && !picker.includes(v)) setPicker([...picker, v]);
    setCustom("");
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const cleaned = Object.fromEntries(ALIASES.map((a) => [a.key, models[a.key]?.trim() ?? ""]));
      const p = await api<ProfileView>(`/api/profiles/${encodeURIComponent(id)}`, { method: "PUT", body: { models: cleaned, availableModels: picker } });
      setProfiles((all) => all.map((x) => (x.id === p.id ? p : x)));
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const options = [...new Set([...catalog, ...picker])];

  return (
    <>
      <PageHeader
        title="Model Mapping"
        description="Choose which gateway model answers when Claude Code asks for Opus, Sonnet, Haiku or Fable."
        actions={
          <>
            <Select aria-label="Profile" value={id} onChange={(e) => setId(e.target.value)}>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Button onClick={save} disabled={saving || !id}>
              {saving ? <Loader2 className="animate-spin" /> : saved ? <Check /> : null}
              {saved ? "Saved" : "Save mapping"}
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      <Card className="divide-y">
        {ALIASES.map((a) => (
          <div key={a.key} className="grid grid-cols-[250px_1fr] items-center gap-4 px-5 py-3">
            <div>
              <Label htmlFor={`m-${a.key}`}>{a.label}</Label>
              <div className="font-mono text-[10px] text-muted-foreground">{a.env}</div>
            </div>
            <Input
              id={`m-${a.key}`}
              list="model-options"
              value={models[a.key] ?? ""}
              placeholder="Claude default"
              onChange={(e) => {
                setModels({ ...models, [a.key]: e.target.value });
                setSaved(false);
              }}
              className="font-mono text-[13px]"
              spellCheck={false}
            />
          </div>
        ))}
        <datalist id="model-options">
          {options.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground">Pick from the list or type any model ID, for example glm-5.4[1m].</p>

      <div className="mt-8 mb-3 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-semibold">Model picker</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            The models offered by /model in Claude Code. {picker.length} selected{catalogNote && ` · ${catalogNote}`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loadingCatalog || !id}>
          <RefreshCw className={loadingCatalog ? "animate-spin" : ""} />
          Refresh Catalog
        </Button>
      </div>
      <Card className="p-4">
        <div className="flex flex-wrap gap-2">
          {picker.map((m) => (
            <span key={m} className="inline-flex items-center gap-1 rounded-md bg-muted py-1 pr-1 pl-2.5 font-mono text-xs">
              {m}
              <button
                aria-label={`Remove ${m}`}
                onClick={() => {
                  setPicker(picker.filter((x) => x !== m));
                  setSaved(false);
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-border hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {!picker.length && <span className="text-[13px] text-muted-foreground">No models yet. Add one below.</span>}
        </div>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addCustom();
            setSaved(false);
          }}
        >
          <Input
            aria-label="Model ID to add"
            list="model-options"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="qwen/qwen3-coder-next"
            className="font-mono text-[13px]"
            spellCheck={false}
          />
          <Button type="submit" variant="outline" disabled={!custom.trim()}>
            <Plus />
            Add Custom Model
          </Button>
        </form>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">Saving updates the profile. Apply it to your folders from the Targets page.</p>
    </>
  );
}

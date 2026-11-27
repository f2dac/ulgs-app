"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { AccountCard } from "@/components/account";
import type { AccountView, AppSettings } from "@/lib/api";
import { cn } from "@/lib/utils";

const THEMES = [
  { id: "system", label: "System", icon: Monitor },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
] as const;

const TOGGLES: { key: keyof Omit<AppSettings, "theme">; label: string; hint: string }[] = [
  { key: "openAtLogin", label: "Run on startup", hint: "Open the app when you sign in to your computer." },
  { key: "alwaysOnTop", label: "Always on top", hint: "Keep the window above other windows." },
  { key: "closeToTray", label: "Close to tray", hint: "Closing the window keeps the app and its proxy running in the tray. Quit from the tray menu." },
];

export function SettingsPage({ account, onAccountChange }: { account: AccountView | null; onAccountChange: (a: AccountView) => void }) {
  const bridge = typeof window !== "undefined" ? window.llmgw : undefined;
  const [s, setS] = useState<AppSettings | null>(null);

  useEffect(() => {
    bridge?.getSettings?.().then(setS);
  }, [bridge]);

  async function update(patch: Partial<AppSettings>) {
    if (!bridge?.setSettings) return;
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    setS(await bridge.setSettings(patch));
  }

  return (
    <>
      <PageHeader title="Settings" description="How the app looks and behaves on this computer." />
      <div className="mb-4">
        <AccountCard account={account} onChange={onAccountChange} />
      </div>
      {!bridge?.getSettings ? (
        <p className="text-[13px] text-muted-foreground">Settings are available in the desktop app.</p>
      ) : (
        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-3 font-semibold">Appearance</div>
            <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-3">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  role="radio"
                  aria-checked={s?.theme === t.id}
                  onClick={() => update({ theme: t.id })}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-md border px-3 py-3 text-sm transition-colors",
                    s?.theme === t.id ? "border-primary bg-accent font-medium text-primary" : "hover:bg-muted",
                  )}
                >
                  <t.icon className="size-4" />
                  {t.label}
                </button>
              ))}
            </div>
          </Card>
          <Card className="divide-y">
            {TOGGLES.map((t) => (
              <div key={t.key} className="flex items-center justify-between gap-4 p-5">
                <div>
                  <label htmlFor={`set-${t.key}`} className="font-medium">
                    {t.label}
                  </label>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t.hint}</p>
                </div>
                <Switch id={`set-${t.key}`} checked={Boolean(s?.[t.key])} onCheckedChange={(v) => update({ [t.key]: v })} />
              </div>
            ))}
          </Card>
        </div>
      )}
    </>
  );
}

"use client";
import { Bot, FolderGit2, Network, Settings, Shuffle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SignInScreen, tierLabel } from "@/components/account";
import { AgentsPage } from "@/components/agents";
import { MappingPage } from "@/components/mapping";
import { ProvidersPage } from "@/components/providers";
import { SettingsPage } from "@/components/settings";
import { TargetsPage } from "@/components/targets";
import { Badge } from "@/components/ui/badge";
import { api, apiBase, type AccountView } from "@/lib/api";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "providers", label: "Providers", icon: Network },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "mapping", label: "Model Mapping", icon: Shuffle },
  { id: "targets", label: "Targets", icon: FolderGit2 },
  { id: "settings", label: "Settings", icon: Settings },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function Home() {
  const [tab, setTab] = useState<Tab>("providers");
  const [online, setOnline] = useState<boolean | null>(null);

  const ping = useCallback(() => {
    api("/health")
      .then(() => setOnline(true))
      .catch(() => setOnline(false));
  }, []);

  useEffect(() => {
    ping();
    const t = setInterval(ping, 4000);
    return () => clearInterval(t);
  }, [ping]);

  // Account: poll fast while signing in, slower once active so a lost seat brings back the Sign in screen.
  const [account, setAccount] = useState<AccountView | null>(null);
  const loadAccount = useCallback(() => {
    api<AccountView>("/api/account")
      .then(setAccount)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!online) return;
    loadAccount();
    const t = setInterval(loadAccount, account?.phase === "active" ? 10000 : 2000);
    return () => clearInterval(t);
  }, [online, loadAccount, account?.phase]);
  const signedIn = account?.phase === "active";

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r bg-sidebar">
        <div className="drag px-5 pt-6 pb-5">
          <div className="text-[15px] font-semibold tracking-tight">LLM Gateway Switcher</div>
          <div className="mt-0.5 text-xs text-muted-foreground">Claude Code, Claude Desktop + 19 agents · v2.1</div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              disabled={!signedIn}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors",
                tab === t.id ? "bg-accent font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                !signedIn && "pointer-events-none opacity-50",
              )}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          ))}
        </nav>
        <div className="border-t p-4">
          {signedIn && (
            <div className="mb-3 min-w-0">
              <div className="truncate text-xs font-medium">{account.user?.email}</div>
              <div className="text-[11px] text-muted-foreground">{tierLabel(account.entitlement)}</div>
            </div>
          )}
          <Badge tone={online ? "success" : online === false ? "danger" : "neutral"} dot>
            {online ? "Server and proxy running" : online === false ? "Server offline" : "Connecting…"}
          </Badge>
          <div className="mt-2 font-mono text-[11px] text-muted-foreground">{apiBase().replace(/^https?:\/\//, "")}</div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-8">
          {online === false ? (
            <div className="rounded-lg border border-dashed p-10 text-center">
              <div className="font-medium">The llmgw server is not running</div>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Start it in a terminal with <code className="rounded bg-muted px-1.5 py-0.5 font-mono">llmgw serve</code>. This page reconnects by itself.
              </p>
            </div>
          ) : !signedIn ? (
            <SignInScreen account={account ?? { phase: "loading", siteUrl: "", plansUrl: "" }} onChange={setAccount} />
          ) : (
            <>
              {tab === "providers" && <ProvidersPage />}
              {tab === "agents" && <AgentsPage />}
              {tab === "mapping" && <MappingPage />}
              {tab === "targets" && <TargetsPage />}
              {tab === "settings" && <SettingsPage account={account} onAccountChange={setAccount} />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

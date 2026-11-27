export interface Bridge {
  apiBase?: string;
  pickFolders?: () => Promise<string[]>;
  getSettings?: () => Promise<AppSettings>;
  setSettings?: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  /** shell.openExternal in the desktop app. */
  openExternal?: (url: string) => Promise<boolean>;
}

/** Open a web page in the default browser (shell.openExternal in the desktop app). */
export function openExternal(url: string): void {
  if (typeof window === "undefined") return;
  if (window.llmgw?.openExternal) void window.llmgw.openExternal(url);
  else window.open(url, "_blank", "noopener");
}

export interface Entitlement {
  tier: "enterprise" | "personal" | "trial" | "none";
  maxActiveClients: number | null;
  via: { planId: string; ownerEmail: string | null; own: boolean } | null;
  trial: { startedAt: string | null; endsAt: string | null; active: boolean; used: boolean };
}

export interface AccountView {
  phase: "loading" | "signed-out" | "signing-in" | "seat-in-use" | "needs-plan" | "active" | "error";
  user?: { email: string | null; name: string | null };
  entitlement?: Entitlement;
  code?: string;
  message?: string;
  seats?: { deviceId: string; name: string; platform: string; lastSeen: string }[];
  userCode?: string;
  verifyUrl?: string;
  offline?: boolean;
  siteUrl: string;
  plansUrl: string;
}

export interface AppSettings {
  theme: "system" | "light" | "dark";
  openAtLogin: boolean;
  alwaysOnTop: boolean;
  closeToTray: boolean;
}

declare global {
  interface Window {
    llmgw?: Bridge;
  }
}

export interface ProfileView {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  hasApiKey: boolean;
  /** saved = encrypted in the app; env = read from an environment variable. */
  keySource: "saved" | "env" | null;
  keyEnv: string | null;
  keyHint: string | null;
  models: Partial<Record<Alias, string>>;
  availableModels: string[];
  modelDiscovery?: boolean;
}

export interface ProviderView {
  id: string;
  name: string;
  description: string;
  transport: "anthropic-native" | "proxy" | "default";
  defaultBaseUrl: string;
  baseUrlLocked: boolean;
  needsApiKey: boolean;
  keyUrl: string;
  group: "gateway" | "anthropic-compatible" | "openai" | "local" | "default";
  envKeys: string[];
  status: "active" | "connected" | "disconnected";
  profiles: ProfileView[];
}

export interface TestResult {
  success: boolean;
  status?: number;
  latency: number;
  modelCount?: number;
  error?: string;
}

export interface TargetState {
  target: { id: string; kind: "user" | "project"; path: string; label: string };
  file: string;
  exists: boolean;
  baseUrl: string | null;
  gateway: string;
  error?: string;
}

export interface SwitchResult {
  targetId: string;
  label: string;
  file: string;
  status: "applied" | "unchanged" | "dry-run" | "error";
  changes: { key: string; before: string | null; after: string | null }[];
  backup?: string;
  error?: string;
}

export type Alias = "opus" | "sonnet" | "haiku" | "fable" | "smallFast";

export const ALIASES: { key: Alias; label: string; env: string }[] = [
  { key: "opus", label: "Opus", env: "ANTHROPIC_DEFAULT_OPUS_MODEL" },
  { key: "sonnet", label: "Sonnet", env: "ANTHROPIC_DEFAULT_SONNET_MODEL" },
  { key: "haiku", label: "Haiku", env: "ANTHROPIC_DEFAULT_HAIKU_MODEL" },
  { key: "fable", label: "Fable", env: "ANTHROPIC_DEFAULT_FABLE_MODEL" },
  { key: "smallFast", label: "Small / Fast", env: "ANTHROPIC_SMALL_FAST_MODEL" },
];

export function apiBase(): string {
  if (typeof window !== "undefined" && window.llmgw?.apiBase) return window.llmgw.apiBase;
  return process.env.NEXT_PUBLIC_LLMGW_API ?? "http://127.0.0.1:3456";
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiBase() + path, {
      method: init?.method ?? "GET",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error("Cannot reach the llmgw server. Start it with: llmgw serve");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export type ApiStyle = "anthropic" | "openai" | "responses" | "gemini";

export interface AgentView {
  id: string;
  name: string;
  vendor: string;
  kind: "cli" | "ide-extension" | "editor";
  support: "auto" | "partial" | "manual";
  api: ApiStyle[];
  paths: { win: string; mac: string }[];
  files: string[];
  docs: string;
  note?: string;
  installed: boolean;
  detectedAt: string | null;
  enabled: boolean;
  compatible: boolean | null;
  manual?: string[];
  install: { win?: string; mac?: string; url?: string; command: string | null };
}

export interface AgentResult {
  agentId: string;
  name: string;
  status: "applied" | "reset" | "unchanged" | "dry-run" | "skipped" | "manual" | "error";
  files: { file: string; status: string; backup?: string }[];
  endpoint?: { style: ApiStyle; baseUrl: string };
  message?: string;
}

export interface SelectResult {
  profileId: string;
  agents: AgentResult[];
}

export interface JobView {
  id: string;
  agentId: string;
  name: string;
  command: string;
  done: boolean;
  exitCode: number | null;
  total: number;
  lines: string[];
}

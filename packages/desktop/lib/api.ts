export interface Bridge {
  apiBase?: string;
  pickFolders?: () => Promise<string[]>;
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

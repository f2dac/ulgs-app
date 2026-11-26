"use client";
import { CheckCircle2, CircleSlash, Hand, MinusCircle, XCircle } from "lucide-react";
import type { AgentResult } from "@/lib/api";
import { cn } from "@/lib/utils";

const LOOK: Record<AgentResult["status"], { icon: typeof CheckCircle2; cls: string; label: string }> = {
  applied: { icon: CheckCircle2, cls: "text-success", label: "Switched" },
  reset: { icon: CheckCircle2, cls: "text-success", label: "Reset to default" },
  unchanged: { icon: MinusCircle, cls: "text-muted-foreground", label: "Already set" },
  "dry-run": { icon: MinusCircle, cls: "text-muted-foreground", label: "Would change" },
  skipped: { icon: CircleSlash, cls: "text-warning", label: "Skipped" },
  manual: { icon: Hand, cls: "text-warning", label: "Set it in the app" },
  error: { icon: XCircle, cls: "text-destructive", label: "Failed" },
};

/** One line per agent after a Select or an Apply. */
export function AgentResults({ results }: { results: AgentResult[] }) {
  return (
    <ul className="space-y-1.5" aria-label="Agent results">
      {results.map((r) => {
        const l = LOOK[r.status];
        return (
          <li key={r.agentId} className="text-[13px]">
            <div className="flex items-center gap-2">
              <l.icon className={cn("size-4 shrink-0", l.cls)} />
              <span className="font-medium">{r.name}</span>
              <span className={cn("text-xs", l.cls)}>{l.label}</span>
              {r.endpoint && <code className="truncate font-mono text-[11px] text-muted-foreground">{r.endpoint.baseUrl}</code>}
            </div>
            {r.message && <pre className="mt-1 ml-6 whitespace-pre-wrap font-sans text-xs text-muted-foreground">{r.message}</pre>}
          </li>
        );
      })}
    </ul>
  );
}

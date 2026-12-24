import type { ApprovalRecord, Bootstrap, Checkpoint, MemoryEntry, Metrics, RunPlan, RunRecord, SessionRecord, Settings, TaskTemplate, TraceEvent } from "./types";

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "HTTP " + res.status);
  return res.json() as Promise<T>;
}

export const api = {
  bootstrap: () => json<Bootstrap>("/api/bootstrap"),
  metrics: () => json<Metrics>("/api/metrics"),
  session: (id: string) => json<SessionRecord>("/api/sessions/" + id),
  createSession: (title?: string) => json<SessionRecord>("/api/sessions", { method: "POST", body: JSON.stringify({ title }) }),
  deleteSession: (id: string) => json<{ ok: boolean }>("/api/sessions/" + id, { method: "DELETE" }),
  renameSession: (id: string, title: string) => json<SessionRecord>("/api/sessions/" + id, {
    method: "PATCH", body: JSON.stringify({ title }),
  }),
  startRun: (sessionId: string, prompt: string, plan?: { plan?: RunPlan; skipSteps?: string[]; context?: string[] }) => json<{ run: RunRecord; session: SessionRecord }>("/api/runs", {
    method: "POST", body: JSON.stringify({ sessionId, prompt, ...(plan || {}) }),
  }),
  previewPlan: (prompt: string, settings?: Partial<Settings>, context?: string[], templateId?: string, params?: Record<string, string>) => json<{ plan: RunPlan; tools: Bootstrap["tools"]; prompt?: string }>("/api/plan", {
    method: "POST", body: JSON.stringify({ prompt, settings, context, templateId, params }),
  }),
  approve: (runId: string, decision: "once" | "always" | "denied") => json<{ ok: boolean; record: ApprovalRecord | null }>(
    "/api/runs/" + runId + "/approve", { method: "POST", body: JSON.stringify({ decision }) }),
  cancel: (runId: string) => json<{ ok: boolean }>("/api/runs/" + runId + "/cancel", { method: "POST" }),
  settings: (patch: Partial<Settings>) => json<Settings>("/api/settings", { method: "POST", body: JSON.stringify(patch) }),
  file: (path: string) => json<{ path: string; content: string }>("/api/file?path=" + encodeURIComponent(path)),
  memory: () => json<MemoryEntry[]>("/api/memory"),
  addMemory: (key: string, value: string, tags: string[]) => json<MemoryEntry>("/api/memory", {
    method: "POST", body: JSON.stringify({ key, value, tags }),
  }),
  deleteMemory: (id: string) => json<{ ok: boolean }>("/api/memory/" + id, { method: "DELETE" }),
  approvals: () => json<ApprovalRecord[]>("/api/approvals"),
  templates: () => json<TaskTemplate[]>("/api/templates"),
  checkpoints: (runId: string) => json<Checkpoint[]>("/api/runs/" + runId + "/checkpoints"),
  restoreCheckpoint: (runId: string, stepId: string) => json<{ ok: boolean; error?: string; checkpoint?: Checkpoint }>("/api/runs/" + runId + "/checkpoints/" + stepId + "/restore", { method: "POST" }),
  branchRun: (runId: string, stepId: string) => json<{ run: RunRecord }>("/api/runs/" + runId + "/branch", { method: "POST", body: JSON.stringify({ stepId }) }),
  versions: (path: string) => json<{ path: string; version: number; ts: number; size: number }[]>("/api/versions?path=" + encodeURIComponent(path)),
  version: (path: string, v: number) => json<{ path: string; version: number; content: string }>("/api/version?path=" + encodeURIComponent(path) + "&v=" + v),
  exportSession: (id: string) => fetch("/api/sessions/" + id + "/export").then((r) => r.blob()),
  importSession: (payload: unknown) => json<{ ok: boolean; sessionId: string; runs: number }>("/api/import", { method: "POST", body: JSON.stringify(payload) }),
  traceJsonl: (runId: string) => fetch("/api/runs/" + runId + "/trace.jsonl").then((r) => r.text()),
  stream(runId: string, onEvent: (event: TraceEvent) => void) {
    const es = new EventSource("/api/runs/" + runId + "/stream");
    es.addEventListener("trace", (msg) => {
      try { onEvent(JSON.parse((msg as MessageEvent).data) as TraceEvent); } catch { /* ignore */ }
    });
    return () => es.close();
  },
};
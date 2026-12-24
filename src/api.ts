import type { ApprovalRecord, Bootstrap, Checkpoint, MemoryEntry, Metrics, RunPlan, RunRecord, SessionRecord, Settings, TaskTemplate, TraceEvent, WorkspaceNode } from "./types";

export interface HealthInfo {
  ok: boolean; version: string; uptimeMs: number; ts: number;
  sessions: number; runs: number; workspace: { files: number; bytes: number }; provider: string;
}

export interface SearchResults {
  sessions: { id: string; title: string; runs: number; updatedAt: number }[];
  runs: { id: string; sessionId: string; prompt: string; status: string; createdAt: number }[];
  memory: { id: string; key: string; value: string; tags: string[] }[];
  files: string[];
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "HTTP " + res.status);
    return res.json() as Promise<T>;
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("请求超时，请检查本地服务是否运行");
    throw e;
  } finally {
    window.clearTimeout(timer);
  }
}

async function jsonWithRetry<T>(url: string, init?: RequestInit, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await json<T>(url, init);
    } catch (e) {
      last = e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
  throw last;
}

export const api = {
  bootstrap: () => jsonWithRetry<Bootstrap>("/api/bootstrap"),
  health: () => json<HealthInfo>("/api/health"),
  search: (q: string) => json<SearchResults>("/api/search?q=" + encodeURIComponent(q)),
  metrics: () => json<Metrics>("/api/metrics"),
  session: (id: string) => json<SessionRecord>("/api/sessions/" + id),
  createSession: (title?: string) => json<SessionRecord>("/api/sessions", { method: "POST", body: JSON.stringify({ title }) }),
  deleteSession: (id: string) => json<{ ok: boolean }>("/api/sessions/" + id, { method: "DELETE" }),
  duplicateSession: (id: string) => json<SessionRecord>("/api/sessions/" + id + "/duplicate", { method: "POST" }),
  renameSession: (id: string, title: string) => json<SessionRecord>("/api/sessions/" + id, {
    method: "PATCH", body: JSON.stringify({ title }),
  }),
  startRun: (sessionId: string, prompt: string, plan?: { plan?: RunPlan; skipSteps?: string[]; context?: string[] }) => json<{ run: RunRecord; session: SessionRecord }>("/api/runs", {
    method: "POST", body: JSON.stringify({ sessionId, prompt, ...(plan || {}) }),
  }),
  retryRun: (runId: string) => json<{ run: RunRecord; session: SessionRecord }>("/api/runs/" + runId + "/retry", { method: "POST" }),
  previewPlan: (prompt: string, settings?: Partial<Settings>, context?: string[], templateId?: string, params?: Record<string, string>) => json<{ plan: RunPlan; tools: Bootstrap["tools"]; prompt?: string }>("/api/plan", {
    method: "POST", body: JSON.stringify({ prompt, settings, context, templateId, params }),
  }),
  approve: (runId: string, decision: "once" | "always" | "denied") => json<{ ok: boolean; record: ApprovalRecord | null }>(
    "/api/runs/" + runId + "/approve", { method: "POST", body: JSON.stringify({ decision }) }),
  cancel: (runId: string) => json<{ ok: boolean }>("/api/runs/" + runId + "/cancel", { method: "POST" }),
  settings: (patch: Partial<Settings>) => json<Settings>("/api/settings", { method: "POST", body: JSON.stringify(patch) }),
  file: (path: string) => json<{ path: string; content: string }>("/api/file?path=" + encodeURIComponent(path)),
  writeFile: (path: string, content: string) => json<{ path: string; bytes: number; version: number; workspace: WorkspaceNode[] }>("/api/file", {
    method: "POST", body: JSON.stringify({ path, content }),
  }),
  deleteFile: (path: string) => json<{ path: string; workspace: WorkspaceNode[] }>("/api/file?path=" + encodeURIComponent(path), { method: "DELETE" }),
  memory: () => json<MemoryEntry[]>("/api/memory"),
  addMemory: (key: string, value: string, tags: string[]) => json<MemoryEntry>("/api/memory", {
    method: "POST", body: JSON.stringify({ key, value, tags }),
  }),
  updateMemory: (id: string, patch: Partial<Pick<MemoryEntry, "key" | "value" | "tags">>) => json<MemoryEntry>("/api/memory/" + id, {
    method: "PATCH", body: JSON.stringify(patch),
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
  metricsCsv: () => fetch("/api/metrics.csv").then((r) => r.text()),
  stream(runId: string, onEvent: (event: TraceEvent) => void, onStatus?: (s: "live" | "reconnecting" | "closed") => void) {
    let closed = false;
    let es: EventSource | null = null;
    let attempt = 0;
    let timer: number | null = null;
    const connect = () => {
      if (closed) return;
      es = new EventSource("/api/runs/" + runId + "/stream");
      es.addEventListener("trace", (msg) => {
        attempt = 0;
        onStatus?.("live");
        try { onEvent(JSON.parse((msg as MessageEvent).data) as TraceEvent); } catch { /* ignore */ }
      });
      es.onerror = () => {
        if (closed) return;
        es?.close();
        attempt++;
        onStatus?.("reconnecting");
        timer = window.setTimeout(connect, Math.min(5000, 500 * 2 ** attempt));
      };
    };
    connect();
    return () => {
      closed = true;
      if (timer) window.clearTimeout(timer);
      es?.close();
      onStatus?.("closed");
    };
  },
};

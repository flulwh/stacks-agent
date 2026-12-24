import fs from "node:fs";
import path from "node:path";
import type { ApprovalRecord, SessionRecord, Settings, TaskTemplate, TraceEvent } from "./types.ts";

export const DATA_DIR = path.resolve(process.cwd(), "data");
export const WORKSPACE_DIR = path.join(DATA_DIR, "workspace");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const MEMORY_FILE = path.join(DATA_DIR, "memory.json");
const APPROVALS_FILE = path.join(DATA_DIR, "approvals.json");
export const CHECKPOINTS_DIR = path.join(DATA_DIR, "checkpoints");
export const VERSIONS_DIR = path.join(DATA_DIR, "versions");
const VERSIONS_FILE = path.join(DATA_DIR, "versions.json");
const TRACES_DIR = path.join(DATA_DIR, "traces");
const TEMPLATES_FILE = path.join(DATA_DIR, "templates.json");

export const defaultSettings: Settings = {
  provider: "local",
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-chat",
  apiKey: "",
  apiFormat: "chat",
  reasoningEffort: "balanced",
  enableThinking: true,
  maxTokens: 2048,
  effort: "balanced",
  providers: [],
  maxSteps: 8,
  autoApproveLowRisk: true,
  budgetUsd: 0.5,
  currency: "USD",
  approvalPolicy: [
    { id: "pol-default", tool: "*", action: "ask", note: "高风险工具默认请求人工确认" },
  ],
};

export function ensureDir(dir: string) { fs.mkdirSync(dir, { recursive: true }); }
function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; }
  catch { return fallback; }
}
function writeJson(file: string, value: unknown) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}

export function loadSessions(): SessionRecord[] {
  return readJson<SessionRecord[]>(SESSIONS_FILE, []);
}
export function saveSessions(sessions: SessionRecord[]) {
  const trimmed = sessions.slice(-40).map((s) => ({
    ...s,
    runs: s.runs.slice(-25).map((r) => ({ ...r, events: r.events.slice(-2000) })),
  }));
  writeJson(SESSIONS_FILE, trimmed);
}
export function loadSettings(): Settings {
  const merged = { ...defaultSettings, ...readJson<Partial<Settings>>(SETTINGS_FILE, {}) };
  if (!merged.providers || merged.providers.length === 0) {
    merged.providers = [
      { id: "deepseek", name: "DeepSeek", kind: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: merged.apiKey || "", model: "deepseek-chat", apiFormat: "chat", models: ["deepseek-chat", "deepseek-reasoner"] },
      { id: "openai", name: "OpenAI", kind: "openai", baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4.1", apiFormat: "responses", models: ["gpt-5", "gpt-4.1", "o4-mini"] },
      { id: "anthropic", name: "Anthropic", kind: "anthropic", baseUrl: "https://api.anthropic.com/v1", apiKey: "", model: "claude-sonnet-4-5", apiFormat: "messages", models: ["claude-sonnet-4-5", "claude-haiku-4-5"] },
      { id: "google", name: "Google", kind: "custom", baseUrl: "https://generativelanguage.googleapis.com/v1beta", apiKey: "", model: "gemini-2.5-pro", apiFormat: "gemini", models: ["gemini-2.5-pro", "gemini-2.5-flash"] },
      { id: "openrouter", name: "OpenRouter", kind: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: "", model: "deepseek/deepseek-chat", apiFormat: "chat", models: ["deepseek/deepseek-chat", "openai/gpt-4.1", "anthropic/claude-sonnet-4-5"] },
    ];
  }
  return merged;
}
export function saveSettings(settings: Settings) { writeJson(SETTINGS_FILE, settings); }

export interface MemoryEntry { id: string; key: string; value: string; tags: string[]; createdAt: number; }
export function loadMemory(): MemoryEntry[] { return readJson<MemoryEntry[]>(MEMORY_FILE, []); }
export function saveMemory(entries: MemoryEntry[]) { writeJson(MEMORY_FILE, entries.slice(-300)); }
export function loadApprovals(): ApprovalRecord[] { return readJson<ApprovalRecord[]>(APPROVALS_FILE, []); }
export function saveApprovals(entries: ApprovalRecord[]) { writeJson(APPROVALS_FILE, entries.slice(-200)); }

export function uid(prefix: string) {
  return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

export interface WorkspaceNode {
  id: string; label: string; path: string; type: "file" | "dir";
  size?: number; children?: WorkspaceNode[];
}

export function workspaceTree(dir = WORKSPACE_DIR, rel = ""): WorkspaceNode[] {
  if (!fs.existsSync(dir)) return [];
  const out: WorkspaceNode[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    const p = rel ? rel + "/" + entry.name : entry.name;
    if (entry.isDirectory()) {
      out.push({ id: p, label: entry.name, path: p, type: "dir", children: workspaceTree(full, p) });
    } else {
      out.push({ id: p, label: entry.name, path: p, type: "file", size: fs.statSync(full).size });
    }
  }
  return out;
}

export function safeResolve(argPath: string): string {
  const cleaned = String(argPath || "").split(String.fromCharCode(92)).join("/").replace(/^\/+/, "");
  const full = path.resolve(WORKSPACE_DIR, cleaned);
  if (full !== WORKSPACE_DIR && !full.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error("Path escapes sandbox: " + argPath);
  }
  return full;
}

export function seedWorkspace() {
  ensureDir(WORKSPACE_DIR);
  const files: Record<string, string> = {
    "README.md": [
      "# Northwind Ops · 沙箱",
      "",
      "This workspace is the real filesystem that this workbench reads and writes.",
      "Every file operation is scoped to this directory and recorded in the run trace.",
      "",
      "## Datasets",
      "- data/sales.csv — 18 months of regional revenue and cost",
      "- data/incidents.json — production incidents with severity and MTTR",
      "",
      "## Try asking",
      "- 分析 data/sales.csv 的收入趋势与最赚钱的区域",
      "- 汇总 data/incidents.json 里的高危事故并写入 docs/triage.md",
      "- 审查 src/ 里的代码并把结论写进 docs/audit.md",
    ].join("\n"),
    "src/analytics.ts": [
      "// Regional revenue analytics helpers",
      "export interface Sale { region: string; month: string; revenue: number; cost: number; deals: number }",
      "",
      "export function margin(s: Sale): number {",
      "  return (s.revenue - s.cost) / Math.max(1, s.revenue);",
      "}",
      "",
      "export function groupByRegion(rows: Sale[]): Record<string, number> {",
      "  const out: Record<string, number> = {};",
      "  for (const r of rows) out[r.region] = (out[r.region] ?? 0) + r.revenue;",
      "  return out;",
      "}",
      "",
      "export function growth(first: number, last: number): number {",
      "  return first > 0 ? (last - first) / first : 0;",
      "}",
    ].join("\n"),
    "src/retry.ts": [
      "// Exponential backoff with jitter",
      "export function backoff(attempt: number, baseMs = 250): number {",
      "  return Math.min(8000, baseMs * 2 ** attempt) + Math.floor(Math.random() * 100);",
      "}",
      "",
      "export async function withRetry<T>(fn: () => Promise<T>, times = 3): Promise<T> {",
      "  let last: unknown;",
      "  for (let i = 0; i < times; i++) {",
      "    try { return await fn(); } catch (e) { last = e; await new Promise(r => setTimeout(r, backoff(i))); }",
      "  }",
      "  throw last;",
      "}",
    ].join("\n"),
    "docs/runbook.md": [
      "# Incident Runbook",
      "",
      "1. Triage severity P0/P1 within 5 minutes.",
      "2. Assign an owner and open a timeline entry.",
      "3. Mitigate before root-cause analysis.",
      "4. Write a postmortem with action items.",
    ].join("\n"),
    "config/policy.json": JSON.stringify({
      sandboxRoot: "./data/workspace",
      highRiskTools: ["fs.write", "http.fetch", "shell.exec"],
      maxSteps: 8,
      budgetUsd: 0.5,
      allowNetwork: false,
    }, null, 2),
    "data/incidents.json": JSON.stringify([
      { id: "INC-1042", service: "payments-api", severity: "P0", mttrMin: 42, status: "resolved", cause: "db pool exhaustion" },
      { id: "INC-1043", service: "auth-gateway", severity: "P1", mttrMin: 18, status: "resolved", cause: "stale jwt cache" },
      { id: "INC-1044", service: "search-index", severity: "P2", mttrMin: 95, status: "resolved", cause: "reindex lock" },
      { id: "INC-1045", service: "webhook-relay", severity: "P1", mttrMin: 27, status: "resolved", cause: "retry storm" },
      { id: "INC-1046", service: "billing-worker", severity: "P0", mttrMin: 63, status: "resolved", cause: "idempotency key collision" },
      { id: "INC-1047", service: "cdn-edge", severity: "P2", mttrMin: 12, status: "resolved", cause: "bad cache purge" },
      { id: "INC-1048", service: "payments-api", severity: "P1", mttrMin: 21, status: "mitigated", cause: "upstream timeout" },
      { id: "INC-1049", service: "notify-svc", severity: "P3", mttrMin: 8, status: "resolved", cause: "queue lag" },
    ], null, 2),
  };
  const regions = ["APAC", "EMEA", "NA", "LATAM"];
  const rows = ["region,month,revenue,cost,deals"];
  for (let m = 1; m <= 18; m++) {
    const month = "2025-" + String(((m - 1) % 12) + 1).padStart(2, "0");
    regions.forEach((region, idx) => {
      const base = [52000, 41000, 68000, 19000][idx];
      const trend = 1 + m * 0.028;
      const wave = 1 + 0.08 * Math.sin(m * 0.9 + idx);
      const revenue = Math.round(base * trend * wave);
      const cost = Math.round(revenue * ([0.61, 0.58, 0.55, 0.67][idx] - m * 0.003));
      const deals = Math.round(revenue / ([1900, 1650, 2400, 1400][idx]));
      rows.push(region + "," + month + "," + revenue + "," + cost + "," + deals);
    });
  }
  files["data/sales.csv"] = rows.join("\n");
  for (const [rel, text] of Object.entries(files)) {
    const full = safeResolve(rel);
    if (!fs.existsSync(full)) {
      ensureDir(path.dirname(full));
      fs.writeFileSync(full, text, "utf8");
    }
  }
}
export interface VersionEntry { path: string; version: number; ts: number; runId?: string; size: number; blob: string; }
function safeName(rel: string) { return rel.replace(/[^a-zA-Z0-9._-]+/g, "__"); }

export function recordVersion(relPath: string, content: string, runId?: string): number {
  const entries = readJson<VersionEntry[]>(VERSIONS_FILE, []);
  const mine = entries.filter((v) => v.path === relPath);
  const latest = mine.reduce<VersionEntry | undefined>((best, v) => (!best || v.version > best.version ? v : best), undefined);
  if (latest) {
    const prevFull = path.join(VERSIONS_DIR, latest.blob);
    if (fs.existsSync(prevFull) && fs.readFileSync(prevFull, "utf8") === content) return latest.version;
  }
  const version = (latest?.version || 0) + 1;
  ensureDir(VERSIONS_DIR);
  const blobName = safeName(relPath) + "__v" + version + ".txt";
  fs.writeFileSync(path.join(VERSIONS_DIR, blobName), content, "utf8");
  entries.push({ path: relPath, version, ts: Date.now(), runId, size: Buffer.byteLength(content, "utf8"), blob: blobName });
  writeJson(VERSIONS_FILE, entries.slice(-400));
  return version;
}
export function listVersions(relPath: string): VersionEntry[] {
  return readJson<VersionEntry[]>(VERSIONS_FILE, []).filter((v) => v.path === relPath).sort((a, b) => b.version - a.version);
}
export function readVersion(relPath: string, version: number): string | null {
  const hit = listVersions(relPath).find((v) => v.version === version);
  if (!hit) return null;
  const full = path.join(VERSIONS_DIR, hit.blob);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
}

export function appendTrace(runId: string, event: TraceEvent) {
  try {
    ensureDir(TRACES_DIR);
    fs.appendFileSync(path.join(TRACES_DIR, runId + ".jsonl"), JSON.stringify(event) + "\n", "utf8");
  } catch { /* trace file is best-effort */ }
}
export function readTrace(runId: string): string {
  const full = path.join(TRACES_DIR, runId + ".jsonl");
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
}

export function saveCheckpoint(runId: string, stepId: string, data: { path: string; before: string | null; after: string; createdAt: number }) {
  ensureDir(CHECKPOINTS_DIR);
  fs.writeFileSync(path.join(CHECKPOINTS_DIR, runId + "__" + stepId + ".json"), JSON.stringify({ runId, stepId, ...data }, null, 2), "utf8");
}

export function seedTemplates(): TaskTemplate[] {
  if (!fs.existsSync(TEMPLATES_FILE)) {
    const defaults: TaskTemplate[] = [
      { id: "tpl-sales", name: "销售分析报告", description: "聚合区域收入、计算头部占比并落地 Markdown 报告", prompt: "分析 data/sales.csv 在 {{scope}} 范围内的季度增长与区域占比，把报告写入 docs/sales-report.md", params: [{ key: "scope", label: "分析范围", defaultValue: "全部区域" }], tags: ["数据", "报告"] },
      { id: "tpl-incident", name: "事故分诊", description: "读取事故清单、估算 MTTR 并把处置建议写入文件", prompt: "排查 data/incidents.json 里的高优先级故障，委派子任务给出根因，并把处置建议写入 docs/triage.md", tags: ["运维", "分诊"] },
      { id: "tpl-audit", name: "代码审查", description: "审阅 src 下的关键逻辑与边界条件", prompt: "审查 src/analytics.ts 的空值与重试逻辑，给出可执行修改建议并写入 docs/audit.md", tags: ["代码"] },
      { id: "tpl-fetch", name: "网页资料抓取", description: "抓取公网页面并保存为笔记（需审批）", prompt: "抓取 {{url}} 的页面内容并写入 docs/web-notes.md", params: [{ key: "url", label: "目标 URL", defaultValue: "https://example.com" }], tags: ["网络"] },
      { id: "tpl-memory", name: "记忆回顾", description: "召回长期记忆并总结当前重点", prompt: "回顾已有记忆并总结本季度重点", tags: ["记忆"] },
    ];
    writeJson(TEMPLATES_FILE, defaults);
  }
  return readJson<TaskTemplate[]>(TEMPLATES_FILE, []);
}
export function loadTemplates(): TaskTemplate[] { return seedTemplates(); }
export function saveTemplates(list: TaskTemplate[]) { writeJson(TEMPLATES_FILE, list); }

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function writeWorkspaceFile(relPath: string, content: string): { path: string; bytes: number; version: number } {
  const rel = String(relPath || "").trim();
  if (!rel) throw new Error("path required");
  if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) throw new Error("File too large (max 2MB)");
  const full = safeResolve(rel);
  const existed = fs.existsSync(full);
  if (existed && fs.statSync(full).isDirectory()) throw new Error("Path is a directory");
  if (existed) recordVersion(rel, fs.readFileSync(full, "utf8"));
  const version = recordVersion(rel, content);
  ensureDir(path.dirname(full));
  fs.writeFileSync(full, content, "utf8");
  return { path: rel, bytes: Buffer.byteLength(content, "utf8"), version };
}

export function deleteWorkspaceFile(relPath: string): { path: string } {
  const rel = String(relPath || "").trim();
  if (!rel) throw new Error("path required");
  const full = safeResolve(rel);
  if (!fs.existsSync(full)) throw new Error("File not found");
  if (fs.statSync(full).isDirectory()) throw new Error("Cannot delete directory");
  recordVersion(rel, fs.readFileSync(full, "utf8"));
  fs.rmSync(full);
  return { path: rel };
}

export function workspaceStats(): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else { files++; bytes += fs.statSync(full).size; }
    }
  };
  walk(WORKSPACE_DIR);
  return { files, bytes };
}
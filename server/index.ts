import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { seedWorkspace, safeResolve, workspaceTree, loadMemory, loadTemplates, readTrace, writeWorkspaceFile, deleteWorkspaceFile, workspaceStats } from "./store.ts";
import { TOOL_SPECS } from "./tools.ts";
import { RunEngine } from "./runner.ts";
import { planLocally, llmJsonPlan } from "./planner.ts";
import { MODEL_SERVICES, REASONING_LEVELS, resolveProvider } from "./llm.ts";
import type { RunPlan, TraceEvent } from "./types.ts";

const PORT = Number(process.env.PORT || 4177);
const HOST = process.env.HOST || "0.0.0.0";
const VERSION = process.env.npm_package_version || "1.1.0";
const STARTED_AT = Date.now();
seedWorkspace();
const engine = new RunEngine();
if (engine.getSessions().length === 0) engine.createSession("默认工作台");

function securityHeaders(res: http.ServerResponse) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "SAMEORIGIN");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cross-origin-resource-policy", "same-origin");
}

const DIST_DIR = path.resolve(process.cwd(), "dist");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function sendFile(res: http.ServerResponse, file: string) {
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const data = fs.readFileSync(file);
  securityHeaders(res);
  res.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
  res.end(data);
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  // SPA fallback for client-side routes; never serve files outside dist/.
  const raw = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const rel = raw === "" ? "index.html" : raw;
  const full = path.resolve(DIST_DIR, rel);
  const inDist = full === DIST_DIR || full.startsWith(DIST_DIR + path.sep);
  if (!inDist) return send(res, 403, { error: "Forbidden" });
  if (fs.existsSync(full) && fs.statSync(full).isFile()) return sendFile(res, full);
  const index = path.join(DIST_DIR, "index.html");
  if (fs.existsSync(index)) return sendFile(res, index);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end("<!doctype html><html><body><p>Frontend not built yet. Run <code>npm run build</code> first, or use <code>npm run dev</code>.</p></body></html>");
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  securityHeaders(res);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(data);
}

function flattenFiles(nodes: ReturnType<typeof workspaceTree>): string[] {
  // WorkspaceNode.path already carries the full relative path (workspaceTree builds it
  // by joining parent prefixes), so just collect file paths as-is.
  return nodes.flatMap((n) => (n.type === "file" ? [n.path] : flattenFiles(n.children || [])));
}

function aggregateMetrics() {
  const runs = engine.getSessions().flatMap((s) => s.runs);
  const events: TraceEvent[] = runs.flatMap((r) => r.events);
  const tools = events.filter((e) => e.type === "tool.result");
  const byTool = new Map<string, { ok: number; fail: number; totalMs: number }>();
  for (const e of tools) {
    const name = e.tool || "unknown";
    const cur = byTool.get(name) || { ok: 0, fail: 0, totalMs: 0 };
    const d = e.data as { ok?: boolean; durationMs?: number } | undefined;
    if (d?.ok) cur.ok++; else cur.fail++;
    cur.totalMs += d?.durationMs || 0;
    byTool.set(name, cur);
  }
  const totalTokens = runs.reduce((a, r) => a + r.stats.tokensIn + r.stats.tokensOut, 0);
  const totalCost = runs.reduce((a, r) => a + r.stats.costUsd, 0);
  const avgLatency = runs.length ? Math.round(runs.reduce((a, r) => a + r.stats.elapsedMs, 0) / runs.length) : 0;
  const successRate = tools.length ? Math.round((tools.filter((e) => (e.data as { ok?: boolean })?.ok).length / tools.length) * 100) : 100;
  const approvals = events.filter((e) => e.type === "approval.required").length;
  return {
    totalRuns: runs.length,
    totalTokens,
    totalCost: Number(totalCost.toFixed(5)),
    avgLatency,
    successRate,
    approvals,
    subRuns: runs.reduce((a, r) => a + r.stats.subRuns, 0),
    artifacts: runs.reduce((a, r) => a + r.artifacts.length, 0),
    byTool: [...byTool.entries()].map(([name, v]) => ({ name, ok: v.ok, fail: v.fail, avgMs: Math.round(v.totalMs / Math.max(1, v.ok + v.fail)) })),
    daily: buildDaily(runs),
    memoryCount: loadMemory().length,
  };
}

function buildDaily(runs: ReturnType<RunEngine["getSessions"]>[number]["runs"]) {
  const span = 14;
  const days = Array.from({ length: span }, (_, i) => {
    const back = span - 1 - i;
    if (back === 0) return "Today";
    const d = new Date();
    d.setDate(d.getDate() - back);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  });
  const values = Array.from({ length: span }, () => 0);
  const costs = Array.from({ length: span }, () => 0);
  const tokens = Array.from({ length: span }, () => 0);
  const now = Date.now();
  for (const r of runs) {
    const diff = Math.floor((now - r.createdAt) / 86400000);
    if (diff >= span) continue;
    const idx = span - 1 - Math.min(span - 1, Math.max(0, diff));
    values[idx]++;
    costs[idx] += r.stats.costUsd;
    tokens[idx] += r.stats.tokensIn + r.stats.tokensOut;
  }
  return { labels: days, values, costs: costs.map((c) => Number(c.toFixed(4))), tokens };
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 3 * 1024 * 1024) throw new Error("Request body too large (max 3MB)");
    chunks.push(c as Buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; }
  catch { return {}; }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1:" + PORT);
  const p = url.pathname;
  const method = req.method || "GET";
  const reqId = Math.random().toString(36).slice(2, 8);
  res.setHeader("x-request-id", reqId);
  const t0 = Date.now();
  res.on("finish", () => {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[${reqId}] ${method} ${p} ${res.statusCode} ${Date.now() - t0}ms`);
    }
  });
  try {
    if (method === "GET" && p === "/api/health") {
      const stats = workspaceStats();
      return send(res, 200, {
        ok: true, version: VERSION, uptimeMs: Date.now() - STARTED_AT, ts: Date.now(),
        sessions: engine.getSessions().length,
        runs: engine.getSessions().reduce((a, s) => a + s.runs.length, 0),
        workspace: stats, provider: engine.settings().provider,
      });
    }
    if (method === "GET" && p === "/api/search") {
      const q = String(url.searchParams.get("q") || "");
      const base = engine.searchAll(q);
      const files = flattenFiles(workspaceTree()).filter((f) => f.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
      return send(res, 200, { ...base, files });
    }
    if (method === "GET" && p === "/api/bootstrap") {
      return send(res, 200, {
        sessions: engine.getSessions(),
        tools: TOOL_SPECS,
        settings: engine.settings(),
        workspace: workspaceTree(),
        metrics: aggregateMetrics(),
        memory: engine.getMemory(),
        approvals: engine.getApprovals(),
        templates: loadTemplates(),
      });
    }
    if (method === "GET" && p === "/api/metrics") return send(res, 200, aggregateMetrics());
    if (method === "GET" && p === "/api/memory") return send(res, 200, engine.getMemory());
    if (method === "POST" && p === "/api/memory") {
      const body = await readBody(req);
      const key = String(body.key || "").trim();
      const value = String(body.value || "").trim();
      if (!key || !value) return send(res, 400, { error: "key and value required" });
      return send(res, 201, engine.addMemory(key, value, Array.isArray(body.tags) ? body.tags.map(String) : []));
    }
    const memoryMatch = p.match(/^\/api\/memory\/([\w-]+)$/);
    if (method === "DELETE" && memoryMatch) {
      engine.removeMemory(memoryMatch[1]);
      return send(res, 200, { ok: true });
    }
    if (method === "PATCH" && memoryMatch) {
      const body = await readBody(req);
      const updated = engine.updateMemory(memoryMatch[1], {
        key: body.key !== undefined ? String(body.key) : undefined,
        value: body.value !== undefined ? String(body.value) : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
      });
      return updated ? send(res, 200, updated) : send(res, 404, { error: "Memory not found" });
    }
    if (method === "GET" && p === "/api/approvals") return send(res, 200, engine.getApprovals());
    if (method === "GET" && p === "/api/metrics.csv") {
      const m = aggregateMetrics();
      const lines = ["metric,value", `totalRuns,${m.totalRuns}`, `totalTokens,${m.totalTokens}`, `totalCost,${m.totalCost}`, `avgLatencyMs,${m.avgLatency}`, `successRate,${m.successRate}`, `approvals,${m.approvals}`, `subRuns,${m.subRuns}`, `artifacts,${m.artifacts}`, `memoryCount,${m.memoryCount}`, "", "tool,ok,fail,avgMs", ...m.byTool.map((t) => `${t.name},${t.ok},${t.fail},${t.avgMs}`), "", "day,runs,cost,tokens", ...m.daily.labels.map((l, i) => `${l},${m.daily.values[i]},${m.daily.costs[i]},${m.daily.tokens[i]}`)];
      securityHeaders(res);
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=stacks-metrics.csv" });
      return res.end(lines.join("\n"));
    }

if (method === "GET" && p === "/api/templates") return send(res, 200, loadTemplates());
    if (method === "POST" && p === "/api/plan") {
      const body = await readBody(req);
      let prompt = String(body.prompt || "").trim();
      const tplId = String(body.templateId || "");
      if (tplId) {
        const tpl = loadTemplates().find((t) => t.id === tplId);
        if (tpl) {
          prompt = tpl.prompt;
          const params = (body.params || {}) as Record<string, string>;
          for (const prm of tpl.params || []) prompt = prompt.replace(new RegExp("\\{\\{" + prm.key + "\\}\\}", "g"), String(params[prm.key] ?? prm.defaultValue));
        }
      }
      if (!prompt) return send(res, 400, { error: "prompt required" });
      const tags = Array.isArray(body.context) ? body.context.map(String).filter(Boolean) : [];
      const effectivePrompt = tags.length ? prompt + "\n\n任务上下文：" + tags.join("、") : prompt;
      const settings = { ...engine.settings(), ...(body.settings as object || {}) };
      const plan = await llmJsonPlan(effectivePrompt, settings) || planLocally(effectivePrompt, settings);
      return send(res, 200, { plan, tools: TOOL_SPECS, prompt });
    }

    if (method === "GET" && p === "/api/sessions") return send(res, 200, engine.getSessions());
    if (method === "POST" && p === "/api/sessions") {
      const body = await readBody(req);
      return send(res, 201, engine.createSession(String(body.title || "新会话")));
    }
    const dupMatch = p.match(/^\/api\/sessions\/([\w-]+)\/duplicate$/);
    if (method === "POST" && dupMatch) {
      const copy = engine.duplicateSession(dupMatch[1]);
      return copy ? send(res, 201, copy) : send(res, 404, { error: "Session not found" });
    }
    const sessionMatch = p.match(/^\/api\/sessions\/([\w-]+)$/);
    if (sessionMatch) {
      const s = engine.getSession(sessionMatch[1]);
      if (!s) return send(res, 404, { error: "Session not found" });
      if (method === "GET") return send(res, 200, s);
      if (method === "DELETE") { engine.deleteSession(s.id); return send(res, 200, { ok: true }); }
      if (method === "PATCH") {
        const body = await readBody(req);
        return send(res, 200, engine.renameSession(s.id, String(body.title || "")));
      }
    }

    if (method === "POST" && p === "/api/runs") {
      const body = await readBody(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) return send(res, 400, { error: "prompt required" });
      const sessionId = String(body.sessionId || "");
      const run = engine.startRun(sessionId, prompt, {
        plan: body.plan as RunPlan | undefined,
        skipSteps: Array.isArray(body.skipSteps) ? body.skipSteps.map(String) : [],
        context: Array.isArray(body.context) ? body.context.map(String) : [],
      });
      return send(res, 201, { run, session: engine.getSession(run.sessionId) });
    }
    const streamMatch = p.match(/^\/api\/runs\/([\w-]+)\/stream$/);
    if (method === "GET" && streamMatch) {
      const run = engine.findRun(streamMatch[1]);
      if (!run) return send(res, 404, { error: "Run not found" });
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      res.write(": connected\n\n");
      for (const e of run.events) res.write("event: trace\ndata: " + JSON.stringify(e) + "\n\n");
      const unsubscribe = engine.subscribe(run.sessionId, (e) => {
        if (e.runId === run.id) res.write("event: trace\ndata: " + JSON.stringify(e) + "\n\n");
      });
      const ping = setInterval(() => res.write(": ping\n\n"), 20000);
      req.on("close", () => { clearInterval(ping); unsubscribe(); });
      return;
    }
    const approveMatch = p.match(/^\/api\/runs\/([\w-]+)\/approve$/);
    if (method === "POST" && approveMatch) {
      const body = await readBody(req);
      const decision = String(body.decision || "once") as "once" | "always" | "denied";
      const record = engine.approve(approveMatch[1], ["once", "always", "denied"].includes(decision) ? decision : "denied");
      return send(res, 200, { ok: !!record, record });
    }
    const cancelMatch = p.match(/^\/api\/runs\/([\w-]+)\/cancel$/);
    if (method === "POST" && cancelMatch) {
      engine.cancel(cancelMatch[1]);
      return send(res, 200, { ok: true });
    }
    const retryMatch = p.match(/^\/api\/runs\/([\w-]+)\/retry$/);
    if (method === "POST" && retryMatch) {
      const run = engine.retryRun(retryMatch[1]);
      return run ? send(res, 201, { run, session: engine.getSession(run.sessionId) }) : send(res, 400, { error: "Cannot retry this run" });
    }

    const cpMatch = p.match(/^\/api\/runs\/([\w-]+)\/checkpoints\/([\w-]+)\/restore$/);
    if (method === "POST" && cpMatch) {
      const r = engine.restoreCheckpoint(cpMatch[1], cpMatch[2]);
      return send(res, r.ok ? 200 : 404, r);
    }
    const cpListMatch = p.match(/^\/api\/runs\/([\w-]+)\/checkpoints$/);
    if (method === "GET" && cpListMatch) return send(res, 200, engine.listCheckpoints(cpListMatch[1]));
    const diffMatch = p.match(/^\/api\/runs\/([\w-]+)\/diff\/([\w-]+)$/);
    if (method === "GET" && diffMatch) {
      const d = engine.diffCheckpoints(diffMatch[1], diffMatch[2]);
      return d ? send(res, 200, d) : send(res, 404, { error: "Checkpoint not found" });
    }
    const branchMatch = p.match(/^\/api\/runs\/([\w-]+)\/branch$/);
    if (method === "POST" && branchMatch) {
      const body = await readBody(req);
      const run = engine.branchFrom(branchMatch[1], String(body.stepId || ""));
      return run ? send(res, 201, { run }) : send(res, 400, { error: "Cannot branch from this run" });
    }
    const traceMatch = p.match(/^\/api\/runs\/([\w-]+)\/trace\.jsonl$/);
    if (method === "GET" && traceMatch) {
      res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "content-disposition": "attachment; filename=" + traceMatch[1] + ".jsonl" });
      return res.end(engine.readTrace(traceMatch[1]));
    }
    if (method === "GET" && p === "/api/versions") {
      const rel = String(url.searchParams.get("path") || "");
      return send(res, 200, engine.fileVersions(rel));
    }
    if (method === "GET" && p === "/api/version") {
      const rel = String(url.searchParams.get("path") || "");
      const v = Number(url.searchParams.get("v") || "0");
      const content = engine.versionContent(rel, v);
      return content === null ? send(res, 404, { error: "Version not found" }) : send(res, 200, { path: rel, version: v, content });
    }
    const exportMatch = p.match(/^\/api\/sessions\/([\w-]+)\/export$/);
    if (method === "GET" && exportMatch) {
      const s = engine.getSession(exportMatch[1]);
      if (!s) return send(res, 404, { error: "Session not found" });
      const safe = { ...s, runs: s.runs.map((r) => ({ ...r, events: r.events })) };
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-disposition": "attachment; filename=" + s.id + ".json" });
      return res.end(JSON.stringify({ exportedAt: Date.now(), version: 1, session: safe, settings: { ...engine.settings(), apiKey: "" } }, null, 2));
    }
    if (method === "POST" && p === "/api/import") {
      const body = await readBody(req);
      const raw = body.session as { title?: string; runs?: unknown[] } | undefined;
      if (!raw || !Array.isArray(raw.runs)) return send(res, 400, { error: "Invalid import: session.runs required" });
      const s = engine.createSession(String(raw.title || "导入的会话"));
      for (const r of raw.runs as Record<string, unknown>[]) {
        if (!r || typeof r.prompt !== "string") continue;
        s.runs.push({
          id: String(r.id || "run_imported_" + Date.now()),
          sessionId: s.id, prompt: r.prompt, status: (r.status as RunPlan extends never ? never : "done") || "done",
          createdAt: Number(r.createdAt) || Date.now(), finishedAt: Number(r.finishedAt) || undefined,
          plan: r.plan as RunPlan | undefined, answer: String(r.answer || ""),
          stats: (r.stats as never) || { tokensIn: 0, tokensOut: 0, costUsd: 0, elapsedMs: 0, toolCalls: 0, toolErrors: 0, approvals: 0, stepsDone: 0, stepsTotal: 0, subRuns: 0 },
          events: Array.isArray(r.events) ? r.events as TraceEvent[] : [], artifacts: Array.isArray(r.artifacts) ? r.artifacts.map(String) : [],
        });
      }
      engine.persist();
      return send(res, 201, { ok: true, sessionId: s.id, runs: s.runs.length });
    }
    if (method === "POST" && p === "/api/settings") {
      const body = await readBody(req);
      const patch = body as Parameters<RunEngine["updateSettings"]>[0];
      const merged = engine.updateSettings(patch);
      // Keep legacy aliases in sync so older runs keep rendering correctly.
      const effortAlias = merged.reasoningEffort === "max" ? "deep" : merged.reasoningEffort;
      if (effortAlias !== merged.effort) engine.updateSettings({ effort: effortAlias as typeof merged.effort });
      return send(res, 200, engine.settings());
    }
    if (method === "GET" && p === "/api/models") {
      return send(res, 200, { services: MODEL_SERVICES, reasoning: REASONING_LEVELS });
    }
    if (method === "GET" && p === "/api/file") {
      const full = safeResolve(String(url.searchParams.get("path") || "README.md"));
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, { error: "File not found" });
      return send(res, 200, { path: url.searchParams.get("path"), content: fs.readFileSync(full, "utf8") });
    }
    if (method === "POST" && p === "/api/file") {
      const body = await readBody(req);
      const rel = String(body.path || "").trim();
      const content = String(body.content ?? "");
      if (!rel) return send(res, 400, { error: "path required" });
      try {
        const out = writeWorkspaceFile(rel, content);
        return send(res, 200, { ...out, workspace: workspaceTree() });
      } catch (e) {
        return send(res, 400, { error: (e as Error).message });
      }
    }
    if (method === "DELETE" && p === "/api/file") {
      const rel = String(url.searchParams.get("path") || "").trim();
      if (!rel) return send(res, 400, { error: "path required" });
      try {
        const out = deleteWorkspaceFile(rel);
        return send(res, 200, { ...out, workspace: workspaceTree() });
      } catch (e) {
        return send(res, 400, { error: (e as Error).message });
      }
    }
    if (method === "GET" && !p.startsWith("/api/")) {
      try { return serveStatic(req, res, url); }
      catch (e) { return send(res, 500, { error: (e as Error).message }); }
    }
    return send(res, 404, { error: "Not found: " + p });
  } catch (e) {
    return send(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, HOST, () => {
  console.log("Stacks Agent API listening on http://" + HOST + ":" + PORT);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(sig + " received, shutting down…");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

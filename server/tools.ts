import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { exec } from "node:child_process";
import { safeResolve, WORKSPACE_DIR, loadMemory, saveMemory, uid, recordVersion, saveCheckpoint } from "./store.ts";
import type { Diagnostic, FileDiff, ToolResult, ToolSpec } from "./types.ts";

function diagnose(message: string): Diagnostic | undefined {
  const m = message.toLowerCase();
  if (m.includes("escapes sandbox")) return { category: "path_escape", summary: "路径越出沙箱边界", suggestion: "只使用工作区内的相对路径（如 docs/report.md），不要用 .. 或绝对路径。", retryable: false };
  if (m.includes("json")) return { category: "json_parse", summary: "JSON 解析失败", suggestion: "确认文件是合法 JSON（无注释、无尾逗号），或先用 fs.read 查看原文。", retryable: true };
  if (m.includes("not in allowlist")) return { category: "allowlist", summary: "命令不在白名单内", suggestion: "仅支持只读白名单命令：node -v、git status、git log -1 --oneline、ls、pwd、date。", retryable: false };
  if (m.includes("timeout") || m.includes("aborted") || m.includes("timed out")) return { category: "timeout", summary: "操作超时", suggestion: "目标响应过慢或不可达；缩短输入、缩小抓取范围或稍后重试。", retryable: true };
  if (m.includes("enoent") || m.includes("not found")) return { category: "missing_file", summary: "文件或路径不存在", suggestion: "先用 fs.list 确认目录内容，再按真实文件名重试。", retryable: true };
  return { category: "unknown", summary: "未知错误", suggestion: "查看轨迹中的工具参数后再决定是否重试。", retryable: true };
}

function countDiff(a: string, b: string): { added: number; removed: number } {
  const x = a.split(/\r?\n/), y = b.split(/\r?\n/);
  if (x.length * y.length > 400000) return { added: y.length, removed: x.length };
  const dp: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const lcs = dp[0][0];
  return { added: y.length - lcs, removed: x.length - lcs };
}

export const TOOL_SPECS: ToolSpec[] = [
  { name: "fs.list", category: "filesystem", title: "列出工作区", description: "列出沙箱目录中的文件与大小", risk: "low", params: { path: "相对路径，默认根目录" } },
  { name: "fs.read", category: "filesystem", title: "读取文件", description: "读取工作区内的真实文件", risk: "low", params: { path: "相对路径" } },
  { name: "fs.write", category: "filesystem", title: "写入文件", description: "创建或覆盖沙箱文件（需审批）", risk: "high", params: { path: "相对路径", content: "文件内容" } },
  { name: "data.query", category: "data", title: "查询数据集", description: "对 CSV / JSON 数据集做过滤、分组与聚合", risk: "low", params: { path: "数据文件路径", groupBy: "分组字段", metric: "聚合字段", agg: "sum|avg|max|min|count", filter: "key=value", sort: "asc|desc", limit: "行数" } },
  { name: "code.eval", category: "compute", title: "执行计算", description: "在隔离的 node:vm 中求值表达式", risk: "low", params: { expression: "JavaScript 表达式" } },
  { name: "memory.save", category: "memory", title: "写入记忆", description: "把事实持久化到本地记忆库", risk: "low", params: { key: "键", value: "内容", tags: "标签数组" } },
  { name: "memory.recall", category: "memory", title: "检索记忆", description: "按关键词与标签召回历史事实", risk: "low", params: { query: "查询词" } },
  { name: "http.fetch", category: "network", title: "抓取网页", description: "GET 公网 URL（需审批，私网地址被拦截）", risk: "high", params: { url: "https://..." } },
  { name: "shell.exec", category: "system", title: "运行命令", description: "白名单只读命令（需审批）", risk: "high", params: { command: "白名单命令" } },
  { name: "agent.delegate", category: "orchestration", title: "委派子任务", description: "派发只读子任务组并汇总发现", risk: "low", params: { goal: "子任务目标", focus: "关注的文件路径" } },
];

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const cols = lines[0].split(",").map((c) => c.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split(",").map((c) => c.trim());
    const row: Record<string, string> = {};
    cols.forEach((c, i) => { row[c] = cells[i] ?? ""; });
    return row;
  });
}

function loadRows(filePath: string): Record<string, unknown>[] {
  const full = safeResolve(filePath);
  const text = fs.readFileSync(full, "utf8");
  if (full.endsWith(".csv")) return parseCsv(text) as unknown as Record<string, unknown>[];
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export interface ExecContext {
  emit?: (type: string, payload: Record<string, unknown>) => void;
  depth?: number;
  runId?: string;
  stepId?: string;
}

export async function executeTool(name: string, args: Record<string, unknown>, ctx: ExecContext = {}): Promise<ToolResult> {
  const start = Date.now();
  try {
    let result: Omit<ToolResult, "durationMs">;
    switch (name) {
      case "fs.list": {
        const dir = safeResolve(String(args.path || ""));
        const entries = fs.readdirSync(dir, { withFileTypes: true }).map((e) => ({
          name: e.name,
          type: e.isDirectory() ? "dir" : "file",
          size: e.isFile() ? fs.statSync(path.join(dir, e.name)).size : undefined,
        })).sort((a, b) => a.name.localeCompare(b.name));
        result = { ok: true, data: entries, preview: entries.map((e) => e.name).join(", ") };
        break;
      }
      case "fs.read": {
        const full = safeResolve(String(args.path || ""));
        const text = fs.readFileSync(full, "utf8");
        result = { ok: true, data: { path: args.path, content: text }, preview: text.slice(0, 600) };
        break;
      }
      case "fs.write": {
        const rel = String(args.path || "untitled.md");
        const full = safeResolve(rel);
        const text = String(args.content ?? "");
        const existed = fs.existsSync(full);
        const before = existed ? fs.readFileSync(full, "utf8") : null;
        if (existed) recordVersion(rel, before!, ctx.runId);
        const version = recordVersion(rel, text, ctx.runId);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, text, "utf8");
        const stats = countDiff(before || "", text);
        const diff: FileDiff = { path: rel, before, after: text, ...stats, existed };
        if (ctx.runId && ctx.stepId) saveCheckpoint(ctx.runId, ctx.stepId, { path: rel, before, after: text, createdAt: Date.now() });
        result = { ok: true, data: { path: rel, bytes: Buffer.byteLength(text, "utf8"), lines: text.split(/\r?\n/).length, version }, preview: "Wrote " + rel + " (" + text.length + " chars, +" + stats.added + " −" + stats.removed + ")", artifactPath: rel, diff, version };
        break;
      }
      case "data.query": {
        let rows = loadRows(String(args.path || "data/sales.csv"));
        const filter = String(args.filter || "").trim();
        if (filter.includes("=")) {
          const [k, v] = filter.split("=").map((s) => s.trim());
          rows = rows.filter((r) => String(r[k] ?? "").toLowerCase().includes(v.toLowerCase()));
        }
        const groupBy = String(args.groupBy || "").trim();
        const metric = String(args.metric || "").trim();
        const agg = String(args.agg || "sum").toLowerCase();
        const sort = String(args.sort || "desc").toLowerCase();
        const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
        let out: Record<string, unknown>[];
        if (groupBy) {
          const groups = new Map<string, Record<string, unknown>[]>();
          for (const r of rows) {
            const key = String(r[groupBy] ?? "(none)");
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(r);
          }
          out = [...groups.entries()].map(([key, items]) => {
            const rec: Record<string, unknown> = { [groupBy]: key, rows: items.length };
            if (metric) {
              const vals = items.map((r) => num(r[metric]));
              if (agg === "avg") rec[metric] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
              else if (agg === "max") rec[metric] = Math.max(...vals);
              else if (agg === "min") rec[metric] = Math.min(...vals);
              else rec[metric] = vals.reduce((a, b) => a + b, 0);
              if (agg === "sum" && items[0] && items[0].cost !== undefined && metric === "revenue") {
                const cost = items.reduce((a, r) => a + num(r.cost), 0);
                rec.margin = Number(((rec[metric] as number - cost) / Math.max(1, rec[metric] as number)).toFixed(3));
              }
            }
            return rec;
          });
          const sortKey = metric || "rows";
          out.sort((a, b) => (num(a[sortKey]) - num(b[sortKey])) * (sort === "asc" ? 1 : -1));
        } else {
          out = rows.map((r) => ({ ...r }));
          if (metric) out.sort((a, b) => (num(a[metric]) - num(b[metric])) * (sort === "asc" ? 1 : -1));
        }
        out = out.slice(0, limit);
        result = { ok: true, data: { rows: out.length, result: out }, preview: JSON.stringify(out.slice(0, 6), null, 2).slice(0, 700) };
        break;
      }
      case "code.eval": {
        const expression = String(args.expression || "0");
        const sandbox = Object.freeze({
          Math, JSON, Number, String, Boolean, Array, Object, Intl, Date,
          abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, pow: Math.pow, sqrt: Math.sqrt,
          sum: (xs: number[]) => xs.reduce((a, b) => a + b, 0),
          avg: (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length),
        });
        const value = vm.runInNewContext(expression, sandbox, { timeout: 400 });
        const safe = typeof value === "object" ? JSON.stringify(value) : String(value);
        result = { ok: true, data: { expression, value: safe }, preview: safe.slice(0, 600) };
        break;
      }
      case "memory.save": {
        const entries = loadMemory();
        entries.push({
          id: uid("mem"),
          key: String(args.key || "note"),
          value: String(args.value || ""),
          tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
          createdAt: Date.now(),
        });
        saveMemory(entries);
        result = { ok: true, data: { saved: entries.length }, preview: "Saved memory: " + String(args.key) };
        break;
      }
      case "memory.recall": {
        // Keyword match + weighted relevance: tag hits and key matches matter most,
        // then value hits, with a recency uplift. Results are ranked, not merely filtered.
        const q = String(args.query || "").toLowerCase().trim();
        const terms = q.split(/\s+/).filter((t) => t.length >= 2);
        const now = Date.now();
        const hits = loadMemory().map((m) => {
          const hay = (m.key + " " + m.value + " " + m.tags.join(" ")).toLowerCase();
          let score = 0;
          for (const t of terms) {
            if (m.tags.some((tag) => tag.toLowerCase().includes(t))) score += 3;
            if (m.key.toLowerCase().includes(t)) score += 2.5;
            if (hay.includes(t)) score += 1;
          }
          if (q && hay.includes(q)) score += 2;
          if (!terms.length) score = 1;
          if (score <= 0) return null;
          const ageDays = (now - m.createdAt) / (24 * 3600 * 1000);
          const recency = Math.max(0, 1 - ageDays / 60);
          return { m, score: score + recency * 0.5 };
        }).filter((x): x is { m: import("./types.ts").MemoryEntry; score: number } => x !== null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 8)
          .map((x) => x.m);
        result = { ok: true, data: hits, preview: JSON.stringify(hits, null, 2).slice(0, 600) };
        break;
      }
      case "http.fetch": {
        const url = new URL(String(args.url || ""));
        if (!["http:", "https:"].includes(url.protocol)) throw new Error("Unsupported protocol");
        const host = url.hostname.toLowerCase();
        if (host === "localhost" || host === "127.0.0.1" || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("172.") || host.endsWith(".local")) {
          throw new Error("Private network host blocked");
        }
        const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "StacksAgent/1.0" } });
        const body = (await res.text()).slice(0, 2500);
        result = { ok: res.ok, data: { status: res.status, url: url.toString(), body }, preview: "HTTP " + res.status + " · " + body.slice(0, 400) };
        break;
      }
      case "shell.exec": {
        const command = String(args.command || "").trim();
        const allowed = /^(node -v|git status( --short)?|git log -1 --oneline|ls( -la)?( [\w./-]+)?|pwd|date)$/;
        if (!allowed.test(command)) throw new Error("Command not in allowlist: " + command);
        const out = await new Promise<string>((resolve, reject) => {
          exec(command, { cwd: WORKSPACE_DIR, timeout: 4000 }, (err, stdout, stderr) => {
            if (err) reject(new Error(String(stderr || err.message)));
            else resolve((stdout || stderr).trim());
          });
        });
        result = { ok: true, data: { command, output: out }, preview: out.slice(0, 600) };
        break;
      }
      case "agent.delegate": {
        if ((ctx.depth || 0) >= 1) throw new Error("Nested delegation is disabled");
        const goal = String(args.goal || "");
        const subRunId = uid("sub");
        ctx.emit?.("subrun.start", { title: "派发子任务", message: goal, data: { parentRunId: ctx.runId, subRunId, stepId: ctx.stepId } });
        const focus = Array.isArray(args.focus) ? args.focus.map(String) : [];
        const findings: string[] = [];
        const targets = focus.length ? focus : ["README.md", "data/sales.csv", "data/incidents.json", "src/analytics.ts"];
        let steps = 0;
        for (const target of targets.slice(0, 4)) {
          try {
            const r = await executeTool(target.endsWith(".csv") || target.endsWith(".json") ? "data.query" : "fs.read",
              target.endsWith(".csv") ? { path: target, groupBy: "region", metric: "revenue", agg: "sum", limit: 5 }
                : target.endsWith(".json") ? { path: target, limit: 4 }
                : { path: target }, { ...ctx, depth: (ctx.depth || 0) + 1 });
            steps++;
            findings.push(target + ": " + String(r.preview || "ok").slice(0, 260));
          } catch (e) {
            findings.push(target + ": unavailable (" + (e as Error).message + ")");
          }
        }
        const childRun = { steps, summary: "子任务围绕「" + goal + "」核查了 " + steps + " 个来源。", findings, parentRunId: ctx.runId, subRunId };
        ctx.emit?.("subrun.done", { title: "子任务完成", message: childRun.summary, data: { parentRunId: ctx.runId, subRunId, steps, findings, stepId: ctx.stepId } });
        result = {
          ok: true,
          data: { goal, findings },
          preview: "Sub-task checked " + steps + " sources for: " + goal,
          childRun,
        };
        break;
      }
      default:
        throw new Error("Unknown tool: " + name);
    }
    return { ...result, durationMs: Date.now() - start };
  } catch (e) {
    const message = (e as Error).message;
    return { ok: false, error: message, preview: "ERROR: " + message, diagnostic: diagnose(message), durationMs: Date.now() - start };
  }
}